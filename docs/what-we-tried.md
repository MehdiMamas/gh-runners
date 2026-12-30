# What we tried

The idea behind gh-runners, what worked, what we changed our minds about, and what is still open. Read this before proposing something big. Back to the [README](../README.md).

## The idea

One person, many repos, a few computers. GitHub Actions should run on those computers without anyone having to think about it.

What follows from that:

1. **Native first.** Jobs run directly on macOS, Windows and Linux. That is what makes Xcode, Windows builds and warm caches work.
2. **One program.** No Docker, database or server to set up.
3. **Made for a computer someone also uses.** It must not get in the way, lose a job or need admin rights.
4. **Your data stays with you.** Tokens, logs and secrets are kept on your machines.

## What worked

| Choice | Why it stayed |
| --- | --- |
| One background service that starts and watches every runner | One place to restart, pause, limit and update them |
| Runners on demand, for exactly one job (GitHub's just-in-time runners) | No idle processes for repos that rarely run |
| Asking GitHub "has this changed?" on every read (ETags) | Unchanged answers don't count against the rate limit ([#20](https://github.com/MehdiMamas/gh-runners/pull/20)) |
| Stopping the whole process tree of a runner | Stopping only the script left the real runner working in the background ([#11](https://github.com/MehdiMamas/gh-runners/pull/11)) |
| A Windows job object around each local CI job | Nothing a job started can outlive it ([#123](https://github.com/MehdiMamas/gh-runners/pull/123)) |
| Linking PCs with certificates and a fixed list of allowed calls | A linked PC can manage runners, but can't sign in, change settings or browse files ([#9](https://github.com/MehdiMamas/gh-runners/pull/9), [#89](https://github.com/MehdiMamas/gh-runners/pull/89)) |
| One shared lock for jobs that need the same ports | Emulator and browser tests stopped breaking each other ([#66](https://github.com/MehdiMamas/gh-runners/pull/66), [#133](https://github.com/MehdiMamas/gh-runners/pull/133)) |

## What we changed

| First version | What went wrong | Now |
| --- | --- | --- |
| Every runner stayed off after a restart ([#13](https://github.com/MehdiMamas/gh-runners/pull/13)) | After a reboot nothing ran until someone clicked | Runners that were on come back, ones you stopped stay off ([#145](https://github.com/MehdiMamas/gh-runners/pull/145)) |
| Updates waited for a moment with no jobs | On a busy machine that moment didn't come for hours | After 30 minutes it takes no new jobs, lets the running ones finish, then updates ([#181](https://github.com/MehdiMamas/gh-runners/pull/181)) |
| Windows started the service at sign-in only | After a reboot to the lock screen, nothing ran | A scheduled task that runs before sign-in ([#179](https://github.com/MehdiMamas/gh-runners/pull/179)). It has a side effect, see [#218](https://github.com/MehdiMamas/gh-runners/issues/218) |
| Linked PCs listened on the whole network | More open than it needed to be | This computer and Tailscale only, unless you turn the local network on ([#176](https://github.com/MehdiMamas/gh-runners/pull/176)) |
| PCs could only link directly | Home networks often block it | Direct first, then an encrypted relay ([#95](https://github.com/MehdiMamas/gh-runners/pull/95)) |
| One relay for everyone, on by default | It received every user's GitHub token and one person paid for it | Off by default. Run [your own](../relay/README.md) and set it once for all your PCs |
| Each PC published its address every 5 minutes | Every update was a commit in a private repo | Only on a change, or once a day ([#215](https://github.com/MehdiMamas/gh-runners/pull/215)) |
| Local CI trusted a step that ended without an error | Killed and hung test runs were reported as passed | Time limits and a check of the output, so an unclear result never passes ([#139](https://github.com/MehdiMamas/gh-runners/pull/139)) |
| As many jobs at once as there were runners | One PC got so slow that jobs ran out of time | An optional limit per machine ([#163](https://github.com/MehdiMamas/gh-runners/pull/163)), and a memory limit on Linux ([#150](https://github.com/MehdiMamas/gh-runners/pull/150)) |

## Things that surprised us

- **macOS** blames gh-runners when a job looks through protected folders, and asks for iCloud and Photos access. Don't grant it. `doctor` warns when the runners folder is inside a protected one ([#195](https://github.com/MehdiMamas/gh-runners/pull/195)).
- **macOS** showed a crash message after every self-update ([#198](https://github.com/MehdiMamas/gh-runners/pull/198)).
- **WSL** can hand the service a dead connection to Windows, so Windows commands hang ([#183](https://github.com/MehdiMamas/gh-runners/pull/183)).
- **Windows** programs only see newly installed tools after a restart, so every runner start reads the settings fresh.
- **GitHub** gives a job to any idle runner that fits, in no particular order. Preferring one machine means holding the others back ([#189](https://github.com/MehdiMamas/gh-runners/pull/189)).

## What we haven't tried

- A container or virtual machine for each job. It would be safer, but it gives up some of what native runners are good at. It could be an option, not a replacement.
- A GitHub App or webhooks instead of asking GitHub regularly. Jobs would start faster, but webhooks need an address GitHub can reach.
- A native desktop or menu bar app instead of a page in the browser.
- Homebrew, winget and Scoop packages, and signed or notarized downloads.
- GitLab, Gitea or Forgejo runners.

## Where things stand

The design and the way it is built are open for discussion in [#226](https://github.com/MehdiMamas/gh-runners/issues/226). Small, clear tasks are marked [good first issue](https://github.com/MehdiMamas/gh-runners/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22). How each part works in detail is in [AGENTS.md](../AGENTS.md).

When something here changes, or an idea turns out not to work, add a line. That saves the next person from trying it again.
