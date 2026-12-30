# gh-runners

**Every repo you own, on every computer you own.** Run GitHub Actions on your own Mac, Windows and Linux machines, set up in one click.

[![codecov](https://codecov.io/gh/MehdiMamas/gh-runners/graph/badge.svg)](https://codecov.io/gh/MehdiMamas/gh-runners)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/17248/badge)](https://www.bestpractices.dev/projects/17248)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/MehdiMamas/gh-runners/badge)](https://scorecard.dev/viewer/?uri=github.com/MehdiMamas/gh-runners)

![The gh-runners dashboard: repositories, adding a runner, this machine and your other machines](docs/images/demo.gif)

## Get started

**1. Install**

macOS and Linux:

```sh
curl -fsSL https://raw.githubusercontent.com/MehdiMamas/gh-runners/main/install.sh | sh
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/MehdiMamas/gh-runners/main/install.ps1 | iex
```

**2. In a new terminal, open the dashboard and sign in to GitHub**

```sh
gh-runners
```

**3. Click Add runner next to a repo,** then use it in a workflow:

```yaml
jobs:
  build:
    runs-on: [self-hosted, gh-runners]   # any computer set up by gh-runners
    # runs-on: [self-hosted, macOS]      # any of your Macs
    # runs-on: [self-hosted, build-mac]  # one computer, by its name
```

It is one program with nothing else to install: no Docker, no Kubernetes, no server.

<details>
<summary>Other ways to install</summary>

- **GitHub CLI extension:** `gh extension install MehdiMamas/gh-runners`, then `gh runners`
- **By hand:** download the file for your machine from [Releases](https://github.com/MehdiMamas/gh-runners/releases/latest). It is not notarized by Apple, so on a Mac clear the quarantine flag once with `xattr -d com.apple.quarantine ./gh-runners-darwin-universal`, then `chmod +x` it.
- **From source:** `go install github.com/MehdiMamas/gh-runners@latest`

The install scripts check the SHA-256 checksum. They install to `~/.local/bin`, or `%LOCALAPPDATA%\Programs\gh-runners` on Windows, and add that folder to your PATH. No admin rights needed.
</details>

## Why

GitHub has no runners for a whole personal account. For every single repo you copy a token, download the runner, run a script and keep it alive. gh-runners does that for you, and keeps the runners going afterwards.

- **All your repos.** Add one, add every private repo automatically, or start a runner only when a job is waiting.
- **All your computers.** See and control the runners on your other PCs from one dashboard.
- **Keeps itself running.** Runners come back after a crash or a reboot. Updates wait for running jobs to finish.
- **Stays out of your way.** Limit how many jobs run at once, or take no new jobs while you use the computer.
- **Works without admin rights.** [Local CI](docs/local-ci.md) runs a pull request's jobs on your machine and reports back, for repos where you can't add runners.

| Way to work | Setup per repo | When idle | Good for |
| --- | --- | --- | --- |
| `gh-runners add owner/repo` | one click or command | one waiting process (~50 MB) | a few repos, fastest start |
| `gh-runners sync --auto on` | none, new private repos join within an hour | the same, for each repo | many repos that run often |
| `gh-runners on-demand on` | none | nothing until a job is queued | many repos that run rarely |

## Is it safe?

A runner runs the code in your workflows on your computer, as your user, with your files in reach.

- **Use it for private repos you trust.** On a public repo, anyone can open a pull request whose code would run on your machine. gh-runners refuses public repos unless you insist.
- **There is no sandbox around a job.** For more distance, use a separate user account or a virtual machine.
- **Your GitHub token is only ever sent to GitHub.** The dashboard only answers on your own computer.
- **Linked PCs talk over an encrypted connection.** If they can't reach each other directly, they meet through a small relay that can't read what they send. [You can turn it off](docs/machines.md#pcs-on-the-same-github-account).

Found a security problem? See [SECURITY.md](SECURITY.md).

## When to use something else

- You want a clean container or virtual machine for every job: look at [Zoomies](https://github.com/eyupio/zoomies) or [ephemerd](https://github.com/ephemerd/ephemerd).
- You already run Kubernetes: use GitHub's [Actions Runner Controller](https://github.com/actions/actions-runner-controller).
- Your repo is public: GitHub's own runners are the safer choice.

## Cost

gh-runners is free, and self-hosted runners don't use your GitHub Actions minutes. GitHub announced a $0.002 per minute fee for self-hosted runners on private repos from March 2026, then postponed it. Check [GitHub's pricing](https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions) for today's state.

## Learn more

| Page | What is in it |
| --- | --- |
| [Reference](docs/reference.md) | Dashboard, sign-in, every command, settings, how it works, updates |
| [Several machines](docs/machines.md) | Linking PCs, pausing one, sending heavy jobs to the strongest |
| [Local CI](docs/local-ci.md) | Running a pull request's jobs without admin rights, secrets, Windows laptops |
| [What we tried](docs/what-we-tried.md) | The idea, what worked, what didn't, what is still open |

Something wrong? Run `gh-runners doctor`, or press **Feedback** in the dashboard.

## Help build it

New here? Read [What we tried](docs/what-we-tried.md), then pick a [good first issue](https://github.com/MehdiMamas/gh-runners/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) or one marked [help wanted](https://github.com/MehdiMamas/gh-runners/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22help%20wanted%22). [CONTRIBUTING.md](CONTRIBUTING.md) explains how to build and test. Coding agents start with [AGENTS.md](AGENTS.md).

## Uninstall

macOS and Linux:

```sh
gh-runners remove --all
gh-runners service uninstall
gh-runners shortcut uninstall
rm -rf ~/.gh-runners ~/.local/bin/gh-runners
```

Windows (PowerShell):

```powershell
gh-runners remove --all
gh-runners service uninstall
gh-runners shortcut uninstall
Remove-Item -Recurse -Force ~/.gh-runners, $env:LOCALAPPDATA\Programs\gh-runners
```

If you moved your runners folder, delete that too.

## License

MIT, by El Mehdi Mamas.
