# Where can this job run?

**A proposal for gh-runners · [#226](https://github.com/MehdiMamas/gh-runners/issues/226) · Discussion only**

Start with one private repository and one computer. Before anyone clicks Add, answer three questions. Which computer will run the code? Which jobs could match? What will change on that computer? Afterward, show what GitHub and the computer each confirmed.

Keep the native supervisor, the Go binary, the CLI and the embedded local dashboard. Change the dashboard’s organizing principle from lists of processes to **repositories and the machines that can serve them**. A newcomer gets a short path to a working runner. Someone with several computers can see why a specific job is waiting.

[![Repository comparison on desktop and a single-machine list on a narrow screen. Unknown and refused states are distinct.](images/02-repos.png)](images/02-repos.png)

*Proposed screens with fictional data. Select any image to inspect it at full size. The phone layout works at a narrow viewport. It does not open the dashboard to the network.*

## A decision in five minutes

1. Compare [today’s dashboard and the measured problems](review.md) with the [guided setup and machine views](design.md).
2. Pick a row below independently. The first useful slice is **a reliable add on one computer**, from review through a verifiable result. It also helps users who never enable linking.
3. Use the [implementation notes](architecture.md), [safety decisions](safety.md) and [small PR sequence](delivery.md) to decide how far to go. The [five project comparisons](comparisons.md) explain which ideas fit a personal machine.

| Decision | Recommendation | Benefit | Cost and what could break | Existing installations |
| --- | --- | --- | --- | --- |
| First use and Add | **Combine** the current label hints with a target review and an explicit result | Know when a listener can take work and whether it will return | An extra review step and status reads. Slow GitHub can delay confirmation | Skip onboarding for configured homes. Never re-register to show the new screen |
| Repositories and Machines | **Take** a bounded comparison, a single-target phone view and persistent details | Find gaps and distinguish stale links from refused calls | More state to explain. Eager fan-out could wake machines | Start local. Read old snapshots with explicit unknowns and a current-view fallback |
| Automation | **Combine** existing filters and one-job runners with a preview of unsaved edits | See current and future scope, removals and capacity | A second comparison before apply can invalidate an old preview | Keep both policies and every current rule. Require deliberate edits |
| Linking | **Change** fresh defaults to local only, then explicit discovery, control and relay choices | Users choose data sharing and inbound authority | Some home networks will need one more step. Older peers may be direct-only | Carry forward compatible choices and environment overrides. Hold incompatible links for review |
| Local CI | **Combine** the current engine with revision-bound review and separate reporting results | Avoid executing changed code or misreading a missing comment | More preflight reads. A new commit invalidates the review | Preserve CLI, watch and history. Ask again where an old approval cannot prove intent |
| Reliability | **Keep** recovery policies. **Add** scoped cancellation, bounded tasks and one update admission check | A stuck request is visible. An update cannot use a cancel shortcut | Coordination across processes and OS-specific tests. A safe update may wait longer | Leave startup markers, paused state, disabled runners, names and folders intact |
| Stack | **Keep** Go and embedded assets. Split by responsibility | Less duplicated policy and UI, no required service or frontend build | Temporary adapters and two paths during rollout | Remove each adapter only after parity. Keep commands, formats and URLs compatible |

## Conditions for accepting any slice

- Keep native macOS, Windows and Linux execution, one program and the GitHub CLI extension. Docker, Kubernetes and a hosted controller stay optional or unnecessary.
- Cover one repository, all matching personal repositories and just-in-time jobs. Keep multiple listeners per repository, organizations and Local CI without runner administration.
- Keep private-by-default trust, refusal of public repositories by default, local account credentials and local secrets. Require a verified credential boundary on every route. No project-operated store of machine, job or account data.
- Preserve one-dashboard control of linked machines, recovery after reboot or crash, deliberate stops and manual pause. **An update must wait for work.** In doubt, postpone it.

## Review basis

Pinned to [main at `b4d333b368`](https://github.com/MehdiMamas/gh-runners/commit/b4d333b368a0127447c6c6bef00dbf116b34547f). Start with the [README](https://github.com/MehdiMamas/gh-runners/blob/b4d333b368a0127447c6c6bef00dbf116b34547f/README.md), [engineering notes](https://github.com/MehdiMamas/gh-runners/blob/b4d333b368a0127447c6c6bef00dbf116b34547f/AGENTS.md), [contribution rules](https://github.com/MehdiMamas/gh-runners/blob/b4d333b368a0127447c6c6bef00dbf116b34547f/CONTRIBUTING.md), [project history](https://github.com/MehdiMamas/gh-runners/blob/b4d333b368a0127447c6c6bef00dbf116b34547f/docs/what-we-tried.md), [reference](https://github.com/MehdiMamas/gh-runners/blob/b4d333b368a0127447c6c6bef00dbf116b34547f/docs/reference.md), [machine guide](https://github.com/MehdiMamas/gh-runners/blob/b4d333b368a0127447c6c6bef00dbf116b34547f/docs/machines.md) and [Local CI guide](https://github.com/MehdiMamas/gh-runners/blob/b4d333b368a0127447c6c6bef00dbf116b34547f/docs/local-ci.md). The shared relay was removed in [#240](https://github.com/MehdiMamas/gh-runners/pull/240) during this review. The [remaining credential decision](safety.md) affects optional relay use. The [issue discussion](https://github.com/MehdiMamas/gh-runners/issues/226#issuecomment-8231855678) leaves selection with the maintainers.

This package contains only documents and pictures. The screens are design studies. There is no claim of a shipped feature, tested daemon change or user-study result.
