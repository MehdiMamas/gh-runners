# How to deliver this in reviewable changes

[Decision guide](README.md) · [Screens](design.md) · [Architecture](architecture.md) · [Safety](safety.md) · [Operations](operations.md)

**Nothing here authorizes implementation.** Each numbered row is a candidate PR after selection, with its own tests, docs and rollback. Independent groups can be declined or combined conceptually. Review and ship each change separately. The first milestone is one safe local add. It does not depend on a new relay, a new packaging channel or a replacement UI for every tab.

## First milestone · One repository on one machine

| PR | Single change | Proof before enabling | Fallback |
| --- | --- | --- | --- |
| A1 | Add an offline browser fixture for current embedded assets and a test for every asset’s redraw guard | Establish signed-out, add, CI and narrow-width baselines, fail on unexpected requests, and preserve a saved input after 8+ seconds | Test-only |
| A2 | Extract the shared transport and refresh guard without changing rendering | Current browser tests pass, no bare timer renders, deep links and CSP still work | Revert extraction |
| A3 | Add a read-only target summary with timestamped process, registration, GitHub and startup observations | Golden responses for absent, stale, offline and unknown data. Older readers still decode | Omit the new fields |
| A4 | Fix first-copy ownership and non-replacing claims in [#232](https://github.com/MehdiMamas/gh-runners/issues/232), if still open | Failing test first for Windows plus WSL, same-copy repair, simultaneous claims and incomplete inventory | Refuse ambiguous writes. Never restore blind replacement |
| A5 | Separate active task records from bounded terminal history | More than 50 retained entries with a blocked first task. It remains findable, cancellable where supported and counted busy | Keep new active tracking even under old UI |
| A6 | Return independent stages and effects from local Add | Registration succeeded, reload failed, service pending or listener unavailable must not say Ready | Display partial results in current Activity |
| A7 | Add a fresh-home discovery and control decision before account publication | No peer effects before consent, inherited configuration and environment overrides preserved | Local-only while undecided |
| A8 | Add the first-run screen with identity-source and startup explanation | Existing homes bypass onboarding. Unsupported device flow, missing scope, denied login and sign-out are recoverable | Existing sign-in path under the same consent policy |
| A9 | Add the single-target review, then show A6’s observed result | Enter via real dashboard navigation, review a match and mismatch, recheck target, cancel before submit and retry only missing work | Old view, same safer handlers |

A1 precedes UI extracts. A3–A7 can improve the current views independently. A8 depends on A7. A9 uses A2–A6. Do not block an urgent safety fix on the navigation work.

## Selectable follow-ups

### Machines and automation

| PR | Single change | Dependency and acceptance test |
| --- | --- | --- |
| B1 | Split passive list from intentional connection demand | Retain the old endpoint for older clients. A passive read must cause no new wake writes or dials |
| B2 | Add typed route, last observation and capability summaries | B1. Test direct, forwarded, relayed, summary-only, unreachable and older peers. Refuse authority inferred from a label |
| B3 | Add the repository comparison and phone list | A2, A3, B2. Bound comparisons to three, keep one-target mode, no per-cell fetches or clipped actions |
| B4 | Add the Machines detail view, keeping account and main-host paths distinct | B2. Verify direction of control, link loss, one-time invitations, revocation, reappearance and stale identity |
| B5 | Add a local relay policy editor compatible with the selected version of [#237](https://github.com/MehdiMamas/gh-runners/issues/237) | B2 and a verified safe protocol. Environment overrides win. Disabled and incompatible modes make no relay call. Block enabling until the credential gate passes |
| B6 | Isolate the actual remote-add stall from [#236](https://github.com/MehdiMamas/gh-runners/issues/236) and correct the blocked stage | A5. Require the failing reproduction, trace and bounded target-side cleanup. A second unrelated task must finish |
| B7 | Add operation-scoped remote add cancellation | A5, B6. Authenticated same-operation request only. Repeated, wrong-kind, old-incarnation, unauthorized and ambiguous requests tested |
| B8 | Add the remote progress and resolution screen | A6, B7. Survive reload, transport failure, stale completion, timeout after registration and missing support. No duplicate listener |
| B9 | Return an explainable preview of the submitted automation draft | A4. Pure tests cover matching scopes, exclusions, existing listeners, busy runners, incomplete data and protected manual entries |
| B10 | Add revision-checked apply and independent form saves | B9. Concurrent edits, changed inventory and lost responses never lead to unreviewed pruning |
| B11 | Show policy review, batch exclusions and separate on-demand eligibility | B10. Preserve both policies, one-job cap, recent activity, deferral, human durations and future-repository disclosure. Split batch display if it needs separate behavior |

A view can be rolled back locally while retaining the safer underlying checks. A capability-dependent action stays unavailable on a target that cannot enforce it.

### Local CI and supervision

| PR | Single change | Dependency and acceptance test |
| --- | --- | --- |
| C1 | Return a read-only Local CI plan from the existing parser and router | No code execution, archive, status or run directory on preview. Reject empty explicit selection, unknown jobs, invalid workflow paths and unknown pins |
| C2 | Bind review to exact head and complete queue identity | C1. Distinct pins, jobs, flags and revisions never coalesce. Revoke approval on head or policy drift |
| C3 | Separate permission to run from permission to supply local secrets | C2. No implicit release from a new UI check. Keep documented legacy CLI behavior until explicit CLI migration |
| C4 | Return independent execution, coverage, publication and merge outcomes | Verify status-only success, refused comment, unsupported, skipped, disconnected, infra, timeout, no-post, subset and changed head |
| C5 | Add plan, queue and result views with preserved log links | C1–C4. Watch settings never change during a manual run. Keep front-of-queue, cancellation and event feed |
| C6 | Add the combined Activity list and non-mutating diagnostics detail | A3, A5, C4. Recover partial work after reload and retain timestamps during an outage |
| D1 | Emit typed hold and wait reasons alongside the existing strings | Preserve the existing timer and release behavior under a fake clock. Do not change scheduling yet |
| D2 | Add process-safe admission and lifetime records for CI | Exercise daemon, remote, standalone and dependency-chain work, including crash recovery. Initially observe and compare only |
| D3 | Establish safe listener quiescence on supported platforms | D1. Test back-to-back assignments and no-proof fallback. If a platform needs separate work, keep it gated and qualify it separately |
| D4 | Use one final guard for daemon, dashboard, remote and CLI updater paths | D2, D3. Test every before/after-stage race. Never swap without proof, including a shared executable and an unknown owner |
| D5 | Verify restart and bounded rollback | D4. Inject broken replacement, restart helper, stale marker and duplicate-start failures on all supported systems |
| D6 | Show update ownership, holds and the separate Pause confirmation | D1–D5. Existing installs retain their settings. Older daemons show only evidence they actually report |

C4 can first expose outcomes without changing a merge decision. Make any tighter merge rule a separately announced policy PR before enabling it. Remove obsolete adapters one view at a time once compatibility checks pass. A full-stack replacement has no prerequisite role.

## Related work already underway

Check for merges before opening any PR. Link existing work and add only the missing behavior.

- [#233](https://github.com/MehdiMamas/gh-runners/issues/233) is the natural home for bounded Go fuzz targets for archive readers, workflow parsing and join-code parsing. Keep separate corpora and resource quotas. Require no panic, no writes outside an owned temporary root and stable errors for invalid input. Run each briefly in CI, about 30 seconds, and retain regression fixtures. Reuse the current [rooted link handling](https://github.com/MehdiMamas/gh-runners/blob/b4d333b368a0127447c6c6bef00dbf116b34547f/internal/localci/links.go#L16-L92) and [job-ID checks](https://github.com/MehdiMamas/gh-runners/blob/b4d333b368a0127447c6c6bef00dbf116b34547f/internal/localci/workflow.go#L108-L134).
- [#234](https://github.com/MehdiMamas/gh-runners/issues/234) covers release attestations. Pin the provenance action by commit, scope permissions to the release job and verify the distributed artifacts against the expected repository and workflow. Keep SHA-256 integrity checks. Attestation establishes build provenance, without vouching for program behavior. [GitHub verification guidance](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations)
- [#235](https://github.com/MehdiMamas/gh-runners/issues/235) covers Homebrew on macOS and Linux, winget and Scoop on Windows, checksum validation, automated release updates and documentation. Qualify each channel separately. Detect ownership conservatively from install records and executable identity. Test self-managed, extension, source build and unknown-owner paths. Leave managed copies to the responsible manager.
- [#240](https://github.com/MehdiMamas/gh-runners/pull/240) removed the default shared relay. Keep the operator guide and the dashboard in sync. [#241](https://github.com/MehdiMamas/gh-runners/pull/241) added a [clean-machine workflow](https://github.com/MehdiMamas/gh-runners/blob/b4d333b368a0127447c6c6bef00dbf116b34547f/.github/workflows/readme-install.yml#L1-L29). Keep its PATH, new-terminal and uninstall checks separate from browser interaction coverage. Keep an existing account completely out of those tests. [#238](https://github.com/MehdiMamas/gh-runners/issues/238) is a separate feasibility discussion in [Operations](operations.md), never a required runtime.

## Migration and rollback

1. **Inventory read-only.** Detect a configured home from prior state, registrations, account links or service markers. A signed-out or temporarily unreachable existing machine is not a fresh install. When uncertain show a setup review without writing defaults. No migration on page load.
2. **Preserve durable state.** Keep the home, custom runner directory, folders and registrations, sync ownership, labels, account sources, watch settings, main-host membership, manual pause, disabled set, last session, keep-running and live markers. Avoid renaming, re-registering or rotating secrets simply to show a new view. Use a separate local identity mapping when needed. Do not infer ownership from a duplicate hostname.
3. **Introduce additive data.** Use optional response fields and capability negotiation. Test missing fields in both directions. Keep old CLI flags, JSON keys, exit semantics, deep links and dashboard endpoints. Store only bounded operation metadata in a separate owner-private record. Keep missing configuration distinct from explicit false. Preserve unknown fields when writing older settings and serialize writers across CLI and daemon.
4. **Protect an actual migration.** Before an explicit persistent edit, make a versioned local recovery copy of touched non-secret settings with restrictive permissions. Write to a temporary file, validate, then replace. Never include tokens or secret files in a general export. Stop and report on disk-full, malformed input, changed revision or unsupported schema. Do not partially turn on discovery.
5. **Roll out per view.** Compare new read-only summaries with the old display in synthetic tests, then offer an opt-in view. Keep one write path and one authoritative target. Return to the old display without weakening permissions or replaying tasks. Reconcile incomplete effects before a downgrade. Disable incompatible links first. Never roll back into a broader credential or control policy. Restore settings only for fields migrated by that release and only if no newer edit would be lost.

## Test gates

At the review pin the tree contains **262 Go files**, including **106 test files** and **441 top-level Test functions** by static count. These counts describe the tree, not test coverage or a passing run. The [CI workflow](https://github.com/MehdiMamas/gh-runners/blob/b4d333b368a0127447c6c6bef00dbf116b34547f/.github/workflows/ci.yml#L17-L110) runs race tests on Linux and macOS and plain tests on Windows, plus build, authenticated dashboard and service smoke checks. A separate job tests the optional Node relay. The [browser scripts](https://github.com/MehdiMamas/gh-runners/blob/b4d333b368a0127447c6c6bef00dbf116b34547f/scripts/ui-test/package.json) are separate from the ordinary PR job. Keep real registration tests restricted to the existing manual maintainer workflow. No such run was performed for this proposal.

| Gate | Examples of evidence required after selection |
| --- | --- |
| Ordinary PR | `gofmt -l .` clean, `go build`, `go vet ./...`, `go test -race ./...` on supported builders, existing Windows test matrix, file caps, new automated tests and no new leaked credentials |
| Browser through the real dashboard entry | Exercise HTML, embedded scripts, routing and locked/unlocked behavior using deterministic fakes. For **every changed input**, type, wait at least 8 seconds across refreshes, verify the value and focus, save, re-read and reload. Repeat with invalid limits, slow and reordered responses, conflict, cancellation, keyboard-only and IME input. Attach current and new screenshots |
| Responsive and accessible | 320, 360, 390, 430, 768, 1280 and 1440 px. Light, dark, forced colors, reduced motion and zoom to 400%. Long names, large numbers, translated-length strings, touch, keyboard, VoiceOver and NVDA checks. No obscured controls or focus loss |
| Operations and race | Fake GitHub, clock, filesystem, child process, peer and relay. Cover a lost acknowledgement after registration, 64 waiting tasks, worker panic, service hang, removal of the wrong ID, concurrent CLI and web edits, active cancellation, and a restart between each stage. No ambiguous replay |
| Trust and CI | Fake denied routes, control revoked during a queue wait, mismatched identity, approval dismissal, fork, missing secret, redaction across writes, no outbound account credentials, unsupported execution, explicit zero selection and one alternate machine. Verify real status/comment/merge combinations independently |
| Native recovery | Isolated OS integration jobs for crash, deliberate stop, power-cycle recovery, held runner, active JIT, blocked CI, two homes, failed login service, S4U versus interactive, WSL interop, LaunchAgent restart and systemd fallback. Inject a new job at every update boundary. Any update-caused job loss blocks rollout |

Run product tests only in disposable environments with test data and no account discovery. For later authorized service tests use the project’s temporary-home setup and matching service and shortcut cleanup in that same environment. Stub network, OS registration and host-wide maintenance for routine PR tests. [Contributing rules](https://github.com/MehdiMamas/gh-runners/blob/b4d333b368a0127447c6c6bef00dbf116b34547f/CONTRIBUTING.md) · [Engineering notes](https://github.com/MehdiMamas/gh-runners/blob/b4d333b368a0127447c6c6bef00dbf116b34547f/AGENTS.md)

## How to decide whether to keep a change

Compare current and proposed flows with the same synthetic scenarios and counterbalanced order. Recruit first-time runner users and existing operators. A small formative round can expose confusion. It cannot establish statistical superiority. Record local observations only with participants’ permission.

- Ask a newcomer to add one private runner, identify the computer and access granted, and explain whether a workflow actually ran. Compare unassisted completion, mistakes, time to a correct answer and required help.
- Ask an operator to predict an automation change, distinguish two same-name installations, diagnose a queued job, and recover from an interrupted add. Require correct scope and no duplicate registration.
- Ask both to review a no-post PR run, explain a blocked result, distinguish refused reporting and wait for an update without cancelling a job. Any unexpected execution, credential exposure, public registration, wrong-machine action, false pass or update interruption stops rollout regardless of speed.
- Compare passive network requests, startup time, embedded size, file growth, test failures and support burden. Remove old views only when the new path is at least as understandable and demonstrably safe. Keep the simpler path if a larger change cannot show a benefit.

[Back to the decisions](README.md)
