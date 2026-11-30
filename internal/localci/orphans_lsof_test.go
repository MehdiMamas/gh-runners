//go:build !windows

package localci

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func TestLsofTimeout(t *testing.T) {
	if runtime.GOOS == "linux" {
		t.Skip("linux reads /proc, not lsof")
	}
	stub := filepath.Join(t.TempDir(), "lsof")
	if err := os.WriteFile(stub, []byte("#!/bin/sh\nexec sleep 60\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	oldPath, oldTimeout := lsofPath, lsofTimeout
	lsofPath, lsofTimeout = stub, 200*time.Millisecond
	t.Cleanup(func() { lsofPath, lsofTimeout = oldPath, oldTimeout })

	start := time.Now()
	if got := listCwds(); len(got) != 0 {
		t.Errorf("listCwds = %v, want none", got)
	}
	if got := procCwdOf(os.Getpid()); got != "" {
		t.Errorf("procCwdOf = %q, want empty", got)
	}
	if d := time.Since(start); d > 5*time.Second {
		t.Errorf("took %v, lsof was not stopped at the timeout", d)
	}
}
