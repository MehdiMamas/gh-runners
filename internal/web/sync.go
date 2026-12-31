package web

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/MehdiMamas/gh-runners/internal/ops"
	"github.com/MehdiMamas/gh-runners/internal/store"
)

// getSyncPlan says what a sync with the saved rules would do.
func (s *Server) getSyncPlan(w http.ResponseWriter, r *http.Request) {
	cfg, _ := store.LoadConfig()
	s.writeSyncPlan(w, r, cfg.Sync)
}

// postSyncPlan says what a sync with the rules in the body would do. It
// saves nothing.
func (s *Server) postSyncPlan(w http.ResponseWriter, r *http.Request) {
	var rules store.Sync
	if err := readBody(r, &rules); err != nil {
		fail(w, http.StatusBadRequest, err)
		return
	}
	rules.Owners, rules.Include, rules.Exclude = clean(rules.Owners), clean(rules.Include), clean(rules.Exclude)
	s.writeSyncPlan(w, r, rules)
}

func (s *Server) writeSyncPlan(w http.ResponseWriter, r *http.Request, rules store.Sync) {
	c, _, err := s.client(r.Context())
	if err != nil {
		fail(w, http.StatusUnauthorized, err)
		return
	}
	plan, err := ops.PlanSync(r.Context(), c, rules)
	if err != nil {
		fail(w, http.StatusBadGateway, err)
		return
	}
	add, prune := []string{}, []string{}
	for _, r := range plan.Add {
		add = append(add, r.FullName)
	}
	for _, r := range plan.Prune {
		prune = append(prune, r.Scope())
	}
	writeJSON(w, http.StatusOK, map[string]any{"have": plan.Have, "add": add, "prune": prune})
}

func (s *Server) postSyncApply(w http.ResponseWriter, r *http.Request) {
	s.startTask(w, "Sync runners with your repositories", func(out io.Writer) error {
		ctx := context.Background()
		c, _, err := s.client(ctx)
		if err != nil {
			return err
		}
		cfg, _ := store.LoadConfig()
		plan, err := ops.PlanSync(ctx, c, cfg.Sync)
		if err != nil {
			return err
		}
		fmt.Fprintf(out, "%d repos already have a runner here; adding %d, removing %d.\n", plan.Have, len(plan.Add), len(plan.Prune))
		ops.ApplySync(ctx, c, &plan, out)
		s.repos.reset()
		s.remote.reset()
		s.h.Reload()
		if len(plan.Add) > 0 {
			s.ensureService(out)
		}
		if len(plan.Errors) > 0 {
			return fmt.Errorf("%d failed:\n%s", len(plan.Errors), strings.Join(plan.Errors, "\n"))
		}
		fmt.Fprintln(out, "Done.")
		return nil
	})
}
