package web

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/MehdiMamas/gh-runners/internal/github"
	"github.com/MehdiMamas/gh-runners/internal/localci"
	"github.com/MehdiMamas/gh-runners/internal/store"
)

func TestCISettings(t *testing.T) {
	s, h := setup(t)
	s.ciDispatch = nil
	var got ciRepoView
	if code := api(t, h, "PUT", "/api/ci/o/r", `{"watch":true,"allow":[" @alice ",""]}`, &got); code != http.StatusOK {
		t.Fatalf("put: %d", code)
	}
	if got.Repo != "o/r" || !got.Watch || got.Post || got.Merge || len(got.Allow) != 1 || got.Allow[0] != "alice" {
		t.Fatalf("saved %+v", got)
	}
	cfg, _ := store.LoadConfig()
	if c := cfg.CI["o/r"]; !c.Watch || c.Post {
		t.Fatalf("config %+v", cfg.CI)
	}
	var v ciView
	if code := api(t, h, "GET", "/api/ci", "", &v); code != http.StatusOK || len(v.Repos) != 1 || v.Runs == nil {
		t.Fatalf("get: %d %+v", code, v)
	}
	// Everything off removes the entry.
	if code := api(t, h, "PUT", "/api/ci/o/r", `{}`, &got); code != http.StatusOK {
		t.Fatalf("put empty: %d", code)
	}
	cfg, _ = store.LoadConfig()
	if _, ok := cfg.CI["o/r"]; ok {
		t.Fatalf("entry kept: %+v", cfg.CI)
	}
}

func TestPutCIKeepsOtherFields(t *testing.T) {
	s, h := setup(t)
	s.ciDispatch = nil
	// A repo entry whose Allow holds the word collaborators survives a save
	// that does not touch it, and an entry equal to the zero value is removed.
	if code := api(t, h, "PUT", "/api/ci/o/r", `{"allow":["collaborators"]}`, nil); code != http.StatusOK {
		t.Fatalf("put: %d", code)
	}
	if code := api(t, h, "PUT", "/api/ci/o/r", `{"post":true,"allow":["collaborators"]}`, nil); code != http.StatusOK {
		t.Fatalf("put: %d", code)
	}
	cfg, _ := store.LoadConfig()
	if c := cfg.CI["o/r"]; !c.Post || len(c.Allow) != 1 || c.Allow[0] != "collaborators" {
		t.Fatalf("config %+v", c)
	}
	// A login next to the word survives a round trip through GET /api/ci.
	if code := api(t, h, "PUT", "/api/ci/o/r", `{"allow":["alice","collaborators"]}`, nil); code != http.StatusOK {
		t.Fatalf("put: %d", code)
	}
	var v ciView
	if code := api(t, h, "GET", "/api/ci", "", &v); code != http.StatusOK || len(v.Repos) != 1 ||
		len(v.Repos[0].Allow) != 2 || v.Repos[0].Allow[0] != "alice" || v.Repos[0].Allow[1] != "collaborators" {
		t.Fatalf("get: %d %+v", code, v)
	}
}

func TestCIRunValidation(t *testing.T) {
	s, h := setup(t)
	s.ciDispatch = nil
	for _, body := range []string{`{"repo":"o","pr":1}`, `{"repo":"o/r/x","pr":1}`, `{"repo":"o/r","pr":0}`, `nope`} {
		if code := api(t, h, "POST", "/api/ci/run", body, nil); code != http.StatusBadRequest {
			t.Errorf("%s: got %d, want 400", body, code)
		}
	}
	if code := api(t, h, "GET", "/api/ci/tasks/999", "", nil); code != http.StatusNotFound {
		t.Errorf("missing task: got %d", code)
	}
}

func TestCILogStaysInCIFolder(t *testing.T) {
	s, h := setup(t)
	s.ciDispatch = nil
	inside := filepath.Join(store.Home(), "ci", "o-r", "run", "logs", "a.log")
	_ = os.MkdirAll(filepath.Dir(inside), 0o755)
	_ = os.WriteFile(inside, []byte("hello\n"), 0o644)
	outside := filepath.Join(store.Home(), "config.json")
	s.addCIRun(ciRun{ID: "x", Repo: "o/r", PR: 1, Results: []localci.Result{
		{Job: "a", Log: inside}, {Job: "b", Log: outside}, {Job: "c", Log: filepath.Join(store.Home(), "ci", "..", "config.json")},
	}})
	var out map[string]string
	if code := api(t, h, "GET", "/api/ci/runs/x/logs/a", "", &out); code != http.StatusOK || out["text"] != "hello\n" && out["text"] != "hello" {
		t.Errorf("inside: %d %q", code, out["text"])
	}
	for _, job := range []string{"b", "c"} {
		if code := api(t, h, "GET", "/api/ci/runs/x/logs/"+job, "", nil); code != http.StatusForbidden {
			t.Errorf("%s: got %d, want 403", job, code)
		}
	}
	if code := api(t, h, "GET", "/api/ci/runs/x/logs/zz", "", nil); code != http.StatusNotFound {
		t.Errorf("missing job: got %d", code)
	}
}

func TestCIHistoryCapped(t *testing.T) {
	s, _ := setup(t)
	for i := 0; i < localci.MaxHistory+5; i++ {
		s.addCIRun(ciRun{ID: fmt.Sprint(i)})
	}
	runs := s.ciRuns()
	if len(runs) != localci.MaxHistory || runs[0].ID != fmt.Sprint(localci.MaxHistory+4) {
		t.Fatalf("got %d runs, newest %q", len(runs), runs[0].ID)
	}
}

func TestUpdateRefusedWhileCIRuns(t *testing.T) {
	s, h := setup(t)
	s.h.UpdateNow = func() { t.Error("update started during a Local CI run") }
	release := make(chan struct{})
	if _, err := s.ci.add("Local CI: o/r #1", []string{"o/r"}, func(io.Writer) error { <-release; return nil }); err != nil {
		t.Fatal(err)
	}
	var e struct {
		Error string `json:"error"`
	}
	if code := api(t, h, "POST", "/api/update", "", &e); code != http.StatusConflict || e.Error != "A Local CI run is in progress; update when it finishes." {
		t.Fatalf("update during a run: %d %+v", code, e)
	}
	close(release)
}

// ciHold queues a run that waits for release or for its context to end.
func ciHold(t *testing.T, s *Server, release chan struct{}, started chan int) *task {
	t.Helper()
	var tk *task
	tk, err := s.ci.add("Local CI: o/r #1", []string{"o/r"}, func(w io.Writer) error {
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()
		w.(*task).setCancel(cancel)
		if started != nil {
			started <- w.(*task).ID
		}
		select {
		case <-release:
		case <-ctx.Done():
			return ctx.Err()
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return tk
}

func TestCIRunNextAndCancelQueued(t *testing.T) {
	s, h := setup(t)
	release, started := make(chan struct{}), make(chan int, 3)
	first := ciHold(t, s, release, started)
	if got := <-started; got != first.ID {
		t.Fatalf("started %d", got)
	}
	a, b := ciHold(t, s, release, started), ciHold(t, s, release, started)
	if code := api(t, h, "POST", fmt.Sprintf("/api/ci/tasks/%d/next", b.ID), "", nil); code != http.StatusOK {
		t.Fatalf("next: %d", code)
	}
	if code := api(t, h, "POST", fmt.Sprintf("/api/ci/tasks/%d/next", first.ID), "", nil); code != http.StatusConflict {
		t.Fatalf("next of a running task: %d", code)
	}
	if code := api(t, h, "POST", "/api/ci/tasks/999/next", "", nil); code != http.StatusNotFound {
		t.Fatalf("next of an unknown task: %d", code)
	}
	if code := api(t, h, "DELETE", fmt.Sprintf("/api/ci/tasks/%d", a.ID), "", nil); code != http.StatusOK {
		t.Fatalf("cancel queued: %d", code)
	}
	if v := a.view(false); v.State != "cancelled" || v.Ended == "" {
		t.Fatalf("queued task after cancel: %+v", v)
	}
	if code := api(t, h, "DELETE", fmt.Sprintf("/api/ci/tasks/%d", a.ID), "", nil); code != http.StatusConflict {
		t.Fatalf("cancel twice: %d", code)
	}
	if code := api(t, h, "DELETE", "/api/ci/tasks/999", "", nil); code != http.StatusNotFound {
		t.Fatalf("cancel unknown: %d", code)
	}
	close(release)
	if got := <-started; got != b.ID {
		t.Fatalf("task %d ran after the first, want the moved one %d", got, b.ID)
	}
	select {
	case got := <-started:
		t.Fatalf("cancelled task %d ran", got)
	case <-time.After(200 * time.Millisecond):
	}
}

func TestCICancelRunning(t *testing.T) {
	s, h := setup(t)
	started := make(chan int, 1)
	tk := ciHold(t, s, make(chan struct{}), started)
	<-started
	if code := api(t, h, "DELETE", fmt.Sprintf("/api/ci/tasks/%d", tk.ID), "", nil); code != http.StatusOK {
		t.Fatalf("cancel running: %d", code)
	}
	for end := time.Now().Add(5 * time.Second); tk.view(false).State == "running" && time.Now().Before(end); {
		time.Sleep(10 * time.Millisecond)
	}
	if v := tk.view(false); v.State != "cancelled" || v.Error != "" {
		t.Fatalf("running task after cancel: %+v", v)
	}
}

func TestCITaskRoutesGuarded(t *testing.T) {
	_, h := setup(t)
	for _, c := range []struct{ method, path string }{{"POST", "/api/ci/tasks/1/next"}, {"DELETE", "/api/ci/tasks/1"}} {
		if w := do(t, h, req{method: c.method, path: c.path, cookie: true, origin: "http://127.0.0.1:47321"}); w.Code != http.StatusForbidden {
			t.Errorf("%s %s without X-GHR: %d", c.method, c.path, w.Code)
		}
		if w := do(t, h, req{method: c.method, path: c.path, cookie: true, header: true, origin: "http://evil.example"}); w.Code != http.StatusForbidden {
			t.Errorf("%s %s cross-origin: %d", c.method, c.path, w.Code)
		}
	}
}

func TestCIBusyNamesQueuedOrRunningTask(t *testing.T) {
	s := New(Hooks{}, "x")
	if why := s.CIBusy(); why != "" {
		t.Fatalf("empty queue: %q", why)
	}
	release := make(chan struct{})
	tk, err := s.ci.add("run", nil, func(io.Writer) error { <-release; return nil })
	if err != nil {
		t.Fatal(err)
	}
	if why := s.CIBusy(); !strings.Contains(why, strconv.Itoa(tk.ID)) {
		t.Fatalf("busy = %q, want task %d", why, tk.ID)
	}
	close(release)
	deadline := time.Now().Add(5 * time.Second)
	for s.CIBusy() != "" && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if why := s.CIBusy(); why != "" {
		t.Fatalf("after finish: %q", why)
	}
}

func pendingCount(s *Server) int {
	s.ci.mu.Lock()
	defer s.ci.mu.Unlock()
	return len(s.ci.pending)
}

// ciBlockWorker keeps the queue worker busy so later runs stay queued. The
// worker is released at cleanup, which then waits for the queue to drain so
// no run writes into the temp dir while it is being removed.
func ciBlockWorker(t *testing.T, s *Server) {
	t.Helper()
	release, started := make(chan struct{}), make(chan int, 1)
	ciHold(t, s, release, started)
	<-started
	t.Cleanup(func() {
		close(release)
		deadline := time.Now().Add(10 * time.Second)
		for s.ci.busy() > 0 && time.Now().Before(deadline) {
			time.Sleep(10 * time.Millisecond)
		}
	})
}

func TestCIRunDuplicateManualRequest(t *testing.T) {
	s, h := setup(t)
	ciBlockWorker(t, s)
	var a, b struct {
		Task     int  `json:"task"`
		Existing bool `json:"existing"`
	}
	body := `{"repo":"o/r","pr":5}`
	if code := api(t, h, "POST", "/api/ci/run", body, &a); code != http.StatusAccepted || a.Existing || a.Task == 0 {
		t.Fatalf("first: %d %+v", code, a)
	}
	if code := api(t, h, "POST", "/api/ci/run", body, &b); code != http.StatusAccepted || !b.Existing || b.Task != a.Task {
		t.Fatalf("second: %d %+v, want existing task %d", code, b, a.Task)
	}
	if n := pendingCount(s); n != 1 {
		t.Fatalf("%d queued, want 1", n)
	}
	// Another PR and a dry run of the same PR are separate runs.
	var c struct{ Task int }
	api(t, h, "POST", "/api/ci/run", `{"repo":"o/r","pr":6}`, &c)
	api(t, h, "POST", "/api/ci/run", `{"repo":"o/r","pr":5,"dry_run":true}`, &c)
	if n := pendingCount(s); n != 3 {
		t.Fatalf("%d queued, want 3", n)
	}
}

func TestCIRunDuplicatePushRequest(t *testing.T) {
	s, h := setup(t)
	ciBlockWorker(t, s)
	// The watch queues through queueCI with auto set.
	a, existing, err := s.queueCI("o", "r", 9, false, false, true, "", nil)
	if err != nil || existing {
		t.Fatalf("first push: %v existing=%v", err, existing)
	}
	b, existing, err := s.queueCI("o", "r", 9, false, false, true, "", nil)
	if err != nil || !existing || b.ID != a.ID {
		t.Fatalf("second push: %v existing=%v id=%d want %d", err, existing, b.ID, a.ID)
	}
	// A manual request after the push gets the same task.
	var m struct {
		Task     int  `json:"task"`
		Existing bool `json:"existing"`
	}
	api(t, h, "POST", "/api/ci/run", `{"repo":"o/r","pr":9}`, &m)
	if !m.Existing || m.Task != a.ID || pendingCount(s) != 1 {
		t.Fatalf("manual after push: %+v pending=%d", m, pendingCount(s))
	}
}

// Asking for other jobs or another machine is a new run, not the one waiting.
func TestCIRunOtherJobsOrMachineQueues(t *testing.T) {
	s, _ := setup(t)
	ciBlockWorker(t, s)
	first, _, err := s.queueCI("o", "r", 9, false, false, false, "", []string{"lint", "test"})
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		machine string
		jobs    []string
		same    bool
	}{
		{"", []string{"test", "lint"}, true}, // the order does not matter
		{"", []string{"sign"}, false},
		{"", nil, false}, // every job
		{"build-pc", []string{"lint", "test"}, false},
	} {
		got, existing, err := s.queueCI("o", "r", 9, false, false, false, c.machine, c.jobs)
		if err != nil || existing != c.same || (got.ID == first.ID) != c.same {
			t.Errorf("%q %q: existing=%v task=%d first=%d err=%v", c.machine, c.jobs, existing, got.ID, first.ID, err)
		}
	}
}

func TestCIRunWhileSamePRRunningQueuesOne(t *testing.T) {
	s, _ := setup(t)
	release, started := make(chan struct{}), make(chan int, 1)
	run := func(io.Writer) error { started <- 1; <-release; return nil }
	key := ciKey("o/r", 3, false, false, "", nil)
	running, existing, err := s.ci.addKeyed(key, "Local CI: o/r #3", []string{"o/r"}, run)
	if err != nil || existing {
		t.Fatal(err, existing)
	}
	<-started
	defer close(release)
	a, existing, err := s.ci.addKeyed(key, "Local CI: o/r #3", []string{"o/r"}, run)
	if err != nil || existing || a.ID == running.ID {
		t.Fatalf("follow-up: %v existing=%v id=%d running=%d", err, existing, a.ID, running.ID)
	}
	b, existing, err := s.ci.addKeyed(key, "Local CI: o/r #3", []string{"o/r"}, run)
	if err != nil || !existing || b.ID != a.ID || pendingCount(s) != 1 {
		t.Fatalf("third: %v existing=%v id=%d pending=%d", err, existing, b.ID, pendingCount(s))
	}
}

func TestCIEventsAPI(t *testing.T) {
	s, h := setup(t)
	dir := filepath.Join(store.Home(), "ci", "o-r", "pr1-abc-1")
	_ = os.MkdirAll(dir, 0o755)
	ev := localci.OpenEvents(dir)
	ev.Add("queued", "Queued Local CI for PR #1.")
	ev.AddEvent(localci.Event{Kind: "job_finished", Job: "a", Machine: "mac", Status: "PASS", Text: "Job a passed on mac."})
	s.addCIRun(ciRun{ID: "r1", Repo: "o/r", PR: 1, Dir: dir,
		Outcome: localci.Outcome{State: localci.NotPosted, Reason: "No comment: posting is off", Next: "Turn it on"}})

	var out struct {
		Events []localci.Event `json:"events"`
	}
	if code := api(t, h, "GET", "/api/ci/runs/r1/events", "", &out); code != http.StatusOK || len(out.Events) != 2 {
		t.Fatalf("events: %d %+v", code, out)
	}
	if out.Events[1].Machine != "mac" || out.Events[0].Kind != "queued" {
		t.Errorf("events = %+v", out.Events)
	}
	// The outcome is part of the list of runs.
	var list struct {
		Runs []ciRun `json:"runs"`
	}
	api(t, h, "GET", "/api/ci", "", &list)
	if len(list.Runs) != 1 || list.Runs[0].Outcome.Next != "Turn it on" {
		t.Errorf("runs = %+v", list.Runs)
	}
	if code := api(t, h, "GET", "/api/ci/runs/nope/events", "", nil); code != http.StatusNotFound {
		t.Errorf("unknown run: %d", code)
	}
	// A folder outside the CI folder is never read.
	s.addCIRun(ciRun{ID: "bad", Repo: "o/r", PR: 2, Dir: store.Home()})
	if code := api(t, h, "GET", "/api/ci/runs/bad/events", "", nil); code != http.StatusNotFound {
		t.Errorf("outside folder: %d", code)
	}
}

func TestCILiveRunAndLog(t *testing.T) {
	_, h := setup(t)
	dir := filepath.Join(store.Home(), "ci", "o-r", "pr5-def-2")
	_ = os.MkdirAll(filepath.Join(dir, "logs"), 0o755)
	_ = os.WriteFile(filepath.Join(dir, "logs", "build.log"), []byte("compiling\n"), 0o644)
	setJobs, done := localci.StartRunning(localci.RunningRun{Repo: "o/r", PR: 5, SHA: "def5678", Dir: dir})
	defer done()
	setJobs([]string{"build", "test"})
	ev := localci.OpenEvents(dir)
	ev.AddEvent(localci.Event{Kind: "job_started", Job: "build", Text: "Job build started."})

	var live struct {
		Runs []liveRun `json:"runs"`
	}
	if code := api(t, h, "GET", "/api/ci/live", "", &live); code != http.StatusOK || len(live.Runs) != 1 {
		t.Fatalf("live: %d %+v", code, live)
	}
	r := live.Runs[0]
	if r.PR != 5 || len(r.JobStates) != 2 || r.JobStates[0].State != "running" || r.JobStates[1].State != "queued" {
		t.Errorf("live run = %+v", r)
	}
	var lg map[string]string
	if code := api(t, h, "GET", "/api/ci/runs/"+r.ID+"/logs/build", "", &lg); code != http.StatusOK || !strings.Contains(lg["text"], "compiling") {
		t.Errorf("live log: %d %v", code, lg)
	}
	var evs struct {
		Events []localci.Event `json:"events"`
	}
	if code := api(t, h, "GET", "/api/ci/runs/"+r.ID+"/events", "", &evs); code != http.StatusOK || len(evs.Events) != 1 {
		t.Errorf("live events: %d %+v", code, evs)
	}
	done()
	api(t, h, "GET", "/api/ci/live", "", &live)
	if len(live.Runs) != 0 {
		t.Errorf("ended run still live: %+v", live.Runs)
	}
}

func ciTwoMachines() func() *localci.Dispatcher {
	return func() *localci.Dispatcher {
		return &localci.Dispatcher{Machines: func() []localci.Machine {
			return []localci.Machine{{Name: "PC1", ID: "id1"}, {Name: "PC2", ID: "id2"}}
		}}
	}
}

func TestCIRunQueuedJobsAndMachine(t *testing.T) {
	s, h := setup(t)
	ciBlockWorker(t, s)
	s.ciDispatch = ciTwoMachines()
	var a struct{ Task int }
	if code := api(t, h, "POST", "/api/ci/run", `{"repo":"o/r","pr":3,"machine":"pc2","jobs":["x","y"]}`, &a); code != http.StatusAccepted || a.Task == 0 {
		t.Fatalf("post: %d %+v", code, a)
	}
	v := s.ci.get(a.Task).view(false)
	if v.Machine != "pc2" || len(v.Jobs) != 2 || v.Jobs[0] != "x" || v.Jobs[1] != "y" {
		t.Fatalf("task view %+v", v)
	}
	ms := s.pinnedDispatcher("pc2").Machines()
	if len(ms) != 1 || ms[0].Name != "PC2" {
		t.Fatalf("pinned machines %+v", ms)
	}
	if ms := s.pinnedDispatcher("").Machines(); len(ms) != 2 {
		t.Fatalf("unpinned machines %+v", ms)
	}
}

func TestCIRunUnknownMachine(t *testing.T) {
	s, h := setup(t)
	ciBlockWorker(t, s)
	s.ciDispatch = ciTwoMachines()
	if code := api(t, h, "POST", "/api/ci/run", `{"repo":"o/r","pr":3,"machine":"nope"}`, nil); code != http.StatusBadRequest {
		t.Fatalf("got %d, want 400", code)
	}
	if n := pendingCount(s); n != 0 {
		t.Fatalf("%d queued, want 0", n)
	}
}

// TestWatchApprovalRequeuesOnce: a head that already ran is queued once more,
// for its secret jobs, when an allowed login approves that exact commit.
func TestWatchApprovalRequeuesOnce(t *testing.T) {
	s, _ := setup(t)
	s.ciDispatch = nil
	wf := "jobs:\n  up:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ${{ secrets.UP_TOKEN }}\n"
	var approved atomic.Bool
	var reviewCalls atomic.Int32
	fake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/user":
			_, _ = io.WriteString(w, `{"login":"me"}`)
		case r.URL.Path == "/repos/o/r/pulls":
			_, _ = io.WriteString(w, `[{"number":7,"title":"t","state":"open","user":{"login":"me"},"head":{"sha":"abcdef1234","repo":{"full_name":"o/r"}},"base":{"repo":{"full_name":"o/r"}}}]`)
		case strings.HasSuffix(r.URL.Path, "/pulls/7/reviews"):
			reviewCalls.Add(1)
			if approved.Load() {
				_, _ = io.WriteString(w, `[{"state":"APPROVED","commit_id":"abcdef1234","user":{"login":"me"}}]`)
			} else {
				_, _ = io.WriteString(w, `[]`)
			}
		case strings.Contains(r.URL.Path, "/contents/"):
			_ = json.NewEncoder(w).Encode(map[string]string{"encoding": "base64", "content": base64.StdEncoding.EncodeToString([]byte(wf))})
		default:
			http.NotFound(w, r) // the queued runs then end at once
		}
	}))
	defer fake.Close()
	old := github.APIBase
	github.APIBase = fake.URL
	t.Cleanup(func() { github.APIBase = old })
	t.Setenv("GH_RUNNERS_TOKEN", "tok")
	cfg, _ := store.LoadConfig()
	cfg.CI = map[string]store.CIRepo{"o/r": {Watch: true}}
	if err := store.SaveConfig(cfg); err != nil {
		t.Fatal(err)
	}
	queued := func() int {
		s.ci.mu.Lock()
		defer s.ci.mu.Unlock()
		return len(s.ci.list)
	}
	settle := func() {
		for end := time.Now().Add(10 * time.Second); s.ci.busy() > 0 && time.Now().Before(end); {
			time.Sleep(20 * time.Millisecond)
		}
	}
	ctx := context.Background()
	s.ciWatchOnce(ctx)
	settle()
	if n := queued(); n != 1 {
		t.Fatalf("new head: %d runs queued, want 1", n)
	}
	s.ciWatchOnce(ctx)
	settle()
	if n := queued(); n != 1 {
		t.Fatalf("not approved yet: %d runs queued, want 1", n)
	}
	approved.Store(true)
	s.ciWatchOnce(ctx)
	settle()
	if n := queued(); n != 2 {
		t.Fatalf("approved: %d runs queued, want 2", n)
	}
	calls := reviewCalls.Load()
	s.ciWatchOnce(ctx)
	settle()
	if n := queued(); n != 2 || reviewCalls.Load() != calls {
		t.Fatalf("after the approval run: %d runs queued (want 2), %d more review fetches", n, reviewCalls.Load()-calls)
	}
}
