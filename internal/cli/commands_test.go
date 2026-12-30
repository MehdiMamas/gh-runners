package cli

import (
	"strings"
	"testing"
)

func TestEditLabels(t *testing.T) {
	for _, c := range []struct {
		labels, add, del []string
		want             string
	}{
		{[]string{"heavy"}, []string{"light"}, nil, "heavy,light"},
		{[]string{"heavy", "gpu"}, nil, []string{"HEAVY"}, "gpu"},
		{[]string{"heavy"}, []string{"Heavy", "light"}, []string{"light"}, "heavy"},
		{nil, nil, nil, ""},
	} {
		if got := strings.Join(editLabels(c.labels, c.add, c.del), ","); got != c.want {
			t.Errorf("editLabels(%v, +%v, -%v) = %q, want %q", c.labels, c.add, c.del, got, c.want)
		}
	}
}

// The README's uninstall steps start with remove --all, also for someone who
// installed gh-runners and never signed in.
func TestRemoveAllWithoutRunnersNeedsNoSignIn(t *testing.T) {
	t.Setenv("GH_RUNNERS_HOME", t.TempDir())
	t.Setenv("GH_RUNNERS_NO_GH_CLI", "1")
	for _, k := range []string{"GH_RUNNERS_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"} {
		t.Setenv(k, "")
	}
	cmd := newRemoveCmd()
	cmd.SetArgs([]string{"--all"})
	if err := cmd.Execute(); err != nil {
		t.Fatal(err)
	}
}
