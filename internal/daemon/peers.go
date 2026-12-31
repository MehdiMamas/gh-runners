package daemon

import (
	"context"
	"time"

	"github.com/MehdiMamas/gh-runners/internal/store"
)

// peerLoop keeps the account machines (see fleet.Peers) running exactly
// while this machine is signed in to GitHub itself and somebody agreed to
// link it. A config file that can't be read changes nothing.
func (d *Daemon) peerLoop(ctx context.Context) {
	t := time.NewTicker(10 * time.Second)
	defer t.Stop()
	last := ""
	linked := false
	for {
		if cfg, err := store.LoadConfig(); err == nil {
			linked, _ = cfg.Linked()
		}
		if _, err := d.localClient(); err == nil && linked {
			if err := d.peers.Start(ctx); err != nil && err.Error() != last {
				d.Log.Printf("account machines: %v", err)
				last = err.Error()
			}
		} else {
			if err == nil {
				d.leaveMachines(ctx)
			}
			d.peers.Stop()
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		case <-d.relink:
		}
	}
}

// leaveMachines takes this computer out of the account's list of machines
// when it was linked until now.
func (d *Daemon) leaveMachines(ctx context.Context) {
	if on, _ := d.peers.Running(); !on {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if err := d.peers.Unpublish(ctx); err != nil {
		d.Log.Printf("account machines: leaving the directory: %v", err)
	}
}
