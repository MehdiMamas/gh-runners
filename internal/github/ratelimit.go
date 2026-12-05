package github

import (
	"errors"
	"fmt"
	"math/rand"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// RateLimitError means GitHub's rate limit for the token is used up. Calls
// are refused locally until Until, so a poll loop can't keep it exhausted.
type RateLimitError struct {
	Until time.Time
}

func (e *RateLimitError) Error() string {
	return "GitHub rate limit reached, resumes at " + e.Until.Local().Format("15:04")
}

// IsRateLimited reports whether err is a RateLimitError.
func IsRateLimited(err error) bool {
	var rl *RateLimitError
	return errors.As(err, &rl)
}

// RateStats is what the client knows about API use, for `doctor`.
type RateStats struct {
	CallsLastMinute int
	Remaining       int // -1 until GitHub has answered once
	Limit           int
	Reset           time.Time
	BlockedUntil    time.Time
}

// limiter is shared by every Client in the process: they all spend the same
// user's hourly allowance.
var limiter = &rateState{remaining: -1}

type rateState struct {
	mu        sync.Mutex
	until     time.Time // when GitHub lifts the block
	release   time.Time // until plus this block's random jitter
	remaining int
	limit     int
	reset     time.Time
	calls     []time.Time
	hourCalls int // counted calls since the last HourlyReport
	hour304   int // free 304 answers since the last HourlyReport
}

var now = time.Now

// resumeJitterMax is the most a lifted block's release is delayed. randn is a seam for tests.
const resumeJitterMax = 120 * time.Second

var randn = func(n int64) int64 { return rand.Int63n(n) }

// HourlyReport returns the calls counted since the last report (and the 304s
// among them, which GitHub does not charge), then starts a new hour.
func HourlyReport() (calls, notModified int, remaining, limit int) {
	l := limiter
	l.mu.Lock()
	defer l.mu.Unlock()
	calls, notModified = l.hourCalls, l.hour304
	l.hourCalls, l.hour304 = 0, 0
	return calls, notModified, l.remaining, l.limit
}

// Stats returns the API use seen by this process.
func Stats() RateStats {
	l := limiter
	l.mu.Lock()
	defer l.mu.Unlock()
	l.trim()
	blocked := l.until
	if l.release.After(blocked) {
		blocked = l.release
	}
	return RateStats{CallsLastMinute: len(l.calls), Remaining: l.remaining, Limit: l.limit, Reset: l.reset, BlockedUntil: blocked}
}

func (l *rateState) trim() {
	cut := now().Add(-time.Minute)
	i := 0
	for i < len(l.calls) && l.calls[i].Before(cut) {
		i++
	}
	l.calls = l.calls[i:]
}

// before refuses a call until the block's release time and counts it
// otherwise. Held calls include 304 polls and writes: all of them wait.
func (l *rateState) before() error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if now().Before(l.release) {
		return &RateLimitError{Until: l.release}
	}
	l.trim()
	l.calls = append(l.calls, now())
	l.hourCalls++
	return nil
}

// after records the rate headers and, when the answer says the limit is hit,
// blocks calls until GitHub resets it. It returns the error to report then.
func (l *rateState) after(resp *http.Response, message string) error {
	h := resp.Header
	l.mu.Lock()
	defer l.mu.Unlock()
	if resp.StatusCode == http.StatusNotModified {
		l.hour304++
	}
	if v, err := strconv.Atoi(h.Get("X-RateLimit-Remaining")); err == nil {
		l.remaining = v
	}
	if v, err := strconv.Atoi(h.Get("X-RateLimit-Limit")); err == nil {
		l.limit = v
	}
	var reset time.Time
	if v, err := strconv.ParseInt(h.Get("X-RateLimit-Reset"), 10, 64); err == nil {
		reset = time.Unix(v, 0)
		l.reset = reset
	}
	if resp.StatusCode != http.StatusForbidden && resp.StatusCode != http.StatusTooManyRequests {
		return nil
	}
	limited := h.Get("X-RateLimit-Remaining") == "0" || strings.Contains(strings.ToLower(message), "rate limit")
	if !limited {
		return nil
	}
	until := reset
	if s, err := strconv.Atoi(h.Get("Retry-After")); err == nil {
		until = now().Add(time.Duration(s) * time.Second)
	}
	if !until.After(now()) {
		until = now().Add(time.Minute) // secondary limit with no hint
	}
	// One random release per block, so the daemons on several machines don't
	// all resume at the reset. Responses already in flight for the same block
	// keep the release drawn first.
	if until.After(l.until) {
		l.until = until
	}
	// Only a block that outlasts the drawn release is a new one: later responses
	// of the same block carry a slightly later Retry-After.
	if until.After(l.release) {
		l.release = until.Add(time.Duration(randn(int64(resumeJitterMax))))
	}
	return &RateLimitError{Until: l.release}
}

// resetLimiter is for tests.
func resetLimiter() {
	limiter = &rateState{remaining: -1}
}

func (s RateStats) String() string {
	if s.Remaining < 0 {
		return fmt.Sprintf("%d GitHub API calls in the last minute", s.CallsLastMinute)
	}
	return fmt.Sprintf("%d GitHub API calls in the last minute; %d of %d left this hour (resets %s)", s.CallsLastMinute, s.Remaining, s.Limit, s.Reset.Local().Format("15:04"))
}
