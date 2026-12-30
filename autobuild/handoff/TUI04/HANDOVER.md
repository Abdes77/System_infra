# Hand-over of track TUI04, renewed 29 December 2026 (chain A, order 995)

**Chain A has the track.** Track session: `session_016VpDmn2FvkGBbGRfhoNY2v`, check-in `trig_01HG4jWWwPiMqYxxPVew4LHx` (minute 16); it reports to its parent, chain A's session.
Branch: `claude/final-build-tui04-d-e-f-a`, a copy of chain F's `claude/final-build-tui04-d-e-f`, which stays untouched, as do the older ones. Push only to the first.

**Where it stands, 30 December 2026, 16:40 UTC:** 23 of 28 steps closed and reviewed (S15 the last); S16 is being built in a second worktree and is not in the branch yet. `node autobuild/ab.mjs status` says it exactly. Main `44b7b2e62c` is merged. Then S16b, S17, S18, S19 and the closing of `autobuild/CHAIN.md` step 6.

**How a step goes now** (order 1031, `autobuild/SPEC.md` section 6 "Who runs the full verify"):
1. The builder ends with `Verify: to run`. First run the step's quick checks, only then the whole run.
2. Commit the code, push it to the draft pull request **308**; when main conflicts merge it first, a conflicting pull request gets no run. All jobs green: `Verify: GitHub <sha>` in the report, `tui04-checks.mjs github <sha>` proves it, then the gate. No machine in 20 minutes: the local run of section 6.
3. While GitHub runs, the review or the next step is worked on in a second worktree of the same commit (only one agent uses the database, the ports and the browser); its changes come over as a patch after the gate.
- Commits that need no run carry `[skip ci]`; the gate's own pushes start runs: cancel them.
- Merge main while no step is issued (`current` is null). After a merge inside a step arm the guard again: `ab.mjs takeover --lean`, `watchdog <id>`, `next`, and take the report back; then look by hand that the step's own commits touch none of its `protect` pathspecs.
- A failed gate deletes the report of the step: commit it before, take it back with `git checkout HEAD -- <report>`.
- Main holds run files of other tracks at `autobuild/SPEC.md`, `plan.json`, `state.json`, `steps/`, `reports/`: at a merge keep ours of the first three; the gate then counts one attempt for nothing.

What follows was written on 25 December.

## Where the track is

- **Closed and reviewed (13 of 29):** S01, S02a, S02b, S03, S01b, S01c, S04, S01d, S03b, S01e, S01f, S05, S06. No step is half built; no agent is running; nothing is unreviewed.
- **Main `67c333883b` (with bundle 2) is merged** in `4e033bbe17`. Its rights code was reviewed on the stronger model by an agent that did not see the work: no fault, four tests added (`autobuild/reports/TUI04merge3.review.md`). The same report closes the owed reading of S01f.
- **The remaining briefs were corrected** on that main (`autobuild/reports/TUI04replan2.md`): S09b is split into S09b and S09c, "blocks first" (order 935) stands in every screen's brief, S11 and S12 register their own shell entries. **The run does not know S09c yet.**
- **The run is paused** ("merge of main after S06"). **Next:**
  1. The full verify of the merge is green (see "Verified"); nothing is owed before S07.
  2. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs replan`, then `next`: it prints the build of **S07** (step forms: e-mail, notify, approval).
- Next merge of main: before S15 only when TUI05 or TUI08 landed (`autobuild/SPEC.md` section 6), and before S18.
- No pull request exists.

## Verified, and on what

- **On the merge of main `67c333883b`:** typecheck, lint and check exit 0; K1 `--gate` exit 0, 0 leaks (4,259 cases, 0 failed; tables 140 of 140, procedures 329 of 329, jobs 74 of 74). **Full verify on `934ba364be`: exit 0 in 4,828 s, 138,833 passed, 84 skipped** (only this hand-over changed after it).
- S06 with its review's repairs, before the merge: full verify exit 0 (the reviewer's run).
- **S01f on main `0f415bde3`: full verify exit 0 in 3,349 s, 114,847 passed;** K2 100 % (23,864 cases). K1 `--gate` on S01f (this also covers the merge of main): exit 0, 0 leaks (3979 cases, 0 failed; tenant tables covered 133 of 133; tenant procedures covered 316 of 316; tenant jobs covered 69 of 69).
- K1 `--gate` on S01e's code before the merge: exit 0, 0 leaks in 3,831 cases, all tables, procedures and jobs covered.
- **S03b with its review, on main `fccd63fb6` (merge `ea7626fc4`): full verify exit 0 in 3,216 s.** The builder's, before the review's repairs: exit 0 in 3,560 s, 110,942 tests. The review also read the merge by hand and looked at the trigger form in Chromium.
- `pnpm kpi:k1 --gate` on `ea7626fc4` (holds all rights code to S01d): exit 0 in 363 s, 0 leaks in 3,831 cases.
- S01d with three looks: full verify exit 0 in 3,016 s (before the merge); K2 100 %. S01b, S01c, S04: each a full verify exit 0.
- Not run on this branch: the browser suites (`test:e2e`), K6.

## Owed

- The rights reviews that ran on Opus at high instead of the stronger model: `autobuild/FABLE_OWED.md`, rows TUI04 (S01f is done).
- The browser suites at S10, S16 and S18.
- **For TUI05:** `workflows.check` does not say which fields are hidden from the person, so the list of names in a formula offers them all; the check refuses a hidden one when it is used. S03b's point "a name hidden there is not offered" is not met until that answer carries it. And `packages/ui/src/formula-editor/FormulaEditor.tsx` does not scroll the chosen suggestion into sight; `FormulaInput` does it from outside, other callers were not looked at.
- Decided by the chain session: the notice of S01e has no known place for a workspace's admin; when S01e finds none, S09b shows it with the workflow's problems.
- **Older gaps S01e's builder names, for the chain session:** an admin who cannot see a hidden field and only renames a workflow sees no problem in the editor and is refused at publish (S09b should show it); `upgrades.plan` does not return the workflow issues `upgrades.apply` refuses with.
- **Left open by the merge review:** TUI04merge3-F1 in `autobuild/FINDINGS.md` (low, the keeper's); hidden publish texts in the section Workflows are S09b's.
- **Left open by S01f, number and area only:** TUI04S01f-F1 (permissions of API keys and webhooks) in `autobuild/FINDINGS.md`: the notice is the guard; judging at use needs a design of its own. Whose: the chain session decides.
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
- **Next merge of main:** see above, or when the chain session asks.
  After it: the lines removed from main's side read for each conflicted file; `fingerprint` in `packages/server/test/isolation/world.ts` and `autobuild/ab.mjs` are main's, whole; typecheck, lint, check, `pnpm kpi:k1 --gate`, one full verify.
  With pull request 184 K1 refuses a platform or auth table with a tenant column that has no fingerprint entry (this track adds no table). `git diff origin/main HEAD --stat -- docs/research` must show nothing.
- **TUI01's shell** (`registerShellEntries`) is in main and in this branch.
- **Known chance case more:** packages/intake/test/plan-size.test.ts "50 tables of 500 columns ... cut in under 2 s", red by its milliseconds alone.
- **An agent stopped by the usage limit** keeps its context: look at the working tree for planted faults, then send it a message to go on. The five-hour window is the one that stops it.
- **The full verify** took 4,828 s on 25 December with main `67c333883b`; nothing runs beside it.
- **Browser proof** (orders 112 and 132): for the pull request GitHub's `e2e` on the head that holds main, plus the track's own specs run locally.
- **S02b keeps a copy** of about 25 lines of the draft checks of `workflows.check` in `packages/builder/src/workflow-editor/browser-check.ts`; `packages/server/test/workflows/browser-check.test.ts` compares both.
