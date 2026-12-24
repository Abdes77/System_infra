# TUI05 hand-over (24 December 2026, 08:30 UTC)

Track TUI05, part 59 (formulas, rules, saved views, AI help in the builder). Branch `claude/final-build-tui05` only. Read CLAUDE.md, autobuild/CHAIN.md ("A track session, step by step"), CHAIN_D.md, then this file. Plan: autobuild/plan.json (35 steps, order as listed), briefs autobuild/steps/, spec autobuild/SPEC.md. Chain session D: `session_01Mqro95Ett8VU4D2ZEMwCTN`.

## Where it stands
- Gated, reviewed and pushed: S00, S01, S04. S06 is next. Main cc4631227 is merged in.
- Built, independently reviewed, proven by one shared full verify (exit 0 in 2686 s, 84,209 tests, main cc4631227): S01, S04, **S06, S03**. S03 has its second independent review (the offline rule: a cleared field stays null; board order 256: accepted on that condition).
- Built and reviewed, full verify still owed: S01b (needs no review), S20, S05, S07, S08.
- In review when this was written: S23 (third review; permission step), S07b, S09, S10. S12: its builder adds the migration of stored assistant screens; not reviewed.
- Not begun: S11, S12b, S14, S15, S21, S22, S22b, S24, S25, S30, S31, S13, S16-S19, S26-S29.

## Where the unfinished work lies: autobuild/ahead/
`<step>.patch` = its local commits (built, each review) for `git am -3`; `<step>.open.patch` = uncommitted work of a running agent. Reports lie in the patches. `tools.tar.gz` = scripts and all notes (`todo-between-steps.md`: read it), newest briefs (`plan-draft`). `proof/` = the shared verify.
Order to apply: S06, design (a commit of its own, `docs/design` is on S03's protect list), S03, S23, S01b, S20, S05, S07, S08, S07b, S09, S10, S12. S01b must stand before S05 and S07.

## How to go on
1. `node autobuild/ab.mjs status`, `node autobuild/ab.mjs takeover`, `git fetch --unshallow origin` if shallow, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
2. Per step: `ab.mjs next` issues it; apply its patch to the working tree without committing (only its own `TUI05Sxx` lines in docs/DECISIONS.md), `pnpm install`, report with `Verify: exit 0 in <n> s`, proof files as `.tmp/<step>-{tree.json,verify.log,vitest.json}`, `node autobuild/ab.mjs gate --wait 540`; then its review report `autobuild/reports/<step>.review.md` after comparing the commit with the reviewed files; gate again.
3. Shared full verify (order 159): clean worktree, one commit per step, no two steps with a common file under packages/apps/tools/e2e: `node autobuild/steps/tui05-checks.mjs verify TUI05Sxx=<commit> ...`. Common files: S20/S06 (source.ts), S05/S03 (form-formula.test.tsx), S07/S05 (fields/index.ts, ComputedValue.tsx), S08/S01b/S09 (en.json).
4. In a worktree every heavy command goes through `node autobuild/steps/tui05-checks.mjs heavy bash autobuild/steps/tui05-iso.sh <name> <command>`; nothing runs beside a full verify.
5. No Fable; an owed look is a line in autobuild/FABLE_OWED.md (S23 has one).

## Rulings not yet built
- Early pull request = S00, S01, S04, S06 (TUI04 waits for it): `FormulaEditor` from `@erp/ui/formula-editor`; send the range to the chain session when S06 is gated: head, exit code and seconds, what it does not contain, "Deploy: nothing to deploy". autobuild/{ahead,handoff,plan.json,state.json,steps,SPEC.md} are the track's own files, not for main.
- S12, chain D's conditions (packages/server/src/assistant belongs to chain A): table of versions read unchanged in a new file; in screens.ts and screen-refs.ts only the lines that call it and `viewId` refused; no existing refusal changed, nothing renamed or moved; tests red first: a version 1 list reads exactly as before with the same rights; version 2 with `viewId` refused; unknown, future, negative, non-number, huge versions refused; a view never gives a column, filter or sort that the rights do not give (cases of autobuild/archive/TAS10/reports/TAS10S08.review.md); one line in docs/HOWTO.md; independent review that runs and plants faults. When closed: send the reviewed commit and the list of files.
- S30 takes form and detail from TUI09's commit 2588982a0 (`git checkout 2588982a0 -- <paths>`), formula default as the LAST source in `startingValues` of form/copy.ts only; the versions of form and detail stay. Until TUI09's repair is in the base, no money field is saved before `money.context` has answered (order 286).
- S13, S16-S19, S26 wait for TUI02's ConditionEditor (order 119): do not issue them before its commit is merged.
- Browser suite: 60 s of new time for the whole track (order 112); it runs on three GitHub machines, "not run whole locally" is allowed (orders 132, 139).
- No server code beyond what a screen proves missing, told to the chain session first.

## Owed to others
- Chain session: range of the early pull request; S12's commit; findings under "FINDINGS" in todo-between-steps.md (draft_rev after rollback, refused offline create cannot be corrected, flush after refusal, and more), to be written into autobuild/FINDINGS.md at closing.

## Traps
- Merge main only between two steps, with a merge commit, never rebase. After it, before any run: `git diff origin/main HEAD -- <conflicted files>` for lines removed from main (order 250); `fingerprint` in packages/server/test/isolation/world.ts is main's, whole (255); tools/contract-frozen.json and CONTRACT lines keep both sides. Main is now 640ee88df, not merged yet.
- The shared dialog right to left is repaired in 6517794421 (claude/final-build-tui01, pull request 199): take it unchanged or wait for main; never repair it here.
- `pnpm kpi:k1` only with `--gate`; `node tools/checks/report.mjs` red on `kpi:k1:selftest` was main's own. Rebuild erp_test in the main checkout before a full verify.
- Closing: CHAIN.md step 6: archive, remove autobuild/ahead and autobuild/handoff/TUI05, merge main, full verify, KPIs, pictures, pull request "Final build, TUI05: ...", message "ready"; then nothing until "at the head, merge main". Never merge your own pull request.
