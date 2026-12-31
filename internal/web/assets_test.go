package web

import (
	"regexp"
	"strings"
	"testing"
)

// Background refreshes must go through redraw(), which skips a tab while
// someone is typing in it. A bare `if (S.tab === 'x') renderX()` wipes what
// was typed every few seconds (the update interval field once did that).
func TestAppJSRedrawsThroughGuard(t *testing.T) {
	bare := regexp.MustCompile(`S\.tab\s*===?\s*'([a-z]+)'\)\s*render[A-Z]\w*\(`)
	files, err := assets.ReadDir("assets")
	if err != nil {
		t.Fatal(err)
	}
	page, err := assets.ReadFile("assets/index.html")
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range files {
		name := f.Name()
		if !strings.HasSuffix(name, ".js") {
			continue
		}
		if !strings.Contains(string(page), `src="/assets/`+name+`"`) {
			t.Errorf("index.html does not load %s", name)
		}
		b, err := assets.ReadFile("assets/" + name)
		if err != nil {
			t.Fatal(err)
		}
		for i, line := range strings.Split(string(b), "\n") {
			for _, m := range bare.FindAllStringSubmatch(line, -1) {
				// The activity tab has no inputs, only a feed.
				if m[1] != "activity" {
					t.Errorf("%s:%d redraws the %s tab without redraw(): %s", name, i+1, m[1], strings.TrimSpace(line))
				}
			}
		}
	}
}
