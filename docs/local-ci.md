# Local CI (no admin access)

Back to the [README](../README.md).

For a repo where you cannot add runners or branch protection, `gh-runners ci` runs the repo's `.github/workflows/ci.yml` on your own machine and reports back on the pull request.

```
gh-runners ci run owner/repo 12 --dry-run   # run the jobs here, print a table, post nothing
gh-runners ci queue owner/repo 12           # same, but queued in the running daemon (one run at a time)
gh-runners ci config owner/repo --post on   # turn posting on (off by default)
gh-runners ci config owner/repo --merge on  # squash-merge when all jobs passed and the PR is approved (off by default)
gh-runners ci watch owner/repo              # poll every minute and run each new head
gh-runners ci run acme/web-app 42 --machine build-pc --jobs mobile --approve --json
```

- `ci run --machine <name or id>` sends every selected job to that machine. It must be this PC or a linked account PC; otherwise the command fails with a plain error before anything runs. A job that machine cannot run is marked unsupported with the reason.
- `ci run --json` prints one JSON object on stdout (the table goes to stderr): `{"repo","pr","sha","jobs":[{"name","machine","status","reason","duration_ms","log"}]}`, where `log` is the local log file path. Exit code 0 only if every job passed.
- `ci run --workflow <path>` reads the jobs from another file at the PR head (default `.github/workflows/ci.yml`). The path must be relative, under `.github/workflows/`, and end in `.yml` or `.yaml`. The `on:` triggers are ignored, so a file that only has `on: workflow_dispatch` works, and GitHub never starts it itself. `--approve` covers the chosen file like it covers ci.yml.

- `ci run` runs outside the daemon's queue and warns when the daemon is up; `ci queue` hands the run to the daemon so it cannot clash with queued auto-runs (it needs the daemon running, and prints the task id).
- Only the jobs the changed files select run, by the workflow's own path filters. Jobs that need secrets (see below), another OS, or an action it does not know are skipped or marked unsupported, never guessed.
- Pull requests from forks, and from authors not on the allowlist (default: you), never run on their own; read the changes and pass `--approve`.
- Jobs run with a scrubbed environment (no tokens), and jobs that start the Firebase emulators take turns.
- With posting on, each job is a `local-ci/<job>` status, the aggregate job is the plain `ci-passed` status, and one PR comment holds the table. Logs are under `~/.gh-runners/ci/`.
- **Secrets.** `gh-runners ci secret set owner/repo NAME` reads the value from stdin (never from the command line), `--file <path>` keeps a file and gives jobs its path, `ci secret list` shows names only and `ci secret rm` removes one. They are stored in `~/.gh-runners/secrets/<owner>/<repo>.json` (mode 0600) on this machine only. A job that reads `${{ secrets.NAME }}` gets them only after a login on the repo's allowlist (named, not `collaborators`; default: you) approves the exact head commit of the PR in a review, or when you run `ci run --approve`; before that the job is skipped and says who must approve which commit. A job with secrets runs only on this machine, never on a linked PC, and their values are hidden as `***` in its log, statuses and comment. `secrets.GITHUB_TOKEN` is never provided. When the approval comes after the first run, the watcher runs just the secret jobs once more. **Security:** an approved PR runs its own code with these secrets and your keychain, like a self-hosted runner, so approve only commits you have read.
- The dashboard shows what a run is doing: open a repository's Local CI dialog for the runs going on now (each job with its machine, state and time, and a Log button that opens the tail of its log) and, on every past run, whether a comment was posted. A run that posts nothing on purpose (a job that cannot run on any machine, an infrastructure error, a dry run, posting off, or GitHub refusing the comment) says so with the reason and the next step, and `Details and event feed` lists what happened, step by step. The feed is the `events.jsonl` file in the run's folder.

## Share the emulator lock

Local CI jobs that start the Firebase emulators take turns through a machine-wide lock. A script of your own that starts the emulators or another fixed-port server can wait for the same lock, so it never clashes with a CI job on this machine:

```
gh-runners ci lock [--name emulator] [--timeout 30m] -- <command> [args...]
gh-runners ci lock -- npx firebase emulators:exec "npm test"
gh-runners ci lock --timeout 10min -- ./run-e2e.sh
```

- `--name` picks the lock (default `emulator`, the one local CI uses). `--timeout` is how long to wait for it (default `30m`; forms like `10min` work).
- Waiters get the lock in the order they arrived. While it waits, the command prints `waiting for the emulator lock (held by a local CI job)`.
- The command's own exit code is passed through. If the lock is still held when the timeout ends, nothing runs and `ci lock` exits with 75.

## Windows laptops

A Windows laptop can take CI jobs from the main host. Joining the fleet is the opt-in: the main host then sends it the jobs its OS and tools fit, and it runs them with the same scrubbed environment. Do these steps on the laptop, in PowerShell:

1. Install Git for Windows (it brings Git Bash, which runs the `run:` steps). Get it from https://git-scm.com/download/win, then open a new PowerShell and run `bash --version`. You should see `GNU bash, version ...`.
2. Install Node, the version the repo's `.nvmrc` names (for example from https://nodejs.org). Run `node --version`. You should see that version.
3. Install a Temurin JDK 21 (https://adoptium.net, choose "Add to PATH" in the installer). Run `java -version`. You should see `openjdk version "21...`.
4. Install Flutter (https://docs.flutter.dev/get-started/install/windows) and add its `bin` folder to PATH. Run `flutter --version`. You should see a Flutter version line.
5. Install the browser the end-to-end tests use: `npx playwright install chromium`. Run `npx playwright --version`. You should see `Version 1...`.
6. Join the fleet: in the main host's dashboard open Machines, then Add a machine, and paste the Windows command it shows into PowerShell (see [Several machines](machines.md)). The laptop appears there as online.
7. Check the laptop: `gh-runners ci doctor owner/repo`. You should see a table with every tool marked `yes`, and at the end "This machine can run every job." A missing tool is listed per job; install it and run the command again.
8. Optional: let this laptop run jobs that start the Firebase emulators with `gh-runners ci emulator on` (off by default on Windows, on by default on a Mac). Without it, those jobs go to a machine that allows them, and if none does they are marked unsupported with the reason.

If a laptop goes offline while it runs a job, that job fails with "machine went offline" instead of hanging. `gh-runners ci run` shows which machine ran each job in its `machine` column.
