package daemon

import (
	"bytes"
	"io"
	"log"
	"os"
	"strings"
	"testing"

	"github.com/MehdiMamas/gh-runners/internal/ops"
	"github.com/MehdiMamas/gh-runners/internal/store"
)

func TestPruneDockerDaily(t *testing.T) {
	defer func(f func() bool) { ops.DockerAvailable = f }(ops.DockerAvailable)
	defer func(f func() (string, error)) { dockerPrune = f }(dockerPrune)
	avail, runs := false, 0
	ops.DockerAvailable = func() bool { return avail }
	dockerPrune = func() (string, error) {
		runs++
		return "Deleted Images:\nTotal reclaimed space: 1.5GB\n", nil
	}
	var buf bytes.Buffer
	d := &Daemon{Log: log.New(&buf, "", 0)}
	t.Setenv("GH_RUNNERS_HOME", t.TempDir())
	avail = true
	d.pruneDocker() // off unless switched on
	if runs != 0 {
		t.Fatal("pruned without being switched on")
	}
	avail = false
	on := true
	if err := store.SaveConfig(store.Config{DockerPrune: &on}); err != nil {
		t.Fatal(err)
	}
	d.pruneDocker() // no Docker: nothing runs, the day is not spent
	if runs != 0 || !d.lastPrune.IsZero() {
		t.Fatal("pruned without Docker")
	}
	avail = true
	d.pruneDocker() // first pass
	d.pruneDocker() // same day
	if runs != 1 {
		t.Fatalf("ran %d times, want 1", runs)
	}
	if !strings.Contains(buf.String(), "freed 1.5GB") {
		t.Fatalf("log: %q", buf.String())
	}
	d.lastPrune = d.lastPrune.Add(-pruneEvery)
	d.pruneDocker()
	if runs != 2 {
		t.Fatalf("ran %d times after a day, want 2", runs)
	}
}

// The prune had no setting at first. It stays on where it ran, is off on a
// fresh install, and a choice already made is left alone.
func TestKeepDockerPrune(t *testing.T) {
	off := false
	for _, c := range []struct {
		name, log string
		set       *bool
		want      bool
	}{
		{"fresh install", "", nil, false},
		{"never ran", "disk: freed 3.2 GB (old versions)\n", nil, false},
		{"ran before", "a\n2026/12/07 00:47:27 disk: docker prune freed 1.998GB\nb\n", nil, true},
		{"switched off", "disk: docker prune freed 0B\n", &off, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Setenv("GH_RUNNERS_HOME", t.TempDir())
			if c.log != "" {
				if err := os.WriteFile(store.DaemonLog(), []byte(c.log), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			if err := store.SaveConfig(store.Config{DockerPrune: c.set, MaxJobs: 3}); err != nil {
				t.Fatal(err)
			}
			d := &Daemon{Log: log.New(io.Discard, "", 0)}
			d.keepDockerPrune()
			cfg, err := store.LoadConfig()
			if err != nil || cfg.DockerPruneOn() != c.want || cfg.MaxJobs != 3 {
				t.Fatalf("on=%v jobs=%d err=%v, want on=%v", cfg.DockerPruneOn(), cfg.MaxJobs, err, c.want)
			}
		})
	}
}
