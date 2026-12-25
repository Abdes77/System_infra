# TUI05 hand-over (24 December 2026, 08:30 UTC)

Track TUI05, part 59 (formulas, rules, saved views, AI help in the builder). Branch `claude/final-build-tui05` only. Read CLAUDE.md, autobuild/CHAIN.md ("A track session, step by step"), CHAIN_D.md, then this file. Plan: autobuild/plan.json (35 steps, order as listed), briefs autobuild/steps/, spec autobuild/SPEC.md. Chain session D: `session_01Mqro95Ett8VU4D2ZEMwCTN`.

## Where it stands (01:25 UTC, 25 December)
- Closed (gated, reviewed, pushed; 21 of 37): S00, S01, S04, S06, S03, S01b, S20, S05, S08, S10, S07, S09, S23, S07b, S12, S14, S12b, S11, S11b, S15, S21. The run is PAUSED. Main 3ba862cac and TUI09S01-S07 (a133c6562) are merged in.
- Built and reviewed: S11c, S22 (wt-W9, full verify V9 running), S22b (wt-V9, last two commits). In the build: S24 (wt-S24), S30 (wt-S30).
- Not begun: S25, S31, S13, S16-S19, S26-S29.
- Then: V10 (S22b), V11 (S24, S30); `kpi:k1 --gate` once S11c is in; S22, S22b, S24 share Builder.tsx, so each needs a verify of its own.

## Where the unfinished work lies: autobuild/ahead/
`<step>.patch` = its local commits (built, each review) for `git am -3`; made on main 6eb2b25d1 and later; `<step>.open.patch` = uncommitted work of a running agent. Reports lie in the patches. `tools.tar.gz` = scripts and all notes (`todo-between-steps.md`: read it), newest briefs (`plan-draft`). Order to apply: S01b, S20, S05, S08, S10, S07, S09, S23, S07b, S12.

## How to go on
1. `node autobuild/ab.mjs status`, `node autobuild/ab.mjs takeover`, `git fetch --unshallow origin` if shallow, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
2. Per step: `ab.mjs next` issues it; apply its patch to the working tree without committing (only its own `TUI05Sxx` lines in docs/DECISIONS.md), `pnpm install`, report with `Verify: exit 0 in <n> s`, proof files as `.tmp/<step>-{tree.json,verify.log,vitest.json}`, `node autobuild/ab.mjs gate --wait 540`; then its review report `autobuild/reports/<step>.review.md` after comparing the commit with the reviewed files; gate again.
3. Shared full verify (order 159): clean worktree, one commit per step, no two steps with a common file under packages/apps/tools/e2e: `node autobuild/steps/tui05-checks.mjs verify TUI05Sxx=<commit> ...`. Common files: S07/S05 (fields/index.ts, ComputedValue.tsx), S07b/S07 (fields/computed.ts), S09/S08 (schema-editor), S12/S07 (list), and en.json as said above.
4. In a worktree every heavy command goes through `node autobuild/steps/tui05-checks.mjs heavy bash autobuild/steps/tui05-iso.sh <name> <command>`; nothing runs beside a full verify.
5. No Fable; an owed look is a line in autobuild/FABLE_OWED.md (S23 has one).

## Rulings not yet built
- The early part (S00, S01, S04, S06) is in main (pull request 206, archive TUI05A) and merged back.
- S12, chain D's conditions (packages/server/src/assistant belongs to chain A): table of versions read unchanged in a new file; in screens.ts and screen-refs.ts only the lines that call it and `viewId` refused; no existing refusal changed, nothing renamed or moved; tests red first: a version 1 list reads exactly as before with the same rights; version 2 with `viewId` refused; unknown, future, negative, non-number, huge versions refused; a view never gives a column, filter or sort that the rights do not give (cases of autobuild/archive/TAS10/reports/TAS10S08.review.md); one line in docs/HOWTO.md; independent review that runs and plants faults. When closed: send the reviewed commit and the list of files.
- S30 builds on TUI09's a133c6562, merged for real (e07185711; TUI09S01 to S07). Its files are changed only at the calling lines (SPEC section 3); faults in them go to the chain session with file and line. If TUI09 changes something S30 calls, merge its next reviewed commit, never copy files.
- S13, S16-S19, S26 wait for TUI02's ConditionEditor (order 119): do not issue them before its commit is merged.
- Browser suite: 60 s of new time for the whole track (order 112); it runs on three GitHub machines, "not run whole locally" is allowed (orders 132, 139).
- No server code beyond what a screen proves missing, told to the chain session first.

## Owed to others
- Chain session: S12's reviewed commit and list of files; findings under "FINDINGS" in todo-between-steps.md (draft_rev after rollback, refused offline create cannot be corrected, flush after refusal, and more), to be written into autobuild/FINDINGS.md at closing.

## Traps
- Merge main only between two steps, with a merge commit, never rebase. After it, before any run: `git diff origin/main HEAD -- <conflicted files>` for lines removed from main (order 250); `fingerprint` in packages/server/test/isolation/world.ts is main's, whole (255); tools/contract-frozen.json and CONTRACT lines keep both sides.
- The shared dialog right to left is repaired in main; never repair it here.
- `pnpm kpi:k1` only with `--gate`; `node tools/checks/report.mjs` red on `kpi:k1:selftest` was main's own. Rebuild erp_test in the main checkout before a full verify.
- Closing: CHAIN.md step 6: archive, remove autobuild/ahead and autobuild/handoff/TUI05, merge main, full verify, KPIs, pictures, pull request "Final build, TUI05: ...", message "ready"; then nothing until "at the head, merge main". Never merge your own pull request.
- TUI02's condition editor (for S13, S16 to S19, S26): merge the commit the chain session names (chain E adds the two repairs asked on 25 Dec 00:25), not 82f69065b. The resolution of the second try: `autobuild/ahead/tui02-join.patch` (against 82f69065b: ExprEditor = TUI02's + our prop `omit`; seed, e2e/README), en.json and ar-XB.json key by key three-way, PLAN_REVIEW/SPEC/plan/state = ours.
- What a133c6562 brings, and why it is safe in main before TUI09: no procedure, no migration, no feature key, no plan change. Block `timeline`: feature `records.comments`, off unless granted, whole in itself. `useRecordHistory` (hook): only with `records.history` (off unless granted), no block calls it. Detail `showDelete`, list `createLabel`, form `copyFrom`, tabs `feature`: optional settings, absent = as before; delete asks the update/delete right of the record type and the server decides. Whole, without a key of their own: the look of detail, form and tabs, the calendar at phone width (block behind `calendar.view`), the form's guard on currency.
