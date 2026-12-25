# Hand-over of track TUI04, renewed 25 December 2026, 02:20 UTC (chain D)

Branch `claude/final-build-tui04-d` (chain D's copy; the old branch `claude/final-build-tui04` stays untouched). How far the run is, exactly: `node autobuild/ab.mjs status`.

## Where the track is

- **Closed and reviewed (8 of 27):** S01, S02a, S02b, S03, S01b, S01c, S04, S01d. The rights code of S01d was looked at three times (`autobuild/reports/TUI04S01d.{review,second-look,third-look}.md`).
- Main `fccd63fb6` is merged (`ea7626fc4`): six conflicts, only `configuration.md` 7.14/7.15 and `Builder.tsx` joined by hand. It brought TUI05's formula editor.
- **Next: S03b** (new: the formula input is that editor; `formula-input-source.test.ts` is red until then, and its full verify is the merge's), **then S01e** (new, decided by the chain session: a notice, no refusal, when a role's own condition starts to reach a hidden field), then S05 to S19. No pull request exists.

## Verified, and on what

- On `ea7626fc4`: typecheck, lint, check exit 0; `pnpm kpi:k1 --gate` exit 0 in 363 s, 0 leaks in 3,831 cases (with S01d). The full verify comes with S03b.
- S01d with its three looks: full verify exit 0 in 3,016 s, 90,783 tests, before the merge; K2 100 %.
- S01b with its review: full verify exit 0 in 3,210 s, 90,594 tests; K2 100 %.
- S01c with its review: full verify exit 0 in 2,896 s; K2 100 %.
- S04 with its review: full verify exit 0 in 3,008 s, 90,743 tests.
- Not run on this branch since the merge: browser tests, K6.

## Carry on

0. `pg_ctlcluster 16 main start`. In a new container: `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, `git fetch --unshallow origin`.
1. In another session: `node autobuild/ab.mjs takeover --lean`. When it is paused: `resume`; then `next`. If the board says another chain holds the track, start nothing.
2. The loop of `autobuild/ORCHESTRATOR.md`, with `autobuild/SPEC.md` section 6 "For the track session only", which goes before it.

## Traps

- **Before K1:** `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `vacuumdb -z erp_test` as postgres (local only); note the tenants before and after.
- **After a pause of the account** PostgreSQL can be down: start it.
- **A protected path changed by anybody fails the step,** the track session included. To change a brief, the spec or to merge main:
  `ab.mjs pause <reason>` **before** the gate that closes a step, then the gate, the change, a commit, `resume` (or `replan`), `next`.
- **Next merge of main: right before S15,** or when the chain session asks.
  After it: the lines removed from main's side read for each conflicted file; `fingerprint` in `packages/server/test/isolation/world.ts` and `autobuild/ab.mjs` are main's, whole; typecheck, lint, check, `pnpm kpi:k1 --gate`, one full verify.
  With pull request 184 K1 refuses a platform or auth table with a tenant column that has no fingerprint entry (this track adds no table). `git diff origin/main HEAD --stat -- docs/research` must show nothing.
- **TUI01's shell** (`registerShellEntries`) comes from chain C; the chain session says when its part A is in main.
- **An agent stopped by the usage limit** keeps its context: look at the working tree for planted faults, then send it a message to go on. The five-hour window is the one that stops it.
- **The full verify** takes 3,000 to 3,200 s now; nothing runs beside it.
- **Browser proof** (orders 112 and 132): for the pull request GitHub's `e2e` on the head that holds main, plus the track's own specs run locally.
- **S02b keeps a copy** of about 25 lines of the draft checks of `workflows.check` in `packages/builder/src/workflow-editor/browser-check.ts`; `packages/server/test/workflows/browser-check.test.ts` compares both.
