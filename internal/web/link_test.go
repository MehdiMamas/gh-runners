package web

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/MehdiMamas/gh-runners/internal/store"
)

// A fresh computer is asked before it links; one that linked before there
// was a question stays linked, also when other settings are saved.
func TestLinkAsksOnlyFreshComputers(t *testing.T) {
	_, h := setup(t)
	link := func() string {
		t.Helper()
		var v struct{ Link string }
		if code := api(t, h, "GET", "/api/machines", "", &v); code != 200 {
			t.Fatalf("machines: %d", code)
		}
		return v.Link
	}
	if got := link(); got != "ask" {
		t.Fatalf("fresh computer: %q, want ask", got)
	}
	if err := os.MkdirAll(store.FleetDir(), 0o700); err != nil {
		t.Fatal(err)
	}
	cert := filepath.Join(store.FleetDir(), "peer-cert.pem")
	if err := os.WriteFile(cert, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if code := api(t, h, "PUT", "/api/config", `{"runner_name":"x"}`, nil); code != 200 {
		t.Fatalf("save settings: %d", code)
	}
	if got := link(); got != "on" {
		t.Fatalf("computer that linked before: %q, want on", got)
	}
	if cfg, _ := store.LoadConfig(); !cfg.AllowControlOn() {
		t.Fatal("a computer that linked before lost the control it allowed")
	}
	// An answer wins over the certificate and survives other saves.
	if code := api(t, h, "POST", "/api/machines/link", `{"on":false}`, nil); code != 200 {
		t.Fatalf("unlink: %d", code)
	}
	if code := api(t, h, "PUT", "/api/config", `{"runner_name":"y"}`, nil); code != 200 {
		t.Fatalf("save settings: %d", code)
	}
	if got := link(); got != "off" {
		t.Fatalf("after saying no: %q, want off", got)
	}
	if code := api(t, h, "POST", "/api/machines/link", `{"on":true}`, nil); code != 200 {
		t.Fatalf("link: %d", code)
	}
	if cfg, _ := store.LoadConfig(); link() != "on" || cfg.AllowControlOn() {
		t.Fatal("linking without control should leave control off")
	}
}
