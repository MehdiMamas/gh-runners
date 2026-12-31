//go:build windows

package ops

import (
	"os"
	"path/filepath"
	"testing"
)

func TestWindowsServiceTakesOnlyRunnerServices(t *testing.T) {
	for _, name := range []string{"actions.runner.octo-web.pc-1", "actions.runner.octo.my_pc.2"} {
		if !serviceRe.MatchString(name) {
			t.Errorf("%q is a runner service", name)
		}
	}
	// EventLog is on every Windows; a job could write its name in the file.
	for _, name := range []string{"EventLog", `actions.runner.a" & calc & "`, "actions.runner.a'b", "actions.runner."} {
		dir := t.TempDir()
		if err := os.WriteFile(filepath.Join(dir, ".service"), []byte(name), 0o644); err != nil {
			t.Fatal(err)
		}
		if got := windowsService(dir); got != "" {
			t.Errorf("%q was taken for a runner's service", got)
		}
	}
}
