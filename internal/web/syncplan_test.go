package web

import (
	"slices"
	"testing"

	"github.com/MehdiMamas/gh-runners/internal/store"
)

// The preview answers for the rules on screen, and saves nothing.
func TestSyncPlanUsesTheRulesSent(t *testing.T) {
	_, h := setup(t)
	if code := api(t, h, "POST", "/api/login/token", `{"token":"good-token"}`, nil); code != 200 {
		t.Fatalf("sign in: %d", code)
	}
	if err := store.SaveConfig(store.Config{Sync: store.Sync{Exclude: []string{"private"}}}); err != nil {
		t.Fatal(err)
	}
	var plan struct{ Add []string }
	if code := api(t, h, "GET", "/api/sync/plan", "", &plan); code != 200 || slices.Contains(plan.Add, "octo/private") {
		t.Fatalf("saved rules: %d %v", code, plan.Add)
	}
	if code := api(t, h, "POST", "/api/sync/plan", `{"include":[" private "]}`, &plan); code != 200 || !slices.Contains(plan.Add, "octo/private") {
		t.Fatalf("rules on screen: %d %v", code, plan.Add)
	}
	if cfg, _ := store.LoadConfig(); !slices.Equal(cfg.Sync.Exclude, []string{"private"}) || len(cfg.Sync.Include) != 0 {
		t.Fatalf("the preview changed the saved rules: %+v", cfg.Sync)
	}
}
