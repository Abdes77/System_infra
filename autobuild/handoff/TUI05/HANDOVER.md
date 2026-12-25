# TUI05 hand-over

Part 59 (formulas, rules, saved views, AI help in the builder). Branch `claude/final-build-tui05` only. Read CLAUDE.md, autobuild/CHAIN.md ("A track session, step by step"), CHAIN_D.md, then this file; notes and all findings: `NOTES.md` beside it. Plan: autobuild/plan.json (37 steps, order as there), SPEC: autobuild/SPEC.md, briefs: autobuild/steps/TUI05S*.md.

## Where it stands (02:50 UTC, 25 December)
- Closed (gated, reviewed, pushed; 23 of 37): S00 S01 S04 S06 S03 S01b S20 S05 S08 S10 S07 S09 S23 S07b S12 S14 S12b S11 S11b S15 S21 S11c S22. `ab.mjs` is PAUSED between two steps ("merge of main"): `ab.mjs resume` first.
- In the branch as merges: main 3ba862cac; TUI09S01 to S07 (a133c6562).
- Built and reviewed, not gated: S22b (full verify V10 running since 02:47).
- Built, in review: S24 (S24.patch, on top of S22b). Half built: S30 (form and detail; its code and tests stand, being run).
- Not begun: S25, S31, S13, S16, S17, S18, S19, S26, S27, S29, S28 (in this order).
- Next three things: (1) gate S22b; (2) verify and gate S24 together with S30 (no common file); (3) K1 (next line), then S25.
- After S11c: `pnpm kpi:k1 --gate` once for S11b and S11c together (owed to the chain; alone on the machine, exit 0).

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
- TUI02's condition editor, needed by S13, S16 to S19, S26: NOT merged. Two repairs were asked of chain E (order 543): `legalEntity` and `user.portalRecord` in the editor's cases and `roleVariables`; labels in condition/ConditionLines.tsx for the three selects, the value and the cross. Merge the commit it names. If chain D says there is none (about 03:30 UTC, 25 Dec), merge 82f69065be8479413f7573a308425b0f1f5354dd and write exactly these two repairs here, independently reviewed; chain E takes them from us. The solved conflicts: `autobuild/ahead/tui02-join.patch` (ExprEditor = TUI02's + our prop `omit`; seed; e2e/README), locales key by key, autobuild files = ours. The pull request names it ("brings TUI02S01 to S03").
- Chain F (branch claude/chain-f-repairs-1) brings our `draftPolicy` to main itself: at the merge of main it must come out as ONE function, in packages/server/src/workflows/draft-policy.ts, read by a reviewer. Its name, arguments and meaning do not change without asking chain D.
- Order 483: whichever of TUI05 and TUI06 reaches main second joins screen-refs.ts, screens.test.ts and every-block.json by hand, regenerates block-catalogue.json (`pnpm ai:catalogue`) and has the join reviewed.

## Traps
- Merge main only between two steps, with a merge commit, never rebase; afterwards look for lines removed from main (order 250); `fingerprint` in packages/server/test/isolation/world.ts is main's, whole (255); tools/contract-frozen.json and CONTRACT lines keep both sides.
- Browser: 60 s of new time for the whole track (order 112): S11 27, S25 8, S31 7, S19 12, S26 6. "Not run whole locally" is allowed (132, 139).
- `pnpm kpi:k1` only with `--gate`. Red under load, green alone: apps/client/test/page-data-builder.test.tsx, packages/records/test/rollup/store-answer.test.ts ('memory-separate').
- No server code beyond what a screen proves missing, told to chain D first. No money field is saved before `money.context` has answered (order 286; TUI09's guard is in).

## For the closing (CHAIN.md step 6)
- Deploy line: nothing to deploy beyond the build; no migration, no new variable; block versions of list, board, chart and figure are 2, so `MIN_CLIENT_BUILD` goes to the new build's id at release (RUNBOOK; HUMAN_TODO item `5.TUI05-1`, written by S29). The features `records.formulas`, `views.core`, `ai.builder` stay off. HUMAN_TODO also: the time limit of the hosted function before `ai.builder` goes into a plan (SPEC C7).
- FINDINGS of NOTES.md go into autobuild/FINDINGS.md (F1 to F3 are there). Archive, remove autobuild/ahead and autobuild/handoff/TUI05 (never TUI09's files), merge main, full verify, KPIs, pictures, pull request "Final build, TUI05: ...", message "ready"; then nothing until "at the head, merge main". Never merge your own pull request.
