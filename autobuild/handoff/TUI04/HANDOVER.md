# Hand-over of track TUI04, renewed 25 December 2026, 04:30 UTC (chain D)

**WAKE RULE (chain D, 25 December 2026, 05:19 UTC). For the session `claude/final-build-tui04-d` belongs to, at its first wake after a stop of more than two hours, BEFORE ANY WORK:**
1. `git fetch origin`; `node autobuild/coord.mjs board`; `node autobuild/coord.mjs orders --chain d`.
2. The track is claimed by another chain, or this branch or a copy of it (a name ending in -b, -e or -f) holds commits that are not yours: do nothing, change nothing, push nothing; send the chain session two lines (what you saw) and wait.
3. Only when the track is still chain D's and the branch is as you left it: go on from here, first merging main (`8bd90d915` or later) between two steps.

Branch `claude/final-build-tui04-d` (the old branch `claude/final-build-tui04` stays untouched). Exactly how far: `node autobuild/ab.mjs status`.
Chain D's account is cut off about 05:45 UTC on 25 December until 29 December, 21:00 UTC. Whoever takes over needs only this branch and this file.

## Where the track is

- **Closed and reviewed (9 of 27):** S01, S02a, S02b, S03, S01b, S01c, S04, S01d, S03b.
- **Under way: S01e** (a notice at an upgrade when a role's own condition starts to reach a hidden field). **Built, not reviewed, not closed** (`autobuild/reports/TUI04S01e.md`). Proven on the final code: the step's tests (670 passed), typecheck, lint, check. The first full verify had one red (a random id held the text a test looks for, TADB-F9); the test is repaired by cause. A second one was started at 05:37 UTC on 25 December; its result is in `autobuild/handoff/TUI04/S01e-verify.txt` (the file still says "exit 1 in 2934 s": the second did not end, run it again).
  **To go on:** `node autobuild/ab.mjs status` still has S01e in its build. In another container, or without a green second run: `node autobuild/steps/tui04-checks.mjs run TUI04S01e verify` (detached, nothing beside it; the gate reads its log in `.tmp`, which is not in git). Put the line `Verify: exit 0` into the report in place of "Full verify: RUN AGAIN ...", then `ab.mjs gate --wait 540`, then `next` prints the review: independent, it has not seen the work, and it reads the repaired test too. After it K1 `--gate`, because rights code changed.
- **The next three:** S01e (full verify, then an independent review: rights code), S05 (the step tree), S06 (step forms). No pull request exists.

## Verified, and on what

- **S03b with its review, on main `fccd63fb6` (merge `ea7626fc4`): full verify exit 0 in 3,216 s.** The builder's, before the review's repairs: exit 0 in 3,560 s, 110,942 tests. The review also read the merge by hand and looked at the trigger form in Chromium.
- `pnpm kpi:k1 --gate` on `ea7626fc4` (holds all rights code to S01d): exit 0 in 363 s, 0 leaks in 3,831 cases.
- S01d with three looks: full verify exit 0 in 3,016 s (before the merge); K2 100 %. S01b, S01c, S04: each a full verify exit 0.
- Not run on this branch: the browser suites (`test:e2e`), K6.

## Owed

- **Main has moved** to `8bd90d915` or later: merge it first, as soon as S01e is closed (between two steps). Order 705: a list sorted by a time pages with microseconds in the cursor, an OLD cursor of a time sort is refused with `invalid_cursor`; use `utcText` of `packages/records/src/store/get.ts` and `afterSql` of `packages/records/src/store/cursor.ts` and drop own copies.
- The rights reviews that ran on Opus at high instead of the stronger model: `autobuild/FABLE_OWED.md`, rows TUI04.
- K1 `--gate` again after S01e. The browser suites at S10, S16 and S18.
- **For TUI05 (chain D):** `workflows.check` does not say which fields are hidden from the person, so the list of names in a formula offers them all; the check refuses a hidden one when it is used. S03b's point "a name hidden there is not offered" is not met until that answer carries it. And `packages/ui/src/formula-editor/FormulaEditor.tsx` does not scroll the chosen suggestion into sight; `FormulaInput` does it from outside, other callers were not looked at.
- Decided by the chain session: the notice of S01e has no known place for a workspace's admin; when S01e finds none, S09b shows it with the workflow's problems.
- **Older gaps S01e's builder names, for the chain session:** an admin who cannot see a hidden field and only renames a workflow sees no problem in the editor and is refused at publish (S09b should show it); `upgrades.plan` does not return the workflow issues `upgrades.apply` refuses with; webhooks and API keys act on a role's conditions too and an upgrade says nothing about them.
- **Foreign commits carried:** none but main's merges. **HUMAN_TODO:** TUI04-1.
- **Deploy line so far:** `Deploy: no new variable, no migration, no new secret; all workflows.* keys stay off.`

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
- **Known chance case more:** packages/intake/test/plan-size.test.ts "50 tables of 500 columns ... cut in under 2 s", red by its milliseconds alone.
- **An agent stopped by the usage limit** keeps its context: look at the working tree for planted faults, then send it a message to go on. The five-hour window is the one that stops it.
- **The full verify** takes 3,000 to 3,200 s now; nothing runs beside it.
- **Browser proof** (orders 112 and 132): for the pull request GitHub's `e2e` on the head that holds main, plus the track's own specs run locally.
- **S02b keeps a copy** of about 25 lines of the draft checks of `workflows.check` in `packages/builder/src/workflow-editor/browser-check.ts`; `packages/server/test/workflows/browser-check.test.ts` compares both.
