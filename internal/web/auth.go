package web

import (
	"context"
	"errors"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/MehdiMamas/gh-runners/internal/github"
	"github.com/MehdiMamas/gh-runners/internal/store"
)

// authCache remembers who we are signed in as, so the page can poll state
// every few seconds without running `gh auth token` and GET /user each time.
type authCache struct {
	mu     sync.Mutex
	at     time.Time
	src    github.TokenSource
	user   github.User
	scopes string
	err    error
	gh     *github.Client
	// waiting means there is a token but GitHub did not say whose it is:
	// the rate limit is used up or it can't be reached. Not a sign-out.
	waiting bool
	// brokered, when set and this machine has a main host, gives a client
	// whose calls the main host makes, for a machine not signed in itself.
	brokered func() (*github.Client, string)
}

type authView struct {
	SignedIn  bool   `json:"signed_in"`
	Login     string `json:"login,omitempty"`
	Name      string `json:"name,omitempty"`
	Avatar    string `json:"avatar,omitempty"`
	Source    string `json:"source,omitempty"`
	Scopes    string `json:"scopes,omitempty"`
	Saved     bool   `json:"saved"` // signed in through gh-runners (token file)
	Error     string `json:"error,omitempty"`
	Waiting   bool   `json:"waiting,omitempty"` // GitHub can't answer now; signing in again would not help
	CanDevice bool   `json:"can_device"`
}

// How long an answer about the sign-in is kept, and a failed one.
const (
	authTTL   = 5 * time.Minute
	authRetry = 20 * time.Second
)

func (a *authCache) reset() {
	a.mu.Lock()
	a.at = time.Time{}
	a.mu.Unlock()
}

func (a *authCache) get(ctx context.Context) (github.TokenSource, github.User, string, error) {
	src, user, scopes, _, err := a.getClient(ctx)
	return src, user, scopes, err
}

func (a *authCache) getClient(ctx context.Context) (github.TokenSource, github.User, string, *github.Client, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	ttl := authTTL
	if a.err != nil {
		ttl = authRetry
	}
	if !a.at.IsZero() && time.Since(a.at) < ttl {
		return a.src, a.user, a.scopes, a.gh, a.err
	}
	a.at = time.Now()
	before, user, scopes := a.src, a.user, a.scopes
	a.src, a.err = github.ResolveToken(store.TokenPath())
	a.user, a.scopes, a.gh, a.waiting = github.User{}, "", nil, false
	if a.err == nil {
		a.gh = github.New(a.src.Token)
	} else if a.brokered != nil {
		if c, host := a.brokered(); c != nil {
			a.gh, a.src, a.err = c, github.TokenSource{Source: "main host " + host}, nil
		}
	}
	if a.err == nil {
		// The answer is kept for every page, so one that closes must not cancel it.
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
		defer cancel()
		a.user, a.scopes, a.err = a.gh.Me(ctx)
		var ae *github.APIError
		switch {
		case a.err == nil:
		case errors.As(a.err, &ae) && ae.Status == http.StatusUnauthorized:
			a.err = errors.New("the GitHub token from " + a.src.Source + " is no longer valid; sign in again")
		case user.Login != "" && before == a.src:
			// Same token as before: still that user. Ask again soon.
			a.user, a.scopes, a.err = user, scopes, nil
			a.at = a.at.Add(authTTL * -1).Add(authRetry)
		default:
			a.waiting = true
		}
	}
	return a.src, a.user, a.scopes, a.gh, a.err
}

func (s *Server) authView(ctx context.Context) authView {
	src, user, scopes, err := s.auth.get(ctx)
	v := authView{CanDevice: github.ClientID() != ""}
	if _, serr := os.Stat(store.TokenPath()); serr == nil {
		v.Saved = true
	}
	if err != nil {
		v.Error = err.Error()
		s.auth.mu.Lock()
		v.Waiting = s.auth.waiting
		s.auth.mu.Unlock()
		return v
	}
	v.SignedIn, v.Login, v.Name, v.Avatar, v.Source, v.Scopes = true, user.Login, user.Name, user.AvatarURL, src.Source, scopes
	if src.Source == store.TokenPath() {
		v.Source = "signed in from gh-runners"
	}
	return v
}

// client is a GitHub client for the signed-in user.
func (s *Server) client(ctx context.Context) (*github.Client, string, error) {
	_, user, _, c, err := s.auth.getClient(ctx)
	if err != nil {
		return nil, "", err
	}
	return c, user.Login, nil
}

func (s *Server) saveToken(token string) error {
	if err := os.MkdirAll(store.Home(), 0o700); err != nil {
		return err
	}
	if err := os.WriteFile(store.TokenPath(), []byte(token+"\n"), 0o600); err != nil {
		return err
	}
	s.signedInChanged()
	return nil
}

func (s *Server) signedInChanged() {
	s.auth.reset()
	s.repos.reset()
	s.remote.reset()
	s.ghRunners.reset()
	s.wfLabels.reset()
	s.h.ResetClient()
}

// loginFlow is the one device-flow sign-in in progress.
type loginFlow struct {
	mu     sync.Mutex
	state  string // "" | pending | done | failed
	code   github.DeviceCode
	err    string
	login  string
	cancel context.CancelFunc
}

type deviceView struct {
	State   string `json:"state"`
	Code    string `json:"user_code,omitempty"`
	URL     string `json:"verification_uri,omitempty"`
	Expires int    `json:"expires_in,omitempty"`
	Error   string `json:"error,omitempty"`
	Login   string `json:"login,omitempty"`
}

func (l *loginFlow) view() deviceView {
	l.mu.Lock()
	defer l.mu.Unlock()
	return deviceView{l.state, l.code.UserCode, l.code.VerificationURI, l.code.ExpiresIn, l.err, l.login}
}

func (s *Server) postDeviceLogin(w http.ResponseWriter, r *http.Request) {
	id := github.ClientID()
	if id == "" {
		fail(w, http.StatusNotImplemented, errors.New("this build has no GitHub sign-in app; paste a token instead"))
		return
	}
	code, err := github.StartDeviceFlow(r.Context(), id, github.SignInScopes)
	if err != nil {
		fail(w, http.StatusBadGateway, err)
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(code.ExpiresIn+30)*time.Second)
	l := &s.login
	l.mu.Lock()
	if l.cancel != nil {
		l.cancel()
	}
	l.state, l.code, l.err, l.login, l.cancel = "pending", code, "", "", cancel
	l.mu.Unlock()
	go func() {
		defer cancel()
		token, err := github.WaitDeviceToken(ctx, id, code)
		if errors.Is(err, context.Canceled) {
			return // replaced by a newer sign-in
		}
		var login string
		if err == nil {
			var me github.User
			if me, _, err = github.New(token).Me(ctx); err == nil {
				login = me.Login
				err = s.saveToken(token)
			}
		}
		l.mu.Lock()
		defer l.mu.Unlock()
		if l.code.DeviceCode != code.DeviceCode {
			return
		}
		if err != nil {
			l.state, l.err = "failed", err.Error()
			return
		}
		l.state, l.login = "done", login
		s.h.Log.Printf("dashboard: signed in to GitHub as %s", login)
	}()
	writeJSON(w, http.StatusOK, l.view())
}

func (s *Server) getDeviceLogin(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.login.view())
}

func (s *Server) postTokenLogin(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Token string `json:"token"`
	}
	if err := readBody(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err)
		return
	}
	token := strings.TrimSpace(body.Token)
	if token == "" {
		fail(w, http.StatusBadRequest, errors.New("paste a token"))
		return
	}
	me, _, err := github.New(token).Me(r.Context())
	if err != nil {
		fail(w, http.StatusBadRequest, errors.New("GitHub did not accept that token: "+err.Error()))
		return
	}
	if err := s.saveToken(token); err != nil {
		fail(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"login": me.Login})
}

func (s *Server) postLogout(w http.ResponseWriter, r *http.Request) {
	// Leave the account's machine list while the token still works, unless
	// another sign-in (gh, an environment variable) keeps this machine in.
	if _, err := github.ResolveToken(""); err != nil && s.h.Peers != nil {
		ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
		if err := s.h.Peers.Unpublish(ctx); err != nil && s.h.Log != nil {
			s.h.Log.Printf("account machines: leaving the directory: %v", err)
		}
		cancel()
	}
	if err := os.Remove(store.TokenPath()); err != nil && !os.IsNotExist(err) {
		fail(w, http.StatusInternalServerError, err)
		return
	}
	s.signedInChanged()
	writeJSON(w, http.StatusOK, s.authView(r.Context()))
}
