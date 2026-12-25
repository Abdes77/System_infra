# Hand-over of track TUI04, renewed 25 December 2026, 15:06 UTC (chain E); PARKED

**The chain session of chain E is `session_01LiNex3EWvEKm6pVDSwp3dq`** (board line 888); reports go there.

**WAKE RULE. For the session of chain E that runs this track, at a wake after a stop of more than two hours, BEFORE ANY WORK:**
1. `git fetch origin`; `node autobuild/coord.mjs board`; `node autobuild/coord.mjs orders --chain e` (the tool reads the board again since main was merged).
2. The track is claimed by another chain, or a copy of this branch holds commits that are not yours: do nothing, push nothing; send the chain session two lines and wait.
3. Else go on from here. **Before Thursday 31 December 21:00 UTC the account is empty: a check-in before that starts nothing** and answers with one line.

Branch: `claude/final-build-tui04-d-e` (chain E; pushed to by nobody else). Chain D's `claude/final-build-tui04-d` and the older `claude/final-build-tui04` stay untouched. How far: `node autobuild/ab.mjs status`.
Whoever takes over needs only this branch and this file. The board's order 808 gave the track to chain E.

## Where the track is

- **Closed and reviewed (12 of 28):** S01, S02a, S02b, S03, S01b, S01c, S04, S01d, S03b, S01e, S01f, S05.
- **S01e's review** (did not see the work): no fault in the product; it added tests for three behaviours nothing tested. Full verify exit 0 in 2,861 s.
- **S01f** (finding TUI04S01e-R1, permissions, low, given to this track by the chain session): the notice of S01e also covers API keys and outgoing webhooks. Its review ran on Opus at high (orders 871 and 872; 27 planted faults, all red, no fault in the code); **the reading on the stronger model is owed, `autobuild/FABLE_OWED.md`, after the reset.** Two points of the review (permissions, low): TUI04S01f-R1 accepted for a notice, not built; TUI04S01f-R2 goes to the keeper. The chain session has the steps.
- **S05** (the step tree): its review repaired seven problems; full verify after them exit 0 in 3,827 s. Left for S10: a refused tree change shows its alert twice, above the page and in the tree.
- **Under way: S06** (step forms: condition, create, change, wait): **built, its gate passed (`4c84d5507`, full verify exit 0 in 3,081 s), NOT reviewed, not closed.** The run is paused, nothing is half done in the tree, no agent was started on the review.
  **To go on:** `ab.mjs resume` (another session: `takeover --lean` first), then `next`: it prints the review (Opus, high, by an agent that did not see the work; it is no rights change). It has forms: section 6 of the spec, "A step with a form", holds.
  The proof of the full verify lies in `S06-verify/` beside this file; in a new container unpack it before the gate: `mkdir -p .tmp; for f in autobuild/handoff/TUI04/S06-verify/*.gz; do gunzip -c $f > .tmp/$(basename $f .gz); done`. It holds as long as the review changes no product file. Delete the folder when S06 is closed.
- **Owed on the stronger model after the reset:** S01f's review (permissions; row in `autobuild/FABLE_OWED.md`), while the account's usage of it is under 70 %.
- **Check-in:** `trig_016hsgu8Tocrxtq9c1aud37G` is switched off; the session switches it on again when it goes on. One single wake is set for 31 December, 21:35 UTC.
- **After it:** S07, S08 (step forms), S09a. No pull request exists.
- **Main `0f415bde3` is merged** (25 December, 09:12 UTC, `fea51e838`): conflicts only in shared lists and documents, both sides kept; typecheck, lint and check exit 0 on it. Order 705 asked nothing here: this track has no list sorted by a time.

## Verified, and on what

- **S01f on main `0f415bde3`: full verify exit 0 in 3,349 s, 114,847 passed;** K2 100 % (23,864 cases). K1 `--gate` on S01f (this also covers the merge of main): exit 0, 0 leaks (3979 cases, 0 failed; tenant tables covered 133 of 133; tenant procedures covered 316 of 316; tenant jobs covered 69 of 69).
- K1 `--gate` on S01e's code before the merge: exit 0, 0 leaks in 3,831 cases, all tables, procedures and jobs covered.
- **S03b with its review, on main `fccd63fb6` (merge `ea7626fc4`): full verify exit 0 in 3,216 s.** The builder's, before the review's repairs: exit 0 in 3,560 s, 110,942 tests. The review also read the merge by hand and looked at the trigger form in Chromium.
- `pnpm kpi:k1 --gate` on `ea7626fc4` (holds all rights code to S01d): exit 0 in 363 s, 0 leaks in 3,831 cases.
- S01d with three looks: full verify exit 0 in 3,016 s (before the merge); K2 100 %. S01b, S01c, S04: each a full verify exit 0.
- Not run on this branch: the browser suites (`test:e2e`), K6.

## Owed

- The rights reviews that ran on Opus at high instead of the stronger model: `autobuild/FABLE_OWED.md`, rows TUI04.
- The browser suites at S10, S16 and S18.
- **For TUI05:** `workflows.check` does not say which fields are hidden from the person, so the list of names in a formula offers them all; the check refuses a hidden one when it is used. S03b's point "a name hidden there is not offered" is not met until that answer carries it. And `packages/ui/src/formula-editor/FormulaEditor.tsx` does not scroll the chosen suggestion into sight; `FormulaInput` does it from outside, other callers were not looked at.
- Decided by the chain session: the notice of S01e has no known place for a workspace's admin; when S01e finds none, S09b shows it with the workflow's problems.
- **Older gaps S01e's builder names, for the chain session:** an admin who cannot see a hidden field and only renames a workflow sees no problem in the editor and is refused at publish (S09b should show it); `upgrades.plan` does not return the workflow issues `upgrades.apply` refuses with.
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
- **Next merge of main: right before S15,** or when the chain session asks.
  After it: the lines removed from main's side read for each conflicted file; `fingerprint` in `packages/server/test/isolation/world.ts` and `autobuild/ab.mjs` are main's, whole; typecheck, lint, check, `pnpm kpi:k1 --gate`, one full verify.
  With pull request 184 K1 refuses a platform or auth table with a tenant column that has no fingerprint entry (this track adds no table). `git diff origin/main HEAD --stat -- docs/research` must show nothing.
- **TUI01's shell** (`registerShellEntries`) comes from chain C; the chain session says when its part A is in main.
- **Known chance case more:** packages/intake/test/plan-size.test.ts "50 tables of 500 columns ... cut in under 2 s", red by its milliseconds alone.
- **An agent stopped by the usage limit** keeps its context: look at the working tree for planted faults, then send it a message to go on. The five-hour window is the one that stops it.
- **The full verify** takes 3,000 to 3,200 s now; nothing runs beside it.
- **Browser proof** (orders 112 and 132): for the pull request GitHub's `e2e` on the head that holds main, plus the track's own specs run locally.
- **S02b keeps a copy** of about 25 lines of the draft checks of `workflows.check` in `packages/builder/src/workflow-editor/browser-check.ts`; `packages/server/test/workflows/browser-check.test.ts` compares both.
