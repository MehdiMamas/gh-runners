package runner

import (
	"context"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

// On Windows the runner's config script goes through cmd.exe, where a name
// like x&command would run the command.
func TestConfigureRefusesNamesThatRunCommands(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("config.sh gets its arguments without a shell")
	}
	for what, o := range map[string]ConfigureOptions{
		"name":  {Name: "x&echo.>ran.txt"},
		"label": {Name: "pc", Labels: []string{"gpu", "x&echo.>ran.txt"}},
		"group": {Name: "pc", Group: "a|echo.>ran.txt"},
		"env":   {Name: "%PATH%"},
	} {
		dir := t.TempDir()
		if err := os.WriteFile(filepath.Join(dir, "config.cmd"), []byte("@exit /b 0\r\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		err := Configure(context.Background(), dir, o, io.Discard)
		if _, serr := os.Stat(filepath.Join(dir, "ran.txt")); serr == nil {
			t.Errorf("%s: the command inside it ran", what)
		}
		if err == nil {
			t.Errorf("%s: accepted", what)
		}
	}
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "config.cmd"), []byte("@exit /b 0\r\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := Configure(context.Background(), dir, ConfigureOptions{Name: "my pc-1", Labels: []string{"gpu", "a.b_c"}, Group: "Team A"}, io.Discard); err != nil {
		t.Errorf("plain values refused: %v", err)
	}
}
