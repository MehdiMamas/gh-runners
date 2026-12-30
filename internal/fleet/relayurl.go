package fleet

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/MehdiMamas/gh-runners/internal/github"
)

// Which relay to use. There is none unless the owner of the PCs names one:
// the relay gets this PC's GitHub token to see whose PCs to pair, so it must
// be a server they trust. GH_RUNNERS_RELAY_URL decides for one PC (empty
// means none); without it, relay.json in the account's machines repository
// decides for all of them.

const relayFile = "relay.json"

type relaySetting struct {
	URL string `json:"url"`
}

// RelayURLFromEnv is GH_RUNNERS_RELAY_URL and whether it is set at all.
func RelayURLFromEnv() (string, bool) {
	v, ok := os.LookupEnv("GH_RUNNERS_RELAY_URL")
	return strings.TrimSpace(v), ok
}

// CheckRelayURL refuses an address that would send the GitHub token in the
// clear: anything but https, except on this PC itself.
func CheckRelayURL(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil {
		return nil, fmt.Errorf("relay address: %w", err)
	}
	if u.Hostname() == "" {
		return nil, fmt.Errorf("relay address %q is not a web address like https://relay.example.com", raw)
	}
	switch u.Scheme {
	case "https", "wss":
		return u, nil
	case "http", "ws":
		if ip := net.ParseIP(u.Hostname()); u.Hostname() == "localhost" || ip != nil && ip.IsLoopback() {
			return u, nil
		}
		return nil, fmt.Errorf("relay address %q must start with https://, because your GitHub token is sent to it", raw)
	}
	return nil, fmt.Errorf("relay address %q is not a web address like https://relay.example.com", raw)
}

// AccountRelay reads the relay all PCs of the account use; "" means none.
func (d *Directory) AccountRelay(ctx context.Context) (string, error) {
	c, owner, err := d.ready(ctx)
	if err != nil {
		return "", err
	}
	cont, err := c.GetContents(ctx, owner, DirectoryRepo, relayFile)
	if github.IsNotFound(err) {
		// Written once, like a missing wake file: a 404 counts against the
		// rate limit at every read, an unchanged file does not.
		b, _ := json.Marshal(relaySetting{})
		_, _ = c.PutContents(ctx, owner, DirectoryRepo, relayFile, "gh-runners: no relay", b, "")
		return "", nil
	}
	if err != nil {
		return "", err
	}
	raw, err := cont.Data()
	if err != nil {
		return "", err
	}
	var s relaySetting
	if err := json.Unmarshal(raw, &s); err != nil {
		return "", fmt.Errorf("%s: %w", relayFile, err)
	}
	if s.URL == "" {
		return "", nil
	}
	if _, err := CheckRelayURL(s.URL); err != nil {
		return "", err
	}
	return s.URL, nil
}

// SetAccountRelay sets the relay for all PCs of the account; "" means none.
func (d *Directory) SetAccountRelay(ctx context.Context, raw string) error {
	msg := "gh-runners: no relay"
	if raw != "" {
		if _, err := CheckRelayURL(raw); err != nil {
			return err
		}
		msg = "gh-runners: use a relay"
	}
	c, owner, err := d.ready(ctx)
	if err != nil {
		return err
	}
	sha := ""
	cur, err := c.GetContents(ctx, owner, DirectoryRepo, relayFile)
	if err == nil {
		sha = cur.SHA
	} else if !github.IsNotFound(err) {
		return err
	}
	b, _ := json.Marshal(relaySetting{URL: raw})
	_, err = c.PutContents(ctx, owner, DirectoryRepo, relayFile, msg, b, sha)
	return err
}

// addr is the relay in use now; "" means none.
func (s *relayState) addr() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.url
}

// refreshRelay reads the account's relay when it is due. A failed read keeps
// the last answer.
func (r *peerRun) refreshRelay(ctx context.Context) {
	s := r.rl
	if s.account == nil || time.Since(s.urlAt) < orDefault(s.t.account, ListEvery) {
		return
	}
	s.urlAt = time.Now()
	u, err := s.account(ctx)
	msg := ""
	if err != nil {
		if ctx.Err() != nil || errors.Is(err, context.Canceled) {
			return
		}
		msg = plainErr(err)
	}
	if msg != "" {
		if msg != s.urlErr {
			r.p.logf("account machines: relay setting: %s", msg)
		}
		s.urlErr = msg
		return
	}
	s.urlErr = ""
	s.mu.Lock()
	changed := s.url != u
	s.url = u
	s.mu.Unlock()
	if changed && u != "" {
		r.p.logf("account machines: using the relay %s", u)
	} else if changed {
		r.p.logf("account machines: no relay")
	}
}
