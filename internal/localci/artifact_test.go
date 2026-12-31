package localci

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestArtifactsStayInTheirFolders(t *testing.T) {
	top := t.TempDir()
	ws, run := filepath.Join(top, "ws"), filepath.Join(top, "run")
	for p, text := range map[string]string{"ws/out/a.txt": "ok", "private.txt": "no"} {
		p = filepath.Join(top, filepath.FromSlash(p))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	var log strings.Builder
	st := Step{With: map[string]string{"name": "build", "path": "out\n../private.txt\n" + filepath.ToSlash(filepath.Join(top, "private.txt"))}}
	if err := copyArtifact(st, ws, run, &log); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(run, "artifacts", "build", "out", "a.txt")); err != nil {
		t.Errorf("the artifact inside the checkout is missing: %v", err)
	}
	if _, err := os.Stat(filepath.Join(run, "artifacts", "build", "private.txt")); err == nil {
		t.Error("a file from outside the checkout was copied")
	}
	if n := strings.Count(log.String(), "outside the checkout"); n != 2 {
		t.Errorf("want both outside paths in the log, got:\n%s", log.String())
	}
	st.With["name"] = "../../elsewhere"
	if err := copyArtifact(st, ws, run, &log); err == nil {
		t.Error("an artifact name that leads out of the run's folder was accepted")
	}
}
