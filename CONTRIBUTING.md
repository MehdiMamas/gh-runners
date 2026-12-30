# Contributing

Thanks for helping. Bug reports, small fixes and ideas are all welcome.

## Where to start

1. Read [What we tried](docs/what-we-tried.md): the idea, what worked and what didn't.
2. Pick an issue marked [good first issue](https://github.com/MehdiMamas/gh-runners/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) or [help wanted](https://github.com/MehdiMamas/gh-runners/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22help%20wanted%22), and say in a comment that you are on it.
3. Look up the part you are changing in [AGENTS.md](AGENTS.md). It explains why the odd-looking bits are there.

Using a coding agent is fine. Point it at `AGENTS.md`, and check its work like your own.

## Build and test

Go is the only requirement; the version is in `go.mod`.

```sh
go build              # builds ./gh-runners
go vet ./...
go test -race ./...
gofmt -l .            # must print nothing
```

CI runs the same checks on Linux, macOS and Windows.

Run `lefthook install` once per clone (install lefthook with `brew install lefthook`, `scoop install lefthook` or `go install github.com/evilmartians/lefthook/v2@latest`). The pre-push hook then runs `gofmt -l .` and `go vet ./...`; the full test run stays in CI.

## Dashboard changes

The dashboard lives in `internal/web/assets`. Go tests and `node --check` do not
show whether it works, so every new or changed input is tried in a real browser:

1. Type a value, wait at least 8 seconds (past two background refreshes) and
   confirm it is still there.
2. Save it and check the saved value shows.

`scripts/ui-test` drives the dashboard in headless Chrome (`cd scripts/ui-test && pnpm install`,
then for example `pnpm tour` with the unlock link, a screenshot folder and a test repo).
Run it against a throwaway home, never your real runners: set `GH_RUNNERS_HOME` to a
temporary folder and `GH_RUNNERS_ACCOUNT_MACHINES=off`, start `gh-runners ui --no-browser`,
and afterwards run `service uninstall` and `shortcut uninstall` with the same settings.

Rules for the page code:

- Redraw a tab only through `redraw(tab)`; never call `renderX()` from a timer or fetch callback.
- Inputs accept what people type ("10min", "1 hour"), and limits show as an inline error next to the field.
- A visual fix comes with before and after screenshots.

## Pull requests

- Open an issue first for anything bigger than a small fix, so we can agree on the approach.
- Keep a pull request to one change, with tests where the code can be tested.
- New functionality must come with automated tests in the test suite.
- Make sure the four commands above are clean before you push.
- Say in the description what changed and why, and link the issue (`Closes #123`).

## End-to-end test and releases (maintainer)

- The manual `e2e` workflow registers real runners on hosted macOS and Linux machines for a
  private test repo and waits for each to run a job. See the comments in `.github/workflows/e2e.yml`.
- Releases come from the manual `release` workflow: `gh workflow run release.yml -f version=v0.2.0`.

## Reporting a bug

Use the issue form. Include your OS, the gh-runners version (`gh-runners --version`)
and the output of `gh-runners doctor`. Leave out tokens and private repository names.
