package daemon

import (
	"context"
	"time"

	"github.com/MehdiMamas/gh-runners/internal/github"
)

// apiCountLoop logs once an hour how many GitHub API calls this daemon made.
func (d *Daemon) apiCountLoop(ctx context.Context) {
	t := time.NewTicker(time.Hour)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		calls, nm, rem, lim := github.HourlyReport()
		d.Log.Printf("api calls last hour: %d (304: %d), remaining %d/%d", calls, nm, rem, lim)
	}
}
