# TUI05 hand-over

**WAKE RULE (chain D, 25 Dec 05:19 UTC). First wake after a stop of more than two hours, BEFORE ANY WORK:** (1) `git fetch origin`; `node autobuild/coord.mjs board`; `node autobuild/coord.mjs orders --chain d`. (2) If the track is claimed by another chain, or this branch or a copy of it (name ending -b, -e, -f) holds commits that are not yours: do nothing, change nothing, push nothing; send the chain session two lines (what you saw) and wait. (3) Only if the track is still chain D's and the branch is as you left it: go on from here, first merging main (8bd90d915 or later; chain D's bundle is in it) between two steps.

Part 59 (formulas, rules, saved views, AI help in the builder). Branch `claude/final-build-tui05` only. Read CLAUDE.md, autobuild/CHAIN.md ("A track session, step by step"), CHAIN_D.md, then this file; notes and all findings: `NOTES.md` beside it. Plan: autobuild/plan.json (37 steps, order as there), SPEC: autobuild/SPEC.md, briefs: autobuild/steps/TUI05S*.md.

## Where it stands (08:23 UTC, 25 December; chain F takes over on a copy, board 826)
- Closed (gated, reviewed, pushed; 26 of 37): S00 S01 S04 S06 S03 S01b S20 S05 S08 S10 S07 S09 S23 S07b S12 S14 S12b S11 S11b S15 S21 S11c S22 S22b S24 S30. `ab.mjs` is PAUSED between two steps ("merge of main"): `ab.mjs resume` first.
- In the branch as merges: main 9d38f8b31 (f77cb9a3d; K1 --gate 0 leaks in 3,953 cases); TUI02S01 to S04b (162a21b79, merge 5b1a18792); TUI09S01 to S07 (a133c6562). Both of today's merges independently reviewed: sound (autobuild/reports/TUI05-merges.review.md); typecheck, lint, check 0; 10,704 tests of the touched packages and 16 browser tests green. A full verify on the merges has NOT run yet: it comes with S25.
- Built ahead, not gated, in autobuild/ahead (`git am -3` in this order on the branch): S25.patch (built; in review: S25.open.patch = the reviewer's work so far; its own review report may be missing), S13.patch (built AND reviewed, good), S16.patch/S16.open.patch (HALF BUILT, on top of S13; report file says how far). Then ONE shared full verify for S25 and S13 and the gates (verify-and-close.sh in tools.tar.gz). Last full verify: exit 0, 98,217 passed (S24 and S30), before the merges of main and TUI02: on those only 10,704 near tests, 16 browser tests, types, lint, check and K1.
- Not begun: S31, S17, S18, S19, S26, S27, S29, S28 (in this order, S16 after S31).
- Next three things: (1) finish the review of S25 (still() of e2e/a11y/state.ts must never hang), verify S25 and S13 together, gate; (2) S31; (3) S16 finished and reviewed, then verify S31 and S16 together.
- K1 for S11b and S11c is measured (25 Dec, exit 0, 0 leaks in 3,831 cases; docs/KPI_LOG.md); again at the closing.

## Where the unfinished work lies: autobuild/ahead/
`<step>.patch` = its commits (built, then review) for `git am -3` in the order of the plan, on the branch as it is; `<step>.open.patch` = uncommitted work of a running agent (`git apply -3` after the .patch). Reports and DECISIONS lines lie in the patches. `tools.tar.gz` = the scripts of the session.

## How to go on
1. `node autobuild/ab.mjs status`, `takeover`, `git fetch --unshallow origin` if shallow, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, `ab.mjs resume`.
2. Per step: `ab.mjs next` issues it; apply its patch to the working tree without committing (of docs/DECISIONS.md only its own `TUI05Sxx` lines), report with `Verify: exit 0 in <n> s`, proof files as `.tmp/<step>-{tree.json,verify.log,vitest.json}`, `ab.mjs gate --wait 540`; then the review report `autobuild/reports/<step>.review.md` after comparing the commit with the reviewed files; gate again. Run no other git command in the main checkout while a gate runs.
3. Shared full verify (about 55 min): clean worktree, one commit per step, no two steps with a common file under packages/apps/tools/e2e: `node autobuild/steps/tui05-checks.mjs verify TUI05Sxx=<commit> ...`. Builder.tsx is shared by S22, S22b, S24.
4. In a worktree every heavy command goes through `node autobuild/steps/tui05-checks.mjs heavy bash autobuild/steps/tui05-iso.sh <name> <command>`; nothing runs beside a full verify.
5. Every review is by an agent that did not see the work and that runs and plants faults. No Fable: an owed look is a row in autobuild/FABLE_OWED.md.

## Merges of other tracks' work, and their conditions
- TUI09 a133c6562 (allowed 25 Dec): none of its files is changed but at the calling lines of SPEC section 3 and the formula default in form/copy.ts; faults in them go to chain D with file and line; its later fixes come by merging its next reviewed commit, never by copying. S30's reviewer reads the merge. The pull request says "brings TUI09S01 to S07, commit a133c6562, chain D's own track, unchanged".
- What it brings, safe in main before TUI09: no procedure, migration, feature key or plan change. Block `timeline` behind `records.comments` (off), whole. `useRecordHistory` only with `records.history` (off), no block calls it. Detail `showDelete`, list `createLabel`, form `copyFrom`, tabs `feature`: optional, absent = as before. Whole without a key: look of detail, form, tabs; calendar at phone width; the form's currency guard.
- TUI02's condition editor (162a21b7979d9943cae653fd6a55cee951a8cb95 of claude/final-build-tui02-e, order 668) is merged: none of its files is changed but at the joins; faults in them go to chain D with file and line; it is named in the pull request; whichever of TUI02 and TUI05 reaches main second joins by hand. `user.portalRecord` is offered only on reference fields and the record's own id, with "is" and "is one of", never "is not".
- Chain F (branch claude/chain-f-repairs-1) brings our `draftPolicy` to main itself: at the merge of main it must come out as ONE function, in packages/server/src/workflows/draft-policy.ts, read by a reviewer. Its name, arguments and meaning do not change without asking chain D.
- Order 483: whichever of TUI05 and TUI06 reaches main second joins screen-refs.ts, screens.test.ts and every-block.json by hand, regenerates block-catalogue.json (`pnpm ai:catalogue`) and has the join reviewed.

- OWED, first repair (TUI05-F4, NOTES.md): A HIDDEN FIELD'S NAME CAN REACH THE FORMULA EDITOR'S SUGGESTION LIST, from `builder.draftGet` through packages/builder/src/formulas/names.ts:52 (recorded residual, THREAT_MODEL.md:147; no value). Offer only what `config.resolved` gives the person.
- OWED (TUI05-F5): packages/ui/src/formula-editor/FormulaEditor.tsx scrolls the chosen suggestion into sight itself; look at its three callers.

## Traps
- Merge main only between two steps, with a merge commit, never rebase; afterwards look for lines removed from main (order 250); `fingerprint` in packages/server/test/isolation/world.ts is main's, whole (255); tools/contract-frozen.json and CONTRACT lines keep both sides.
- Browser: 60 s of new time for the whole track (order 112): S11 27, S25 8, S31 7, S19 12, S26 6. "Not run whole locally" is allowed (132, 139).
- `pnpm kpi:k1` only with `--gate`. Red under load, green alone: apps/client/test/page-data-builder.test.tsx, packages/records/test/rollup/store-answer.test.ts ('memory-separate').
- packages/runtime/src/data/timeline.ts must keep main's `OwnCache` and `maySend` AND TUI09's `readAfterRefusal` at every merge of main. On 25 Dec 04:34 ours held all three and was byte-identical to TUI09's 4c25823ab; so nothing to take, only not to lose.
- No server code beyond what a screen proves missing, told to chain D first. No money field is saved before `money.context` has answered (order 286; TUI09's guard is in).

## For the closing (CHAIN.md step 6)
- Deploy line: nothing to deploy beyond the build; no migration, no new variable; block versions of list, board, chart and figure are 2, so `MIN_CLIENT_BUILD` goes to the new build's id at release (RUNBOOK; HUMAN_TODO item `5.TUI05-1`, written by S29). The features `records.formulas`, `views.core`, `ai.builder` stay off. HUMAN_TODO also: the time limit of the hosted function before `ai.builder` goes into a plan (SPEC C7).
- FINDINGS of NOTES.md go into autobuild/FINDINGS.md (F1 to F3 are there). Archive, remove autobuild/ahead and autobuild/handoff/TUI05 (never TUI09's files), merge main, full verify, KPIs, pictures, pull request "Final build, TUI05: ...", message "ready"; then nothing until "at the head, merge main". Never merge your own pull request.
- What the merge of TUI02 cost: conflicts in ARCHITECTURE, e2e/README, e2e/pictures.ts (both sides made a file of this name: main's stays, TUI02's is now e2e/flow-picture.ts), form/Component.tsx, FieldInput, FieldValue, hooks.ts, ExprEditor.tsx, both catalogs, RuntimeDataProvider, persist.test.ts, tools/seed/index.mjs. Whoever brings TUI02 to main second meets the same.
