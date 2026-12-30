# A walkthrough in sixteen screens

[Decision guide](README.md) · [Current behavior](review.md) · [Implementation](architecture.md) · [Tests and rollout](delivery.md)

The examples share fictional names so the effects can be followed across screens. Some show alternative choices or later states. For example, the all-repositories preview starts **before** adding folio, and the WSL naming example assumes control was subsequently granted. Times, IDs and capacities illustrate decisions. They are not telemetry or new defaults.

## How to read the interface

- **Repositories** answers where a workflow could run. **Machines** answers which installation is reachable, who can control it and what it can take. Choose a row for detail and actions. Keep local and remote versions of the same task visually consistent.
- **Local CI** leads to a pull request, a workflow review and the most recent execution. **Activity** keeps a record of what happened, including partial and unknown effects. **Settings** and **Diagnostics** live in More on phones. Keep Feedback in both the help menu and the relevant error detail.
- At every width, distinguish the computer serving this page from the operation target. Put the target name, platform and distinguishing ID beside any remote decision. Put the target again in a consequential confirmation. On a new install, show only the next useful action before the rest of the navigation.
- Each pair uses a 1280 × 840 desktop and a 390 × 844 narrow view, alternating light and dark. All are static illustrations. Numbers and timestamps are examples. No button in an image can operate a machine.

## Getting started

### 01 · Start with one private repository

Explain what a runner does before asking for access. Keep linking and remote control separate from sign-in.

[![A laptop diagram connects one repository to this Mac. A warning about file access precedes GitHub sign-in and the CLI or token fallback.](images/01-onboarding.png)](images/01-onboarding.png)

On a fresh profile, check for an existing identity first. Show which source won and let the user keep it. Offer device sign-in only when the build supports it, with an expiring code on the official GitHub page and clear cancel and retry. Keep advanced token help local. Stop after sign-in. No remote discovery, registration, startup install or persistent auto-sync by implication.

### 02 · See where a repository can run

Compare a few machines on desktop. At phone width, pick one installation and keep its name above the list.

[![A repository matrix compares Cedar, Birch and the Windows instance of Pine. The phone shows a machine picker, status rows and a warning about stale data.](images/02-repos.png)](images/02-repos.png)

Start with your own private repositories. For one machine collapse the comparison to a list. For more than three, pin up to three and show a count of the others. Show an explicit stale or unknown cell when health is incomplete. A dash requires a fresh, authoritative empty result. A policy refusal can apply even when a machine is offline. Local CI is a path to review, never a promise of eligibility.

### 03 · Show exclusions before a batch

Three selected repositories yield one eligible target. Public access and missing admin rights need different explanations.

[![Only folio can continue. Paper is public and refused, while ink offers Local CI because the account lacks runner administration.](images/03-batch.png)](images/03-batch.png)

Keep multi-select, owner and visibility filters, organization runners, and importing existing manual registrations. In a batch review each repository and target, permissions, defaults, labels and conflicts. Return one outcome per item, including untouched rows. Do not silently skip selections. Require fresh eligibility at execution. Local CI is never an automatic fallback for refused public code.

### 04 · Explain why a job might match

Check target, labels, name, startup and access together. A label match predicts eligibility. Only GitHub assigns the job.

[![Cedar on macOS can take two heavy jobs from build.yml. A job requiring Windows does not match. The user can edit labels and review native execution.](images/04-add.png)](images/04-add.png)

Show fixed, configured and suggested labels separately. Count only statically understood jobs and name unparsed files or expressions. Show omitted files and incomplete reads. Keep custom labels, groups, additional listeners, existing hand-installed runners and CLI registration-token flows. A no-match warning may lead to setup for a future workflow. Give the user a separate way to decline startup with a clear loss-of-recovery warning.

### 05 · Keep both registrations

A Windows installation and WSL can share a name. Verify ownership before considering a replacement.

[![The existing Windows runner Pine is preserved. A WSL installation on the same computer proposes Pine-2 for the same repository.](images/05-collision.png)](images/05-collision.png)

This example assumes both installations were positively identified and WSL now allows control. Without proof, say only that the name is occupied. Offer a currently free suffix or stop. A name change alone leaves the machine label unchanged. Recheck the selected installation, registration and availability on submit. The original owner can deliberately repair its own idle registration.

### 06 · Make readiness verifiable

Follow registration through startup and GitHub visibility. Supply a matching workflow line without editing files or triggering a run.

[![Four checks confirm registration, local listening, GitHub online status and startup. A copyable runs-on example selects a class of eligible runners.](images/06-ready.png)](images/06-ready.png)

Report each check independently. A working listener with unavailable startup is usable now, with a separate recovery warning. An API outage means GitHub status unknown. Readiness does not prove a workflow ran. Offer Activity and the local log. Show how to change labels or add a second listener without jeopardizing the first.

## Scaling up

### 07 · Preview the rules being edited

Show additions, existing coverage, removals and exclusions for the draft. Explain future scope before turning on automatic changes.

[![The draft keeps two repositories, adds two, excludes two and removes none. Beacon would switch from on demand to persistent on this machine.](images/07-automation.png)](images/07-automation.png)

The three choices open editors. They do not replace coexisting rules. Name the target, owner, private scope, include and exclude patterns, frequency, caps and prune policy. Preview must not save or start work. On apply, recompute against the reviewed revision and current inventory. A changed effect requires review again. For pruning, list exact managed registrations and protected manual entries.

### 08 · Explain a queued job

A job can match every label and still wait. Show activity window, polling, permanent coverage and capacity in order.

[![The beacon workflow matches but two of two runner slots on Cedar are busy. The job remains in GitHub’s queue.](images/08-demand.png)](images/08-demand.png)

Show last successful poll, API errors, tool and label mismatches, deferral and an in-use hold. A stale reading never means zero jobs. Separate the limit for just-in-time runners from the machine limit for runner jobs. Do not call a one-job runner a sandbox. Job execution remains native unless a separate isolation mode is later selected.

## Machines

### 09 · Separate discovery, link and control

A directory entry can be stale. A connected computer can still refuse calls. Name the installation and its last report.

[![Cedar is local. Birch is direct and controllable. Pine on Windows is unreachable. Pine on WSL has a relay link and permits summary information only.](images/09-machines.png)](images/09-machines.png)

The local indicator describes the dashboard connection. Show the distinct target in the body and again on each action. Keep the directory visible when links fail, with per-row reconnect, failure reason and last known time. Display a reported summary only when allowed. Suppress detailed reads, actions and CI for disallowed targets. A reported grant is advisory until the target checks it.

### 10 · Make the connection a choice

This example uses a future compatible account relay. Direct is the default. Review an address on each computer before using it.

[![Cedar’s settings show account discovery, control off, a reviewed private relay in use, Off, Account and Custom alternatives, and linking by invitation.](images/10-linking.png)](images/10-linking.png)

Account uses the reviewed address from the user’s private GitHub directory. Custom affects only this installation. Show effective policy, which setting won and the effect of turning it off. The relay illustrated here assumes no reusable GitHub credential is sent to it. If that condition cannot be met, show Direct only. Keep invitation-based linking separate. Reveal an expiring single-use invite only after review. Never record it in history or logs.

### 11 · Tell a stalled task from a lost link

Birch still replies. The add operation has stopped progressing. Cancellation and reconciliation belong to that specific task.

[![The activity detail shows registration completed, startup pending, a progress timeout and controls to check status or request cancellation.](images/11-pending.png)](images/11-pending.png)

These sample times illustrate a stage deadline. Show last meaningful progress independently of heartbeat. Cancel only this operation, pending until acknowledged. After timeout or disconnect show which effects are confirmed, which are uncertain and when the next check runs. A surviving registration needs verification before any retry. No second add, job kill or implicit removal.

## Local CI

### 12 · Review code before running it

A no-post run still executes code. Bind the workflow, selection, destinations and permissions to the reviewed PR head.

[![For ink PR 42, lint and test are eligible on Cedar and Birch. Signing is excluded. Posting and merge are off. The action runs two jobs.](images/12-plan.png)](images/12-plan.png)

Allow the reviewer to inspect the full head revision, selected workflow, dependency closure, supported actions, path filters, tool fit, trust, secret approval, retry destinations and exclusions. A machine pin names one installation. Handle warnings before starting. Keep persistent watch, allowlist, posting and merge settings in a separate editor. Never save those settings as a side effect of a one-off run.

### 13 · Keep an interrupted run inconclusive

One job passed. A lost Linux worker blocked the other. Neither a failed test nor a successful pull request follows from that evidence.

[![The result shows lint passed, test blocked and sign excluded. GitHub statuses were not sent, the comment was not posted and merge was off.](images/13-report.png)](images/13-report.png)

Use per-job rows or cards with machine, elapsed time, reason, logs and event feed. Explain a retry or the absence of a compatible alternative. A disconnected worker may still be running. Show actual publication outcomes, even for a blocked run with earlier status writes. Recheck the head, effects and trust before retrying. Preserve queue ordering, cancellation and watch history.

### 14 · Preserve the evidence after a toast

An earlier run passed and its comment was refused. Keep the exact publication outcome beside the job outcome.

[![Activity combines a blocked run, a timed-out add, a ready runner and two previous CI results. A selected passing run shows sent statuses but a refused comment.](images/14-activity.png)](images/14-activity.png)

Use one chronological view over bounded local task history and existing CI events. Keep origin, target, operation and revision distinguishable. Local logs stay local. Read remote details only on request and with permission. A reporting failure should offer reporting guidance without rerunning code. Any report-only retry must verify head, authorization and previous writes.

## Maintenance

### 15 · Explain contradictory health signals

A local listener can be running while GitHub sees it offline. Show the ages of both readings and the recovery conditions.

[![The runner detail separates a running process, GitHub offline status and local idleness. The recovery timeline explains cooldown and exposes logs.](images/15-diagnostics.png)](images/15-diagnostics.png)

Check again refreshes observations only. Keep a distinct Actions menu for labels, start, stop, restart and remove. Show the precise machine and affected job before disruptive actions. Preserve automatic recovery checks and cooldown. A failed health query marks the prior observation stale. Keep diagnostics, feedback preview and redaction available from this screen.

### 16 · Wait for work to finish

A pending update holds new work and waits. Manual pause can cancel a job and belongs in a separate flow.

[![Cedar is draining with one busy build. The proposed update view shows held admissions, the next check, restart conditions and a way to defer.](images/16-updates.png)](images/16-updates.png)

This is the proposed stronger drain, illustrated after all admission paths have acknowledged the hold. Until then display what is still open. No forced update action. Defer lifts only the update hold. Name the update owner and suppress self-replacement for managed copies. Confirm the new version and startup health before marking completion.

## Interaction rules beyond the pictures

**When the screen gets smaller.** Keep a machine picker and a vertical list until there is room for two readable columns. At intermediate widths use one target and an inline detail view. At desktop width allow up to three comparison columns. Let long owner names, job IDs, errors and copyable snippets wrap at useful boundaries. Never shorten an identifier without a way to read or copy its full value. Use one scrolling region per task. Keep the action bar out of the keyboard, safe area and focused content. Return to the same search, scroll position and originating control.

**When data is incomplete.** Before the first read, label what is loading and which target it concerns. Distinguish no repositories, no matches, no admin permission and a failed listing. Offer Clear filters, switch account, Local CI or retry the read as appropriate. For an incomplete or stale snapshot retain its timestamp and offer a recheck. With no prior evidence say Unknown. Disable dependent writes, state the reason and leave read-only inspection possible. Access denied, unreachable, old version and a machine in use each need a different remedy.

**When the user is editing.** Keep draft, saved revision and observed state separate. Background polling may refresh passive counts and progress, never overwrite input, steal focus or silently commit another section’s edits. Announce conflicts, show changed fields and allow a deliberate rebase. Confirm before discarding work. Accept ordinary durations such as `10min` and `1 hour`, show the normalized value and inline bounds, and block Save until valid. Preserve existing dashboard and CLI limits.

**When something could stop work.** Default to inspection, waiting or cancelling the request. Keep destructive controls under Actions with plain names. Before Stop, Restart, Remove, or Pause, show the exact runner, installation, known active jobs, scope of any GitHub removal, and what will survive. If evidence changes, ask again. Never reuse that confirmation for an update. A queued cancellation, a delivered cancellation and a confirmed stop are different states.

**Accessibility.** Use native links, buttons, fields, tables with row and column headers, and labelled fieldsets. Keyboard order follows reading order. Return focus after closing an alert dialog, allow Escape to back out before an action, and give each icon-only control an accessible name and a visible label on focus. Use persistent text with icons for states, concise polite announcements only on meaningful transitions, and an error summary linked to the invalid fields. Keep raw logs out of live regions.

Follow the system theme first and offer System, Light and Dark locally. Use a visible focus outline with at least 3:1 contrast against adjacent colors, 4.5:1 for ordinary text, 44 × 44 CSS pixel primary interaction areas, and no dependence on animation, color or hover. Test forced colors, reduced motion, screen readers, zoom and 320-pixel reflow on the implemented product. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

[Back to decisions](README.md) · [Review the system boundaries](architecture.md)
