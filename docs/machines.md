# Several machines

How to manage runners on more than one computer. Back to the [README](../README.md).

## Machines

Runners on several PCs, one dashboard. Pick one PC as the **main host**
(**Settings > Main host > Make this the main host**); a **Machines** tab
appears there. **Add a machine** shows two commands with a one-time code in
them; paste the one for the other PC into a terminal there:

```powershell
# Windows (PowerShell)
$env:GH_RUNNERS_JOIN='ghr1-...'; irm https://raw.githubusercontent.com/MehdiMamas/gh-runners/main/install.ps1 | iex
```

```sh
# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/MehdiMamas/gh-runners/main/install.sh | sh -s -- --join ghr1-...
```

It installs gh-runners (or updates it), runs `gh-runners join <code>`, starts
the background service at login and connects to the main host. On a PC that
already has gh-runners, `gh-runners join <code>` alone does the same.

The Machines page lists the main host first, then every PC that joined it. Click one to open its page:
online or offline (and when it was last seen), which runners are running a
job, its gh-runners version, OS and runners. For each one you can **Add
runner** (repo, heavy/light and your own labels), **Edit labels**,
**Stop**/**Start**, **Restart**, **Logs**, **Remove**, **Update
gh-runners** and **Remove machine**. Restart, Remove and Update first ask
GitHub whether a runner on that PC is running a job; if one is, the dashboard
says so and only goes on when you confirm, because it would cancel the job.

A PC that joined doesn't need to sign in to GitHub: the main host makes its
GitHub calls for it. If you sign in on it anyway, it uses its own sign-in and
keeps working on its own when the main host is off. `gh-runners leave` (or
**Leave** in its Settings) ends it; its runners stay and keep running.
**Remove machine** on the main host does the same from the other side.

How the PCs talk, in plain words:

- Only the main host opens a port to the network, and only after you turn it
  on: TCP 47322 (`"fleet_port"` in `config.json`), separate from the
  dashboard, which stays on `127.0.0.1` everywhere. The other PCs connect out
  to it and reconnect by themselves, so they open no port.
- The connection is TLS with a certificate the main host makes for itself.
  The code carries that certificate's fingerprint, and the other PCs accept
  only that certificate: nobody in between can pose as the main host, and no
  certificate authority is involved.
- The code also carries the main host's addresses (LAN, and Tailscale if it
  runs there) and a secret that works once, for one hour. Joining swaps it for
  a long-lived key that only that PC has; the main host keeps only its hash
  and forgets it on **Remove machine**.
- The main host can only do what the dashboard does with runners: add, start,
  stop, restart, remove and relabel them, read their logs, update gh-runners.
  The other PC checks every request against that list itself. Signing in or
  out, the start-at-login entry, files and folders (so the runners folder
  can't be changed remotely), shutting down and running commands are not on
  it.
- The main host's GitHub token never leaves it. It makes the GitHub calls
  itself, and only the ones gh-runners needs (your repos, runner
  registration, runner lists and labels, workflow files for the label hints,
  queued jobs for on-demand runners).

### PCs on the same GitHub account

Sign in to gh-runners with the same GitHub account on two PCs, press **Link this
computer** on the **Machines** page of each (or run `gh-runners link on`), and
they find each other with no join code. Signing in alone links nothing. PCs
that were linked before this question existed stay linked. Each one shows the
others in its Machines page: online with its runners and version, or "Signed in, can't reach it" with
the reason. The controls you use on this PC (start, stop, add, remove runners,
update, pause) work on the other PC too.

- **How they find each other.** Each PC keeps a small file about itself (name,
  OS, version, addresses, port, certificate fingerprint) in a private repo
  `gh-runners-machines` on your account. gh-runners creates it the first time
  and uses no extra GitHub permissions. The file is rewritten only when something in it changes (and once a day as a sign of life), so the repo stays quiet. Signing out removes this PC's file.
  **Remove from my machines** deletes another PC's file (a PC that is still
  running publishes it again within a minute).
- **How they talk.** Directly first, PC to PC, over mutual TLS on port 47323 (any
  free port if that one is taken; the repo tells the others which), separate
  from the main host's 47322 so a main host can be one of them too. Each side only accepts the
  certificate fingerprint listed in the repo, so an unknown PC is refused.
- **If they can't reach each other directly,** the tab says so. The easy fix is
  Tailscale (next point). Or run [your own relay](../relay/README.md) and set
  it once for all your PCs with `gh-runners relay https://relay.example.com`
  (`gh-runners relay off` removes it). It is kept in `gh-runners-machines`.
  The same mutual TLS runs inside, so the relay can't read what passes, but it
  sees that two PCs connect and gets each PC's GitHub token to check whose
  they are. gh-runners has no shared relay. `GH_RUNNERS_RELAY_URL` sets it for
  one PC and wins; an empty value means none.
- **To go direct,** install Tailscale on both PCs. On a plain local
  network, also set `"fleet_lan": true` (see [Listen addresses](#listen-addresses))
  and allow TCP port 47323 in the firewall.
- **Unlinking.** **Unlink this computer** or `gh-runners link off` takes the PC
  out of the list and closes its links. Its runners keep running.
- **Control switch.** You choose it when you link (`gh-runners link on --control`
  in a terminal) and can change it any time with **Let my other PCs control
  this one** on the Machines page (config `allow_control`). Off, other PCs still see
  this one but their calls are refused. They can only do what the main host
  can: runners and updates, never sign-in, settings or files.
- The port is shared with the main host mode above, so a PC that is a main host
  can't also be signed in this way until the port is changed. The join-code
  main host and member modes work as before.

## Prefer a machine for some jobs

GitHub gives a queued job to any idle runner whose labels match, with no order
between machines. On linked account machines you can still send heavy jobs to
a stronger machine while it is free. In `~/.gh-runners/config.json` on the
other machines:

```json
{ "defer": [ { "label": "heavy", "to": "build-pc" } ] }
```

While `build-pc` is linked, reported within the last 2 minutes, not in use
(`busy_check`), not paused, and has an idle runner with the same repository
(or organization) and the label `heavy`, this machine holds its idle runners
that carry `heavy` (log `[id] holding: deferred to build-pc`) and does not
start on-demand runners for queued jobs with that label. The moment
`build-pc` is in use, paused, unlinked, silent for 2 minutes or has no idle
runner for it, the hold lifts and the jobs overflow here. A runner that is
running a job is never stopped. `to` is a machine id, name or host name (one that fits two machines is unknown); naming this
machine or an unknown one is ignored (logged once). Set a rule on one side only: two machines that defer the same label to each other can keep holding and lifting in turn. One idle runner there holds every matching runner here, so when several jobs queue at once, all but one wait until that machine reports it is busy (up to about a minute). A runner there that is up but offline on GitHub counts as idle until the health check restarts it. A job can wait up to about a minute longer when the preferred
machine fills up. `gh-runners list` shows the active rules. The preferred
machine must run a version that reports which runners are busy.

## Pause a machine

Pause stops everything gh-runners runs on one machine at once: every runner and
the processes of its job (a running job is cancelled, so you are asked first),
on-demand runners, auto-sync and the update check. The background service and
the link to the main host stay up, so a main host still shows the machine and
can resume it.

- **This machine:** **Pause** at the top of the dashboard (on a phone under **More**), or
  `gh-runners pause` / `gh-runners resume`. It works when you are not joined
  to a main host and when the host is unreachable.
- **From the main host:** **Pause machine** / **Resume machine** on a machine
  on the Machines page, including the host itself.
- **Resume** starts exactly the runners that were running before; one you
  stopped by hand stays stopped.
- The pause is kept across restarts, sleep and reboots until you resume.
  `list` and `doctor` show it.

## Listen addresses

By default the machines ports (the main host's 47322 and the account
machines' 47323) listen on loopback and on this PC's Tailscale addresses
only, never on the LAN, and the LAN addresses are not advertised. Set
`"fleet_lan": true` in `config.json` to listen on every interface as before.
PCs without Tailscale need that, or [a relay of your own](../relay/README.md). A PC that
joined a main host over the LAN, with no Tailscale, cannot reach a host that
has `fleet_lan` unset: set `"fleet_lan": true` on that host. A change takes
effect at the next daemon start (or the next time the main host is switched
on).
