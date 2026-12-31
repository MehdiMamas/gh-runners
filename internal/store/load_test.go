package store

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLoadTakesOnlyPlainIDs(t *testing.T) {
	t.Setenv("GH_RUNNERS_HOME", t.TempDir())
	if err := Save(Runner{ID: "octo__web", Owner: "octo", Repo: "web", Name: "pc"}); err != nil {
		t.Fatal(err)
	}
	if r, err := Load("octo__web"); err != nil || r.Name != "pc" {
		t.Fatalf("Load: %+v, %v", r, err)
	}
	// Even with a runner file there, a folder above is not a runner.
	if err := os.WriteFile(filepath.Join(RunnersDir(), "..", metaFile), []byte(`{"name":"x"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"", ".", "..", "../runners/octo__web", `..\runners\octo__web`, "octo__web/.", "C:octo__web"} {
		if _, err := Load(id); err == nil {
			t.Errorf("Load(%q) was accepted", id)
		}
	}
}
