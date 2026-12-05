package github

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestETagReturnsCachedBodyOn304(t *testing.T) {
	resetLimiter()
	var hits, cond int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&hits, 1)
		w.Header().Set("X-RateLimit-Remaining", "4999")
		w.Header().Set("X-RateLimit-Limit", "5000")
		if r.Header.Get("If-None-Match") == `"v1"` {
			atomic.AddInt32(&cond, 1)
			w.WriteHeader(http.StatusNotModified)
			return
		}
		w.Header().Set("ETag", `"v1"`)
		w.Write([]byte(`{"login":"me"}`))
	}))
	defer srv.Close()
	c := New("tok")
	c.BaseURL = srv.URL
	for i := 0; i < 2; i++ {
		var u User
		if _, err := c.do(context.Background(), http.MethodGet, "/user", nil, &u); err != nil || u.Login != "me" {
			t.Fatalf("call %d: %+v %v", i, u, err)
		}
	}
	if hits != 2 || cond != 1 {
		t.Fatalf("hits=%d conditional=%d", hits, cond)
	}
	if s := Stats(); s.Remaining != 4999 || s.Limit != 5000 || s.CallsLastMinute != 2 {
		t.Fatalf("stats %+v", s)
	}
}

func TestRateLimitBlocksUntilReset(t *testing.T) {
	resetLimiter()
	orig := randn
	randn = func(int64) int64 { return 0 }
	defer func() { randn = orig }()
	reset := time.Now().Add(10 * time.Minute).Truncate(time.Second)
	var hits int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&hits, 1)
		w.Header().Set("X-RateLimit-Remaining", "0")
		w.Header().Set("X-RateLimit-Reset", strconv.FormatInt(reset.Unix(), 10))
		w.WriteHeader(http.StatusForbidden)
		w.Write([]byte(`{"message":"API rate limit exceeded for user ID 1."}`))
	}))
	defer srv.Close()
	c := New("tok")
	c.BaseURL = srv.URL
	for i := 0; i < 3; i++ {
		_, err := c.do(context.Background(), http.MethodGet, "/user", nil, nil)
		if !IsRateLimited(err) {
			t.Fatalf("call %d: %v", i, err)
		}
		if want := "resumes at " + reset.Local().Format("15:04"); !strings.Contains(err.Error(), want) {
			t.Fatalf("message %q lacks %q", err, want)
		}
	}
	if hits != 1 {
		t.Fatalf("GitHub was called %d times while blocked", hits)
	}
	// After the reset, calls go through again.
	defer func() { now = time.Now }()
	now = func() time.Time { return reset.Add(resumeJitterMax + time.Second) }
	c.do(context.Background(), http.MethodGet, "/user", nil, nil)
	if hits != 2 {
		t.Fatalf("not called after reset: %d", hits)
	}
}

func TestPlain403IsNotRateLimit(t *testing.T) {
	resetLimiter()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-RateLimit-Remaining", "4000")
		w.WriteHeader(http.StatusForbidden)
		w.Write([]byte(`{"message":"Resource not accessible by integration"}`))
	}))
	defer srv.Close()
	c := New("tok")
	c.BaseURL = srv.URL
	_, err := c.do(context.Background(), http.MethodGet, "/user", nil, nil)
	if IsRateLimited(err) || err == nil {
		t.Fatalf("got %v", err)
	}
	if _, err := c.do(context.Background(), http.MethodGet, "/user", nil, nil); IsRateLimited(err) {
		t.Fatal("blocked after a plain 403")
	}
}

func blockedLimiter(t *testing.T, jitter time.Duration) (*rateState, time.Time) {
	t.Helper()
	orig := randn
	randn = func(int64) int64 { return int64(jitter) }
	t.Cleanup(func() { randn = orig; now = time.Now })
	l := &rateState{remaining: -1}
	t0 := time.Unix(1_000_000, 0)
	now = func() time.Time { return t0 }
	resp := &http.Response{StatusCode: 429, Header: http.Header{"Retry-After": {"60"}}}
	if l.after(resp, "rate limit") == nil {
		t.Fatal("not blocked")
	}
	return l, t0
}

func TestReleaseIsOneStoredTimePerBlock(t *testing.T) {
	l, t0 := blockedLimiter(t, 50*time.Second)
	release := t0.Add(110 * time.Second)
	for _, at := range []time.Duration{0, 61 * time.Second, 109 * time.Second} {
		now = func() time.Time { return t0.Add(at) }
		var rl *RateLimitError
		if err := l.before(); !errors.As(err, &rl) || !rl.Until.Equal(release) {
			t.Fatalf("at %v: %v, want held until %v", at, err, release)
		}
	}
	now = func() time.Time { return release }
	if err := l.before(); err != nil {
		t.Fatalf("at release: %v", err)
	}
}

func TestCallAfterReleaseAlwaysPasses(t *testing.T) {
	l, t0 := blockedLimiter(t, 119*time.Second)
	now = func() time.Time { return t0.Add(time.Hour) }
	for i := 0; i < 20; i++ {
		if err := l.before(); err != nil {
			t.Fatalf("call %d: %v", i, err)
		}
	}
}

func TestBlocksGetDifferentReleases(t *testing.T) {
	a, _ := blockedLimiter(t, 10*time.Second)
	b, _ := blockedLimiter(t, 90*time.Second)
	if a.release.Equal(b.release) {
		t.Fatal("same release time")
	}
}

func TestHourlyReportCountsCallsAnd304s(t *testing.T) {
	resetLimiter()
	for i := 0; i < 3; i++ {
		limiter.before()
	}
	limiter.after(&http.Response{StatusCode: http.StatusNotModified, Header: http.Header{"X-Ratelimit-Remaining": {"4990"}, "X-Ratelimit-Limit": {"5000"}}}, "")
	calls, nm, rem, lim := HourlyReport()
	if calls != 3 || nm != 1 || rem != 4990 || lim != 5000 {
		t.Fatalf("got %d %d %d/%d", calls, nm, rem, lim)
	}
	if calls, nm, _, _ = HourlyReport(); calls != 0 || nm != 0 {
		t.Fatalf("not reset: %d %d", calls, nm)
	}
}

func TestInFlightLimitedResponseKeepsRelease(t *testing.T) {
	l, t0 := blockedLimiter(t, 50*time.Second)
	randn = func(int64) int64 { return int64(5 * time.Second) }
	resp := &http.Response{StatusCode: 429, Header: http.Header{"Retry-After": {"60"}}}
	var rl *RateLimitError
	if err := l.after(resp, "rate limit"); !errors.As(err, &rl) || !rl.Until.Equal(t0.Add(110*time.Second)) {
		t.Fatalf("second response: %v, want the first release kept", err)
	}
}

func TestStatsShowsReleaseWhileBlocked(t *testing.T) {
	l, t0 := blockedLimiter(t, 50*time.Second)
	orig := limiter
	limiter = l
	t.Cleanup(func() { limiter = orig })
	now = func() time.Time { return t0.Add(70 * time.Second) }
	if got := Stats().BlockedUntil; !got.Equal(t0.Add(110 * time.Second)) {
		t.Fatalf("BlockedUntil %v, want the release", got)
	}
}

func TestLaterRetryAfterInSameBlockKeepsRelease(t *testing.T) {
	l, t0 := blockedLimiter(t, 50*time.Second)
	randn = func(int64) int64 { return int64(5 * time.Second) }
	now = func() time.Time { return t0.Add(40 * time.Millisecond) }
	resp := &http.Response{StatusCode: 429, Header: http.Header{"Retry-After": {"60"}}}
	var rl *RateLimitError
	if err := l.after(resp, "rate limit"); !errors.As(err, &rl) || !rl.Until.Equal(t0.Add(110*time.Second)) {
		t.Fatalf("got %v, want the first release kept", err)
	}
}
