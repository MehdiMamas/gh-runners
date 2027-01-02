package web

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
)

func waitTaskSignal(t *testing.T, signal <-chan struct{}, what string) {
	t.Helper()
	select {
	case <-signal:
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for " + what)
	}
}

func TestRemoteAddDoesNotWaitForBlockedRunnerStatusRefresh(t *testing.T) {
	b := &blockedAddFixture{
		tokenAsked: make(chan struct{}), releaseToken: make(chan struct{}),
		listAsked: make(chan struct{}), releaseList: make(chan struct{}),
	}
	f := newFleetTest(t, b)
	if runtime.GOOS == "windows" {
		t.Setenv("PATH", filepath.Join(os.Getenv("SystemRoot"), "System32"))
	}
	var releaseToken, releaseList sync.Once
	defer releaseToken.Do(func() { close(b.releaseToken) })
	defer releaseList.Do(func() { close(b.releaseList) })

	var started struct{ Task int }
	if code := f.remote(t, "POST", "/api/add", `{"repos":["octo/private"],"no_startup":true}`, &started); code != 202 {
		t.Fatalf("add: %d", code)
	}
	waitTaskSignal(t, b.tokenAsked, "registration token")
	b.blockList.Store(true)
	refreshDone := make(chan struct{})
	go func() {
		defer close(refreshDone)
		_ = do(t, f.host, req{method: "GET", path: "/api/machines/" + f.id + "/api/github-runners?fresh=1", cookie: true, header: true, origin: "http://127.0.0.1:47321"})
	}()
	waitTaskSignal(t, b.listAsked, "runner status request through the fleet")
	releaseToken.Do(func() { close(b.releaseToken) })

	var tv taskView
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		f.remote(t, "GET", fmt.Sprintf("/api/tasks/%d", started.Task), "", &tv)
		if strings.Contains(tv.Log, "is ready.") {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !strings.Contains(tv.Log, "is ready.") {
		t.Fatalf("add never reached the reported point: %+v", tv)
	}
	nextDone := make(chan struct{})
	if _, err := f.member.tasks.add("next task", nil, func(io.Writer) error {
		close(nextDone)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	select {
	case <-nextDone:
	case <-time.After(time.Second):
		t.Fatalf("add printed is ready but held the next task while runner status stayed blocked: %+v", tv)
	}
	select {
	case <-refreshDone:
		t.Fatal("status refresh was expected to remain blocked")
	default:
	}
	f.remote(t, "GET", fmt.Sprintf("/api/tasks/%d", started.Task), "", &tv)
	if tv.State != "done" {
		t.Fatalf("add: %+v", tv)
	}
	releaseList.Do(func() { close(b.releaseList) })
	waitTaskSignal(t, refreshDone, "status refresh completion")
	b.blockList.Store(false)
	countLists := func() int {
		n := 0
		for _, call := range f.github() {
			if strings.HasPrefix(call, "GET /repos/octo/private/actions/runners ") {
				n++
			}
		}
		return n
	}
	before := countLists()
	var states map[string]string
	if code := f.remote(t, "GET", "/api/github-runners", "", &states); code != 200 {
		t.Fatalf("refresh after invalidation: %d", code)
	}
	if countLists() != before+1 {
		t.Fatal("invalidation during an in-flight refresh was lost")
	}
}

func TestRunnerCachesInvalidateWithoutWaitingForNetworkFetch(t *testing.T) {
	var repos repoCache
	var remote remoteCache
	repos.mu.Lock()
	remote.mu.Lock()
	defer repos.mu.Unlock()
	defer remote.mu.Unlock()
	done := make(chan struct{})
	go func() {
		repos.reset()
		remote.reset()
		close(done)
	}()
	waitTaskSignal(t, done, "nonblocking invalidation")
	if !repos.dirty.Load() || !remote.dirty.Load() {
		t.Fatal("cache invalidation was lost")
	}
}
