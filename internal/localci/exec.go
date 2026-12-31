package localci

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/MehdiMamas/gh-runners/internal/proc"
)

// Status is the outcome of one job.
type Status string

const (
	Pass        Status = "PASS"
	Fail        Status = "FAIL"
	Skipped     Status = "SKIPPED"
	Unsupported Status = "UNSUPPORTED"
	// Blocked is an infrastructure error (e.g. an emulator port taken by
	// something outside gh-runners). It is not a test failure: nothing is
	// posted red and nothing is merged.
	Blocked Status = "BLOCKED"
)

// Result is what happened to one job.
type Result struct {
	Job      string
	Status   Status
	Reason   string // why it was skipped or unsupported, or the failing step
	Duration time.Duration
	Log      string // path of the job's log file
	Machine  string // which machine ran it; empty when nothing ran
	// Infra is set when the job failed on a tool crash (see infraMarkers)
	// that a retry did not clear, not on a test.
	Infra bool
	// Offline is set when the machine running the job dropped, so another
	// machine may try it. A test failure or an Infra crash never sets it.
	Offline bool
}

// DefaultJobTimeout ends a job that has no timeout-minutes of its own.
const DefaultJobTimeout = 60 * time.Minute

// minuteUnit is what one timeout-minutes is worth; tests shorten it.
var minuteUnit = time.Minute

// JobSpec is everything an executor needs to run one job.
type JobSpec struct {
	Name    string
	Job     *Job
	Tarball string // downloaded source archive
	RunDir  string // per-job folder: workspace and artifacts go here
	Log     string
	Env     []string // scrubbed environment, KEY=VALUE
	// RunEnv lets a fleet member rebuild the environment itself; the host's
	// Env never leaves the host.
	RunEnv RunEnv
	// SecretEnv are the env pairs whose value came from a secret, and
	// SecretValues every secret value the job reads (masked in its log).
	// Never serialised: a job with secrets runs only on this machine.
	SecretEnv    map[string]string `json:"-"`
	SecretValues []string          `json:"-"`
}

// Executor runs one job. The local executor runs it on this machine; a
// fleet member can implement the same interface later.
type Executor interface {
	RunJob(ctx context.Context, spec JobSpec) Result
}

// LocalExecutor runs jobs natively on this machine.
type LocalExecutor struct{}

// RunEnv describes the pull request a run is for.
type RunEnv struct {
	Repo      string // owner/repo
	SHA       string
	Ref       string
	Workspace string
}

// keepKeys are the parent variables jobs may see. The second group matters
// on Windows, where nothing starts without SystemRoot and friends.
var keepKeys = map[string]bool{
	"PATH": true, "HOME": true, "USER": true, "LANG": true, "TMPDIR": true, "SHELL": true, "LOGNAME": true,
	"JAVA_HOME": true, "ANDROID_HOME": true, "ANDROID_SDK_ROOT": true, "PUB_CACHE": true, "FLUTTER_ROOT": true,
	"SYSTEMROOT": true, "TEMP": true, "TMP": true, "USERPROFILE": true, "APPDATA": true, "LOCALAPPDATA": true,
	"PROGRAMFILES": true, "PROGRAMFILES(X86)": true, "PROGRAMDATA": true, "COMSPEC": true, "PATHEXT": true,
	"USERNAME": true, "HOMEDRIVE": true, "HOMEPATH": true,
}

// keepEnv reports whether a parent variable is passed on. Windows names are
// case-insensitive (Path, SystemRoot); elsewhere they are exact.
func keepEnv(k string) bool {
	if runtime.GOOS == "windows" {
		return keepKeys[strings.ToUpper(k)]
	}
	switch k {
	case "PATH", "HOME", "USER", "LANG", "TMPDIR", "SHELL", "LOGNAME", "JAVA_HOME", "ANDROID_HOME", "ANDROID_SDK_ROOT", "PUB_CACHE", "FLUTTER_ROOT":
		return true
	}
	return false
}

// envKey gives Windows variables one spelling so Path and PATH do not clash.
func envKey(k string) string {
	if runtime.GOOS == "windows" {
		return strings.ToUpper(k)
	}
	return k
}

var secretKey = regexp.MustCompile(`(?i)TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|API_?KEY`)

// freshEnvFn is a variable so tests can run without the host registry.
var freshEnvFn = freshEnv

// ScrubEnv builds the environment steps run in: a few basics from the
// parent plus CI=true and the GITHUB_* values a script may read. Nothing
// else from the parent leaks in, and no key that looks like a credential is
// ever kept.
func ScrubEnv(parent []string, r RunEnv, extra map[string]string) []string {
	have := map[string]string{}
	for _, kv := range freshEnvFn(parent) {
		k, v, ok := strings.Cut(kv, "=")
		if !ok {
			continue
		}
		if keepEnv(k) {
			have[envKey(k)] = v
		}
	}
	have["CI"] = "true"
	have["GITHUB_SHA"] = r.SHA
	have["GITHUB_REF"] = r.Ref
	have["GITHUB_WORKSPACE"] = r.Workspace
	have["GITHUB_REPOSITORY"] = r.Repo
	have["GITHUB_EVENT_NAME"] = "pull_request"
	for k, v := range extra {
		if strings.Contains(v, "${{") {
			continue // an expression we cannot evaluate
		}
		have[k] = v
	}
	var out []string
	for k, v := range have {
		if secretKey.MatchString(k) {
			continue
		}
		out = append(out, k+"="+v)
	}
	return out
}

// Extract unpacks a GitHub source tarball into dest, dropping its single
// top-level folder and refusing paths that escape dest. Where the OS won't
// create a symlink it copies the target instead; links it can't resolve are
// returned as log lines.
func Extract(tarball, dest string) ([]string, error) {
	f, err := os.Open(tarball)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	gz, err := gzip.NewReader(f)
	if err != nil {
		return nil, err
	}
	defer gz.Close()
	tr := tar.NewReader(gz)
	if err := os.MkdirAll(dest, 0o755); err != nil {
		return nil, err
	}
	// All writes go through root, so a symlink from the tarball that points
	// out of dest can't lead a later entry out with it.
	root, err := os.OpenRoot(dest)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	var links []pendingLink
	for {
		h, err := tr.Next()
		if err == io.EOF {
			return resolveLinks(root, links), nil
		}
		if err != nil {
			return nil, err
		}
		if h.Typeflag == tar.TypeXGlobalHeader {
			continue
		}
		_, rel, _ := strings.Cut(filepath.ToSlash(h.Name), "/")
		if rel == "" {
			continue
		}
		name := filepath.Clean(filepath.FromSlash(rel))
		if !filepath.IsLocal(name) {
			return nil, fmt.Errorf("tarball path escapes the workspace: %s", h.Name)
		}
		switch h.Typeflag {
		case tar.TypeDir:
			err = root.MkdirAll(name, 0o755)
		case tar.TypeReg:
			if err = root.MkdirAll(filepath.Dir(name), 0o755); err != nil {
				return nil, err
			}
			var w *os.File
			if w, err = root.OpenFile(name, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, os.FileMode(h.Mode)&0o777|0o200); err != nil {
				return nil, err
			}
			_, err = io.Copy(w, tr)
			if cerr := w.Close(); err == nil {
				err = cerr
			}
		case tar.TypeSymlink:
			if err = root.MkdirAll(filepath.Dir(name), 0o755); err == nil {
				if err = symlink(root, h.Linkname, name); err != nil {
					links = append(links, pendingLink{name, h.Linkname})
					err = nil
				}
			}
		}
		if err != nil {
			return nil, err
		}
	}
}

// RunJob extracts the source into the job's own folder (jobs run in parallel
// and share files like package.json, so each gets a fresh copy), then runs
// the steps in order.
func (LocalExecutor) RunJob(ctx context.Context, spec JobSpec) Result {
	start := time.Now()
	res := Result{Job: spec.Name, Log: spec.Log}
	finish := func(s Status, reason string) Result {
		res.Status, res.Reason, res.Duration = s, reason, time.Since(start)
		return res
	}
	if err := os.MkdirAll(filepath.Dir(spec.Log), 0o755); err != nil {
		return finish(Fail, err.Error())
	}
	lf, err := os.Create(spec.Log)
	if err != nil {
		return finish(Fail, err.Error())
	}
	defer lf.Close()
	// Everything written to the log goes through logw; with secrets it hides
	// their values, also when one is split across two writes.
	var logw io.Writer = lf
	flush := func() {}
	if len(spec.SecretValues) > 0 {
		mw := newMaskWriter(lf, spec.SecretValues)
		logw, flush = mw, func() { _ = mw.Flush() }
		defer flush()
	}
	// Whatever the steps started and left running (an emulator that
	// detached itself) goes with the job, whether it passed, failed or was
	// cancelled.
	defer KillUnder(spec.RunDir)
	// Every process the steps start joins one job object, so closing it
	// (declared last, so it runs first) kills what a dead parent left behind.
	g := proc.NewGroup()
	defer g.Close()
	ctx = withGroup(ctx, g)
	ws := filepath.Join(spec.RunDir, "src")
	skipped, err := Extract(spec.Tarball, ws)
	if err != nil {
		fmt.Fprintln(logw, "extract failed:", err)
		return finish(Fail, "extract failed")
	}
	for _, line := range skipped {
		fmt.Fprintln(logw, line)
	}
	// Emulator jobs need their ports free; the emulator lock is already
	// held, so a taken port belongs to something outside gh-runners.
	if _, emu := spec.Job.Requires(); emu {
		if msg := CheckPorts(ctx, EmulatorPorts(ws)); msg != "" {
			fmt.Fprintln(logw, "::error "+msg)
			return finish(Blocked, msg)
		}
	}
	env := append([]string{}, spec.Env...)
	env = append(env, "GITHUB_WORKSPACE="+bashPath(ws))
	for k, v := range spec.SecretEnv {
		env = append(env, k+"="+v)
	}
	jobTimeout := spec.Job.Timeout
	if jobTimeout <= 0 {
		jobTimeout = DefaultJobTimeout
	}
	jctx, cancelJob := context.WithTimeout(ctx, jobTimeout)
	defer cancelJob()
	failed, failedStep, timedOut, infra := false, "", "", ""
	for i, st := range spec.Job.Steps {
		label := st.Name
		if label == "" {
			label = st.Uses
		}
		if label == "" {
			label = firstLine(st.Run)
		}
		switch EvalIf(st.If, nil) {
		case CondFailure:
			if !failed {
				continue
			}
		case CondAlways:
		case CondTrue:
			if failed {
				continue
			}
		default:
			fmt.Fprintf(logw, "::step %d (%s): skipped, unsupported condition %q\n", i+1, label, st.If)
			continue
		}
		fmt.Fprintf(logw, "::step %d: %s\n", i+1, label)
		var err error
		for attempt := 0; attempt < 2; attempt++ {
			sctx, cancelStep, limit := jctx, func() {}, jobTimeout
			if st.Timeout > 0 {
				sctx, cancelStep = context.WithTimeout(jctx, st.Timeout)
				limit = st.Timeout
			}
			flush()
			off, _ := lf.Seek(0, io.SeekCurrent)
			if st.Uses != "" {
				err = runUses(sctx, st, ws, spec.RunDir, env, logw)
			} else {
				err = runScript(sctx, st, spec.Job, ws, env, logw)
			}
			flush()
			expired := errors.Is(sctx.Err(), context.DeadlineExceeded) && ctx.Err() == nil
			cancelStep()
			if expired {
				if jctx.Err() != nil {
					limit = jobTimeout
				}
				if timedOut == "" {
					timedOut = fmt.Sprintf("timed out after %s in step %s", limit, label)
				}
				if err == nil {
					err = errors.New(timedOut)
				}
				break
			}
			out := stepOutput(spec.Log, off)
			if err == nil {
				if testFailed(out) {
					err = errors.New("test output reports failures (exit code was 0)")
				}
				break
			}
			marker := infraMarker(out)
			if marker == "" {
				break
			}
			if attempt == 0 {
				fmt.Fprintf(logw, "::retry step %d: %s\n", i+1, marker)
				continue
			}
			res.Infra = true
			infra = fmt.Sprintf("infrastructure failure: %s (retried once)", marker)
		}
		if err != nil {
			fmt.Fprintf(logw, "::error %v\n", err)
			if !failed {
				failed, failedStep = true, label
			}
		}
		if jctx.Err() != nil {
			break
		}
	}
	flush()
	if failed {
		if portClashLog(spec.Log) {
			return finish(Blocked, "port clash with another process")
		}
		if timedOut != "" {
			return finish(Fail, timedOut)
		}
		if infra != "" {
			return finish(Fail, infra)
		}
		return finish(Fail, "step failed: "+failedStep)
	}
	return finish(Pass, "")
}

// knownUses is the set of actions the local CI can stand in for.
func knownUses(uses string) bool {
	for _, p := range []string{"actions/checkout", "actions/setup-node", "actions/setup-java", "subosito/flutter-action", "actions/upload-artifact"} {
		if strings.HasPrefix(uses, p+"@") || uses == p {
			return true
		}
	}
	return false
}

func runUses(ctx context.Context, st Step, ws, runDir string, env []string, log io.Writer) error {
	name, _, _ := strings.Cut(st.Uses, "@")
	switch name {
	case "actions/checkout":
		return gitInit(ctx, ws, env, log, envValue(env, "GITHUB_REPOSITORY"), envValue(env, "GITHUB_SHA"))
	case "actions/setup-node":
		out, err := capture(ctx, ws, env, "node", "--version")
		if err != nil {
			return fmt.Errorf("node is not installed: %v", err)
		}
		want := st.With["node-version"]
		if want == "" && st.With["node-version-file"] != "" {
			if p := filepath.FromSlash(st.With["node-version-file"]); filepath.IsLocal(p) {
				b, _ := os.ReadFile(filepath.Join(ws, p))
				want = strings.TrimSpace(string(b))
			}
		}
		if wm, gm := majorOf(want), majorOf(out); wm != "" && wm != gm {
			fmt.Fprintf(log, "warning: workflow wants node %s, this machine has %s; continuing\n", want, strings.TrimSpace(out))
		}
		return nil
	case "actions/setup-java":
		return runCmd(ctx, ws, env, log, "java", "-version")
	case "subosito/flutter-action":
		return runCmd(ctx, ws, env, log, "flutter", "--version")
	case "actions/upload-artifact":
		return copyArtifact(st, ws, runDir, log)
	}
	return fmt.Errorf("unsupported action %s", st.Uses)
}

func runScript(ctx context.Context, st Step, j *Job, ws string, env []string, log io.Writer) error {
	script := st.Run
	if runtime.GOOS != "linux" {
		script = strings.ReplaceAll(script, "playwright install --with-deps", "playwright install")
	}
	dir := ws
	wd := st.WorkDir
	if wd == "" {
		wd = j.WorkDir
	}
	if wd != "" {
		dir = filepath.Join(ws, filepath.FromSlash(wd))
	}
	stepEnv := env
	for k, v := range mergeEnv(j.Env, st.Env) {
		if !strings.Contains(v, "${{") && !secretKey.MatchString(k) {
			stepEnv = append(stepEnv, k+"="+v)
		}
	}
	bash, stepEnv, err := bashFor(stepEnv)
	if err != nil {
		return err
	}
	return runCmd(ctx, dir, stepEnv, log, bash, "-eo", "pipefail", "-c", script)
}

// bashFor returns the bash to run and the env to run it in. On Windows that
// is Git Bash, with Git's usr\bin (sh, ls, grep, ...) first on PATH.
func bashFor(env []string) (string, []string, error) {
	bash, err := BashPath()
	if err != nil {
		return "", nil, fmt.Errorf("bash is not installed (on Windows install Git for Windows): %w", err)
	}
	if runtime.GOOS != "windows" {
		return bash, env, nil
	}
	gitRoot := filepath.Dir(filepath.Dir(bash))
	if strings.EqualFold(filepath.Base(filepath.Dir(bash)), "bin") && strings.EqualFold(filepath.Base(filepath.Dir(filepath.Dir(bash))), "usr") {
		gitRoot = filepath.Dir(filepath.Dir(filepath.Dir(bash)))
	}
	extra := filepath.Join(gitRoot, "usr", "bin") + ";" + filepath.Join(gitRoot, "bin")
	out := make([]string, 0, len(env)+1)
	for _, kv := range env {
		if k, v, _ := strings.Cut(kv, "="); strings.EqualFold(k, "PATH") {
			kv = "PATH=" + extra + ";" + v
			extra = ""
		}
		out = append(out, kv)
	}
	if extra != "" {
		out = append(out, "PATH="+extra)
	}
	return bash, out, nil
}

// bashPath gives bash a path it understands: forward slashes on Windows.
func bashPath(p string) string {
	if runtime.GOOS == "windows" {
		return filepath.ToSlash(p)
	}
	return p
}

func mergeEnv(a, b map[string]string) map[string]string {
	m := map[string]string{}
	for k, v := range a {
		m[k] = v
	}
	for k, v := range b {
		m[k] = v
	}
	return m
}

func runCmd(ctx context.Context, dir string, env []string, log io.Writer, name string, args ...string) error {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Dir, cmd.Env, cmd.Stdout, cmd.Stderr = dir, env, log, log
	// A cancelled step takes everything it started with it: a leftover
	// child would keep the job log open (Windows cannot delete it) and keep
	// ports such as the emulators' taken.
	proc.Supervise(cmd)
	cmd.Cancel = func() error { proc.Terminate(cmd, 3*time.Second); return nil }
	cmd.WaitDelay = 8 * time.Second
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	groupFrom(ctx).Add(cmd)
	if err := cmd.Wait(); err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	// A step whose context ended never passes, even when the shell of a
	// killed process tree still exited 0.
	if err := ctx.Err(); err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	return nil
}

// stepOutput is the job log from offset off on: what one step wrote.
func stepOutput(path string, off int64) string {
	b, err := os.ReadFile(path)
	if err != nil || off < 0 || off > int64(len(b)) {
		return ""
	}
	return string(b[off:])
}

func capture(ctx context.Context, dir string, env []string, name string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Dir, cmd.Env = dir, env
	out, err := cmd.Output()
	return string(out), err
}

var majorRe = regexp.MustCompile(`\d+`)

// majorOf returns the first number in a version like "v20.11.0" or "lts/iron".
func majorOf(v string) string {
	m := majorRe.FindString(v)
	if m == "" {
		return ""
	}
	n, _ := strconv.Atoi(m)
	return strconv.Itoa(n)
}

func firstLine(s string) string {
	l, _, _ := strings.Cut(strings.TrimSpace(s), "\n")
	return l
}

// copyArtifact copies upload-artifact's with.path entries (one per line)
// into <runDir>/artifacts/<name>/. The name and paths are the pull request's,
// so ones that lead out of the two folders are refused.
func copyArtifact(st Step, ws, runDir string, log io.Writer) error {
	name := filepath.FromSlash(st.With["name"])
	if name != "" && !filepath.IsLocal(name) {
		return fmt.Errorf("artifact name %q is not a plain name", st.With["name"])
	}
	out := filepath.Join(runDir, "artifacts", name)
	for _, p := range strings.Split(st.With["path"], "\n") {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		if !filepath.IsLocal(filepath.FromSlash(p)) {
			fmt.Fprintf(log, "artifact path %s is outside the checkout, skipping\n", p)
			continue
		}
		src := filepath.Join(ws, filepath.FromSlash(p))
		if _, err := os.Stat(src); err != nil {
			fmt.Fprintf(log, "artifact path %s not found, skipping\n", p)
			continue
		}
		if err := copyTree(src, filepath.Join(out, filepath.Base(src))); err != nil {
			return fmt.Errorf("copy artifact %s: %w", p, err)
		}
	}
	return nil
}

// copyTree copies a file or folder (symlinks are skipped).
func copyTree(src, dst string) error {
	return filepath.Walk(src, func(p string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(src, p)
		target := filepath.Join(dst, rel)
		switch {
		case info.IsDir():
			return os.MkdirAll(target, 0o755)
		case info.Mode().IsRegular():
			if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
				return err
			}
			b, err := os.ReadFile(p)
			if err != nil {
				return err
			}
			return os.WriteFile(target, b, info.Mode().Perm())
		}
		return nil
	})
}

var portClashRe = regexp.MustCompile(`(?i)is already used|EADDRINUSE|address already in use|port taken|Could not start .*port`)

// portClashLog reports whether the tail of a job log shows a port-in-use
// error: another process held the port, so the job did not really fail.
func portClashLog(path string) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	const tail = 64 << 10
	if st, err := f.Stat(); err == nil && st.Size() > tail {
		f.Seek(st.Size()-tail, io.SeekStart)
	}
	b, _ := io.ReadAll(f)
	return portClashRe.Match(b)
}
