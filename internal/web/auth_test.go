package web

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/MehdiMamas/gh-runners/internal/github"
)

// GitHub failing to answer is not a sign-out: the page must not ask to sign
// in again when the token is fine and only the rate limit or the network isn't.
func TestAuthKeepsTheSignInWhenGitHubCantAnswer(t *testing.T) {
	status := http.StatusBadGateway
	gh := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		if status == http.StatusOK {
			w.Write([]byte(`{"login":"octo"}`))
			return
		}
		w.Write([]byte(`{"message":"no"}`))
	}))
	defer gh.Close()
	old := github.APIBase
	github.APIBase = gh.URL
	defer func() { github.APIBase = old }()
	t.Setenv("GH_RUNNERS_HOME", t.TempDir())
	t.Setenv("GH_RUNNERS_TOKEN", "one")

	s := &Server{}
	again := func() { s.auth.at = time.Now().Add(-time.Hour) }
	if v := s.authView(context.Background()); v.SignedIn || !v.Waiting || v.Error == "" {
		t.Fatalf("first answer failed: want waiting with the reason, got %+v", v)
	}
	status = http.StatusOK
	again()
	if v := s.authView(context.Background()); !v.SignedIn || v.Waiting || v.Login != "octo" {
		t.Fatalf("want signed in as octo, got %+v", v)
	}
	status = http.StatusBadGateway
	again()
	if v := s.authView(context.Background()); !v.SignedIn || v.Login != "octo" {
		t.Fatalf("a failed recheck signed octo out: %+v", v)
	}
	if left := authTTL - time.Since(s.auth.at); left > authRetry {
		t.Fatalf("the failed recheck is kept for %v, want at most %v", left, authRetry)
	}
	t.Setenv("GH_RUNNERS_TOKEN", "two")
	again()
	if v := s.authView(context.Background()); v.SignedIn || !v.Waiting {
		t.Fatalf("another token must not count as octo's: %+v", v)
	}
	status = http.StatusUnauthorized
	again()
	if v := s.authView(context.Background()); v.SignedIn || v.Waiting {
		t.Fatalf("a refused token needs a new sign-in: %+v", v)
	}
	// A page that closes while GitHub is asked must not leave an error behind.
	status = http.StatusOK
	again()
	gone, cancel := context.WithCancel(context.Background())
	cancel()
	if v := s.authView(gone); !v.SignedIn {
		t.Fatalf("a closed page cancelled the check for everyone: %+v", v)
	}
}
