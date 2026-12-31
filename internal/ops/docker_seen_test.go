package ops

import (
	"testing"
	"time"
)

// The dashboard asks for labels on every refresh. It gets the last answer at
// once, and one check runs behind it however often it asks.
func TestDockerSeenDoesNotWait(t *testing.T) {
	old := DockerAvailable
	started, release, done := make(chan struct{}, 9), make(chan struct{}), make(chan struct{}, 9)
	DockerAvailable = func() bool {
		dockerCheck.Lock()
		defer dockerCheck.Unlock()
		started <- struct{}{}
		<-release
		dockerCache.Lock()
		dockerCache.ok, dockerCache.at = true, time.Now()
		dockerCache.Unlock()
		done <- struct{}{}
		return true
	}
	t.Cleanup(func() {
		DockerAvailable = old
		dockerCache.ok, dockerCache.at = false, time.Time{}
	})
	dockerCache.ok, dockerCache.at = false, time.Time{}

	if dockerSeen() {
		t.Fatal("said yes before any check")
	}
	<-started
	if dockerSeen() || dockerSeen() {
		t.Fatal("said yes while the first check runs")
	}
	close(release)
	<-done
	if !dockerSeen() {
		t.Fatal("did not use the finished check")
	}
	if len(started) != 0 {
		t.Fatalf("%d extra checks", len(started))
	}
}
