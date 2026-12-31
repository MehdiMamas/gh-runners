package ops

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/MehdiMamas/gh-runners/internal/github"
	"github.com/MehdiMamas/gh-runners/internal/runner"
	"github.com/MehdiMamas/gh-runners/internal/store"
)

// fakePackage puts a runner package in the cache whose config script notes
// its arguments in the file $ADD_ARGS and fails, as GitHub's does for a name
// that is taken. It returns the file name of the package.
func fakePackage(t *testing.T, osName, arch string) string {
	t.Helper()
	name, script := "config.sh", "#!/bin/sh\necho \"$@\" >>\"$ADD_ARGS\"\nexit 1\n"
	file := "actions-runner-" + osName + "-" + arch + "-2.999.0.tar.gz"
	var buf bytes.Buffer
	if runtime.GOOS == "windows" {
		name, script = "config.cmd", "@echo %*>>\"%ADD_ARGS%\"\r\n@exit /b 1\r\n"
		file = strings.TrimSuffix(file, ".tar.gz") + ".zip"
		zw := zip.NewWriter(&buf)
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := io.WriteString(w, script); err != nil {
			t.Fatal(err)
		}
		if err := zw.Close(); err != nil {
			t.Fatal(err)
		}
	} else {
		gz := gzip.NewWriter(&buf)
		tw := tar.NewWriter(gz)
		if err := tw.WriteHeader(&tar.Header{Name: name, Typeflag: tar.TypeReg, Mode: 0o755, Size: int64(len(script))}); err != nil {
			t.Fatal(err)
		}
		if _, err := io.WriteString(tw, script); err != nil {
			t.Fatal(err)
		}
		if err := tw.Close(); err != nil {
			t.Fatal(err)
		}
		if err := gz.Close(); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.MkdirAll(store.CacheDir(), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(store.CacheDir(), file), buf.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
	return file
}

// A first add whose name turns out to be taken fails, and trying again must
// fail the same way: the leftovers of the first try are not a runner of this
// copy, so they are no reason to replace the other copy's registration.
func TestFirstAddRetryNeverReplaces(t *testing.T) {
	t.Setenv("GH_RUNNERS_HOME", t.TempDir())
	args := filepath.Join(t.TempDir(), "args")
	t.Setenv("ADD_ARGS", args)
	osName, arch, err := runner.Platform()
	if err != nil {
		t.Skip(err)
	}
	file := fakePackage(t, osName, arch)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/repos/o/r/actions/runners/downloads" {
			http.NotFound(w, r)
			return
		}
		_ = json.NewEncoder(w).Encode([]map[string]string{{"os": osName, "architecture": arch, "filename": file}})
	}))
	t.Cleanup(srv.Close)
	c := github.New("t")
	c.BaseURL = srv.URL
	for range 2 {
		o := AddOptions{Name: "box", RegistrationToken: "reg"} // GitHub's list is not read
		if _, err := Add(context.Background(), c, github.Scope{Owner: "o", Repo: "r"}, o, io.Discard); err == nil {
			t.Fatal("the config script failed, but Add did not")
		}
	}
	b, err := os.ReadFile(args)
	if err != nil {
		t.Fatal(err)
	}
	if got := string(b); strings.Count(got, "--name box") != 2 || strings.Contains(got, "--replace") {
		t.Fatalf("config script calls:\n%s", got)
	}
	if left, err := store.List(); err != nil || len(left) != 0 {
		t.Fatalf("a failed first add left %v, %v", left, err)
	}
}
