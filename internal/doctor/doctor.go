// Package doctor checks this machine: token, platform, dependencies,
// daemon and runners. The CLI prints the checks; the dashboard shows them.
package doctor

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"

	"github.com/MehdiMamas/gh-runners/internal/control"
	"github.com/MehdiMamas/gh-runners/internal/github"
	"github.com/MehdiMamas/gh-runners/internal/ops"
	"github.com/MehdiMamas/gh-runners/internal/proc"
	"github.com/MehdiMamas/gh-runners/internal/runner"
	"github.com/MehdiMamas/gh-runners/internal/service"
	"github.com/MehdiMamas/gh-runners/internal/store"
)

// Levels of a check.
const (
	OK   = "ok"
	Fix  = "fix"
	Note = "note"
)

// Check is one line of the report.
type Check struct {
	Level string `json:"level"`
	Text  string `json:"text"`
}

// Run returns every check. st is the daemon status when the caller already
// has it (the daemon itself), or nil to ask the daemon.
func Run(ctx context.Context, st *control.Status) []Check {
	var out []Check
	add := func(level, format string, a ...any) { out = append(out, Check{level, fmt.Sprintf(format, a...)}) }

	if osName, arch, err := runner.Platform(); err != nil {
		add(Fix, "%v", err)
	} else {
		add(OK, "runner package: %s-%s", osName, arch)
	}
	if runtime.GOOS != "windows" && os.Geteuid() == 0 {
		add(Fix, "running as root: the runner refuses to configure as root; use a normal user")
	}

	ts, err := github.ResolveToken(store.TokenPath())
	if err != nil {
		add(Fix, "%v", err)
	} else {
		me, scopes, err := github.New(ts.Token).Me(ctx)
		switch {
		case github.IsRateLimited(err):
			add(Note, "%v; the sign-in (token from %s) is not the problem", err, ts.Source)
		case err != nil:
			add(Fix, "token from %s does not work: %v", ts.Source, err)
		case scopes == "":
			add(OK, "signed in as %s (token from %s, fine-grained: needs Administration read/write on the repos)", me.Login, ts.Source)
		default:
			add(OK, "signed in as %s (token from %s, scopes: %s)", me.Login, ts.Source, scopes)
			if !HasScope(scopes, "repo") {
				add(Fix, "the token lacks the `repo` scope: sign in again, or gh auth refresh -s repo")
			}
			if !HasScope(scopes, "admin:org") {
				add(Note, "no `admin:org` scope: fine for repo runners; organization runners need it")
			}
		}
	}
	if rs := github.Stats(); rs.Remaining >= 0 {
		kind := OK
		if rs.Remaining < rs.Limit/10 {
			kind = Note
		}
		add(kind, "GitHub API: %d of %d calls left this hour (resets %s)", rs.Remaining, rs.Limit, rs.Reset.Local().Format("15:04"))
	}

	if runtime.GOOS == "linux" {
		if out, err := exec.Command("ldconfig", "-p").Output(); err == nil && !strings.Contains(string(out), "libicu") {
			add(Fix, "libicu not found; the runner needs it. Install it with your package manager (for example: sudo apt install libicu-dev)")
		}
	}

	winget := map[string]string{"bash": "Git.Git", "gh": "GitHub.cli", "node": "OpenJS.NodeJS.LTS"}
	for _, t := range proc.MissingTools() {
		add(Fix, "%s is not on the runners' PATH, so jobs that use it fail: winget install --id %s, then restart the runners", t, winget[t])
	}

	s := service.Get()
	switch {
	case s.Running && s.Installed:
		add(OK, "background service running (pid %d), starts at login (%s)", s.PID, s.Where)
	case s.Running:
		add(Note, "background service running (pid %d) but not set to start at login", s.PID)
	case s.Installed:
		add(Fix, "background service set to start at login but not running: gh-runners service start")
	default:
		add(Fix, "background service not installed: gh-runners service install")
	}

	if msg := keepaliveCheck(runtime.GOOS, s); msg != "" {
		add(Fix, "%s", msg)
	}

	since, broken := service.InteropBroken()
	if msg := interopCheck(os.Getenv("WSL_DISTRO_NAME") != "", since, broken); msg != "" {
		add(Fix, "%s", msg)
	}

	if p := store.LoadPause(); p.Paused {
		add(Note, "this machine is paused: no runner, on-demand runner, sync or update runs; gh-runners resume turns them back on")
	}

	cfg, _ := store.LoadConfig()
	add(OK, "labels this machine answers to: %s", strings.Join(ops.MachineLabels(cfg), ", "))
	add(OK, "runners folder: %s", store.RunnersDir())
	if p := store.ProtectedFolder(store.RunnersDir()); p != "" {
		add(Fix, "the runners folder is inside %s, which macOS guards: it asks for access again and again. Move it in the dashboard (Runners folder) to %s; never grant Full Disk Access", p, store.DefaultRunnersDir())
	}
	if cfg.Sync.Auto {
		add(OK, "auto-sync on (every %s)", cfg.Sync.Interval.Or(time.Hour))
	}
	if st == nil {
		if x, err := control.GetStatus(); err == nil {
			st = &x
		}
	}
	add(OK, "%s", UpdateLine(cfg, st))
	if cfg.OnDemand.Enabled {
		if st != nil {
			add(OK, "on-demand: %s", st.OnDemand)
		} else {
			add(OK, "on-demand on")
		}
	}

	runners, _ := store.List()
	unregistered := 0
	for _, r := range runners {
		if !r.Configured() {
			unregistered++
		}
	}
	add(OK, "%d runners on this machine", len(runners))
	if unregistered > 0 {
		add(Fix, "%d runner folders were never registered (an add failed); add them again or remove them", unregistered)
	}
	return out
}

// UpdateLine says how often this machine checks for a new release and when
// the next check is due (st is the daemon status, or nil).
func UpdateLine(cfg store.Config, st *control.Status) string {
	s := "update check every " + store.ShortDuration(cfg.UpdateEvery())
	if cfg.UpdateInterval.Duration == 0 {
		s += " (default)"
	}
	if st != nil && !st.Update.Next.IsZero() {
		s += "; next " + st.Update.Next.Local().Format("15:04 Jan 2")
	}
	return s
}

// HasScope reports whether a comma separated X-OAuth-Scopes list has want.
func HasScope(scopes, want string) bool {
	for _, s := range strings.Split(scopes, ",") {
		if strings.TrimSpace(s) == want {
			return true
		}
	}
	return false
}

// keepaliveCheck warns on Windows when the login entry exists but the task
// that restarts a dead daemon does not.
func keepaliveCheck(goos string, s service.Status) string {
	if goos == "windows" && s.Installed && !s.Keepalive {
		return "the task that restarts a dead daemon is missing: gh-runners service install"
	}
	return ""
}

// interopCheck warns under WSL when the watchdog found that Windows programs
// cannot start from the distro.
func interopCheck(wsl bool, since time.Time, broken bool) string {
	if !wsl || !broken {
		return ""
	}
	when := ""
	if !since.IsZero() {
		when = " since " + since.Format("2006-01-02 15:04")
	}
	return "Windows programs cannot start from WSL" + when + " (WSL interop is broken); `wsl --shutdown` from Windows, not from inside WSL, brings it back, and also stops the daemon and the runners until WSL starts again"
}
