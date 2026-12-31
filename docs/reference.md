# Reference

Everything the dashboard, the commands and the background service do. Back to the [README](../README.md).

## Dashboard

```sh
gh-runners          # or: gh-runners ui
```

starts the background service if it isn't running and opens
`http://127.0.0.1:47321` in your browser. The installers also add a
**gh-runners** entry to the Start Menu (Windows), `~/Applications` (macOS) or
your app menu (Linux) that does the same; `gh-runners shortcut install|uninstall`
manages it.

| Page | What you do there |
| --- | --- |
| Repositories | Every repo you can reach, filter by owner and name, **Add runner** on one or tick several and add them all. Each repo shows the runners GitHub already has for it (from any machine) and their labels, and under it one row per runner on this machine with its labels, **Stop**/**Start**, **Restart**, **Logs**, **Edit labels** and **Remove**. With more than one computer the list becomes a table with a column for each (up to three at once; pick which in the column titles, or above the list on a phone). Public repos ask first. |
| Machines | This computer and your other ones (see [Machines](machines.md)): online or not, version, OS and runners, with the same actions as here. **Manage runners** opens the runners of this computer: each runner: state on this computer and on GitHub, labels (**Edit labels**), a `runs-on:` line to copy, **Stop**, **Start**, **Restart**, **Logs**, **Remove**. Installed a tool (Swift, an SDK) after a runner started? **Restart** it: on Windows every runner start reads PATH and the other variables afresh from the registry, so jobs see the new tool. Windows runners also get what a GitHub-hosted Windows image has: Git's `bash`, `gh` and `node` (when installed) on PATH, and PowerShell step scripts allowed to run. |
| Local CI | Test a pull request on your own computers (see [Local CI](local-ci.md)): what runs now, the repositories it watches, the last runs. |
| Activity | One list, latest first: what the dashboard did, with the output of each step, and the Local CI runs. The service log is here too. |
| Automation | A runner for every repo that matches your rules (with preview), or on-demand runners. |
| Settings | GitHub account (sign in, switch, sign out), the **runners folder** (pick any folder or disk; existing runners are moved there), runner name and labels, start at login, **Main host**. |
| Diagnostics | The same checks as `gh-runners doctor`. |

On a phone or a narrow window the pages move to a bar at the bottom, with
Automation, Settings and Diagnostics under **More**. The button at the top right
switches between the system, light and dark theme.

**Labels.** Before adding a runner the dashboard asks which labels it gets. It
reads the repo's workflows, lists the label sets their `runs-on:` lines ask for
(for example `[self-hosted, heavy]` or `[self-hosted, light]`), shows which of
those jobs this machine would take, and preselects the most used set. Labels of
any runner, here or on another machine, can be changed later with **Edit
labels**; the change goes straight to GitHub, no re-registration.

**Before it is added** the page says what changes on the computer, and asks two
things: whether gh-runners starts when you sign in (only if it doesn't yet), and
for a public repo whether you accept that strangers' pull requests can run code
there. A checklist then follows the runner until GitHub sees it online and gives
you the `runs-on:` line to use.

**Several at once.** Click **Add runner** on as many repos as you like, or tick
them and add them together. Each repo is queued; its row says *Queued* or
*Adding…* and can't be added twice, and work on different repos runs side by
side.

**Several runners for one repo.** A runner takes one job at a time, so a quick
job (say `runs-on: [self-hosted, light]`) waits behind a long test run on the
same runner. Give the repo a second runner: **Add runner** on a repo that
already has one adds another, with its own labels (for example `heavy` on the
first, `light` on the second) and a name on GitHub (empty picks the next free
one: `<machine>-2`, `<machine>-3`, …). Clicking it again while one is still
being added queues the next. Each runner has its own folder, process and log,
and its own row under the repo; stopping or removing one never touches the
others. A runner added before this existed stays as it is: it remains the
repo's first runner, with the same folder and registration.

**Runners set up by hand.** The dashboard looks for runners made with GitHub's
own `config.sh` / `config.cmd` (in your home folder, the top of the system drive
on Windows, `/opt`, `/srv` and `/Users/Shared`). They show in a banner and on their repo's row
as *Set up by hand here*. **Move into gh-runners** stops the old runner, moves
its folder into the runners folder, keeps its registration and labels, and from
then on gh-runners runs it. A runner installed as a Windows service needs one
UAC prompt to remove that service. A system launchd daemon (macOS), or a
systemd unit (Linux) when `sudo` asks for a password, comes with the `sudo`
commands to run.

The dashboard only listens on `127.0.0.1`. The link `gh-runners ui` prints
carries a secret that unlocks it in your browser once (it is kept in a cookie);
other web pages and other users on the machine can't use it. On a remote
machine, forward the port: `ssh -L 47321:127.0.0.1:47321 that-machine`, then
open the link the command printed there. Change the port with
`"dashboard_port"` in `~/.gh-runners/config.json`.

## Sign in

gh-runners needs a GitHub token with admin rights on the repos it manages. It
uses the first of:

1. `GH_RUNNERS_TOKEN`, `GH_TOKEN` or `GITHUB_TOKEN`
2. a token you signed in with in the dashboard or with `gh-runners login`
3. the GitHub CLI (`gh auth login` once; nothing else to do)
4. on a PC that joined a main host: the main host's sign-in (in the dashboard
   and the background service; the CLI commands need one of the above)

In the dashboard, **Settings > GitHub account** offers **Sign in with GitHub**:
you type a short code on github.com and never handle a token. You can also
paste a token (the button opens GitHub's token page with the right scopes
ticked). A build you made yourself only takes a token, unless you set an OAuth
app for it.

For a classic token, the `repo` scope is enough for repo runners; organization
runners also need `admin:org`. A fine-grained token needs *Administration: read
and write* on the repos (and *Actions: read* for on-demand mode).

No token on a machine? Register one repo with a token from the repo's
**Settings > Actions > Runners > New self-hosted runner** page:

```sh
gh-runners add owner/repo --registration-token AAAA...
```

## Commands

| Command | What it does |
| --- | --- |
| `add [owner/repo]` | Download, register and start a runner for a repo (`--org` for an org, `--labels`, `--name`, `--group`, `--force`). `--another` adds one more runner to a repo that already has one (`--name` picks its name on GitHub). |
| `remove [owner/repo]` | Stop, unregister and delete it (`--all`, `--force` if GitHub can't be reached, `--runner <name>` when the repo has several here). |
| `stop` / `start [owner/repo]` | Pause a runner without unregistering it (every runner of the repo, or one with `--runner`). |
| `start --last` / `start --all` | **Run what was on before it closed** / **Run all**. After `service stop` or `service uninstall` the daemon starts with every runner stopped; these two bring runners back. The same two buttons are on the dashboard (also per machine) and in the menu. An automatic update restart keeps the runners on, a reboot, logout or crash does too (the runners that were on come back by themselves, a runner you stopped stays stopped), and a paused machine stays paused. A stop made outside gh-runners (`launchctl`, `systemctl`, Windows Services, `kill`) counts like a reboot, and so does the next manual start after `service uninstall --keep-running`. |
| `labels [owner/repo]` | Show or change a runner's labels on GitHub, no re-registration (`--set`, `--add`, `--remove`, `--runner`). |
| `list` | Local state (running, restarting, stopped) and GitHub state (online, busy, offline). `--json`. |
| `sync` | Add a runner for every private repo you admin; `--dry-run`, `--auto on` to repeat hourly. |
| `on-demand on\|off\|status` | Watch your repos and start a one-job runner when a matching job is queued (`--max`, `--owners`). |
| `ui` | Open the dashboard (starts the service if needed; `--no-browser` only prints the link). |
| `menu` | Interactive menu in the terminal. |
| `service install\|uninstall\|start\|stop\|restart\|status` | Run the daemon at login (`uninstall --keep-running` stops only the start at login). |
| `shortcut install\|uninstall` | App-menu entry that opens the dashboard. |
| `logs [owner/repo]` | Runner output (`--runner` to pick one); `--daemon` for the supervisor, `-f` to follow. |
| `update` | Install the latest release now (`--check` only looks). The service also does this by itself. |
| `join <code>` / `leave` | Let a main host manage this PC (the code is from **Add a machine** on its dashboard), or stop that. |
| `pause` / `resume` | Stop everything gh-runners runs on this machine, or turn it back on (`--force` skips the question about a running job). |
| `doctor` | Check this machine. |
| `login` | Save a personal access token (for machines without `gh`). |
| `config` | Print the config file. |

## How it works

- **State** lives in `~/.gh-runners` (override with `--home` or `GH_RUNNERS_HOME`):
  `config.json`, `runners/<owner>__<repo>/` (one actions/runner install each;
  more runners of the same repo go in `runners/<owner>__<repo>__<name>/`;
  the dashboard can move this folder anywhere), a shared download cache, logs
  and the dashboard secret.
  A daemon started by hand for a test should set `GH_RUNNERS_ACCOUNT_MACHINES=off` so
  it stays out of your account's machines.
- **Downloads** come from GitHub's official
  [actions/runner](https://github.com/actions/runner) releases and are checked
  against GitHub's SHA-256 checksums. Each runner updates itself, as usual.
- **The daemon** (`gh-runners daemon`) starts each runner's `run.sh`/`run.cmd`,
  restarts it with backoff if it exits, rotates logs and listens only on
  127.0.0.1 with a per-start secret. The CLI talks to it to start and stop
  runners, and it serves the dashboard on the same port.
- **Service**: macOS LaunchAgent (`~/Library/LaunchAgents/io.github.mehdimamas.gh-runners.plist`),
  Linux systemd user unit (`~/.config/systemd/user/gh-runners.service`, with
  lingering enabled so it runs without a login; a `@reboot` crontab entry where
  systemd isn't available), Windows `HKCU\...\Run` entry plus a scheduled task that
  brings the daemon back after a crash, or after a reboot before anybody has
  signed in. None of them need root/admin.
  A copy with its own state directory (`--home` or `GH_RUNNERS_HOME`) gets its
  own entry and app shortcut, named with a short hash of the directory
  (`gh-runners-1a2b3c4d`), so it never replaces or removes the main one's.
- **Sync** lists the repos you can admin (`owner`, `collaborator`, `organization_member`),
  keeps the ones that match the filter (default: private, not archived, not a
  fork, owned by you) and adds a runner for each. With `prune`, it removes
  runners it created for repos that no longer match; runners you added by hand
  are never pruned.
- **On-demand** polls recently pushed repos with conditional requests (ETags, so
  unchanged answers don't count against the API rate limit), counts queued jobs
  whose `runs-on` labels this machine has, and starts a
  [just-in-time runner](https://docs.github.com/en/actions/hosting-your-own-runners/managing-self-hosted-runners/autoscaling-with-self-hosted-runners#using-just-in-time-runners)
  for each. A JIT runner takes exactly one job and unregisters itself. Repos
  that have a persistent runner on this machine are skipped. Expect a job to
  start within one poll interval (60 s by default) plus about 10 s.

Tune sync and on-demand in `config.json` (`gh-runners config` prints it):

```json
{
  "labels": ["gh-runners"],
  "sync": { "auto": true, "interval": "1h", "owners": ["MehdiMamas", "my-org"], "exclude": ["*-archive"], "prune": false },
  "on_demand": { "enabled": true, "poll": "30s", "max_concurrent": 2, "include": ["api-*"], "active_within": "336h" }
}
```

`include` / `exclude` take globs on `owner/repo` or just `repo`.

**Limit jobs at once.** `"max_jobs": 2` (or "Max jobs at once on this machine"
in the dashboard, under on-demand) caps the jobs running here at the same time.
While the cap is reached, idle runners are stopped (shown as "Waiting: host job
limit") and on-demand runners are not started; a job that is queued meanwhile
waits on GitHub until a listener comes back, which happens after the running
jobs have dropped below the cap for about 10 seconds. A running job is never
stopped. `0` or unset means no limit.

**Keep the machine free while you use it.** `"busy_check": ["program", "arg"]` in
`config.json` (no dashboard input) names a command the daemon runs every 45
seconds. Exit `0` means free, exit `75` means in use; anything else counts as
free. While in use, idle runners are stopped, no on-demand runner starts and
local CI sends no new job to this machine (unless you pick it with
`--machine`); a job that is running finishes. Runners come back about 10 seconds
after the command reports free again. The command decides how long "in use"
lasts, for example after the last key press.

## Disk use

The daemon keeps `~/.gh-runners` small without any setting. Local CI deletes each job's source checkout and the run's download when the job ends (the log stays) and removes run folders older than 14 days. Once at start and then every hour the daemon also deletes runner versions the `bin` and `externals` links no longer point to and the update staging folder, and, for a runner that is not running a job, empties its `_work` folder (except the `_actions`, `_tool` and `_PipelineMapping` caches) when it holds more than 2 GB or has not been touched for 3 days. When something was freed the daemon log says so, for example `disk: freed 3.2 GB (...)`.

**Docker cleanup** (Settings, or `"docker_prune": true` in `config.json`) is off unless you switch it on. Once a day it deletes stopped containers, unused networks, untagged images and build cache older than a day (`docker system prune -f --filter until=24h`). It covers **all** of Docker on the computer, not only what your jobs made. Volumes are kept. Up to v0.7.61 this ran by itself wherever Docker did. It stays on where it already ran, so switch it off there if you don't want it.

## Updates

gh-runners updates itself. The background service checks for a new release
every few hours, downloads it, checks it against the release's SHA-256
checksums, replaces its own binary and restarts. It only does this while no
runner on the machine is running a job (it asks GitHub whether your runners
are busy), so jobs are never cut off; a pending update waits and retries.
Runners themselves auto-update too, as GitHub's runner program always does.

- The check interval is 6 hours by default; change it (5 minutes to 7 days)
  with `gh-runners config update-interval 10m` or in **Settings > Updates**.
  It applies without a restart.
- Turn it off, or update right away, under **Settings > Updates** in the
  dashboard, or run `gh-runners update` (`--check` only looks).
- Versions before v0.3.0 don't have the updater: run the install command
  once more to get it. After that, updates are automatic.
- The install command still works any time and always installs the latest
  release.

## Send feedback

Something broke, or you have an idea? Press **Feedback** at the top of the dashboard, or run `gh-runners feedback "what happened"`. You can attach the health check, the end of the background log and the logs of a Local CI run. Tokens, e-mail addresses and your home folder are removed first, and you read the exact text before anything is sent.

It is filed as an issue in this repository under your own GitHub sign-in. There is no relay and no anonymous path: if you are not signed in, nothing is sent. Your token goes only to api.github.com.
