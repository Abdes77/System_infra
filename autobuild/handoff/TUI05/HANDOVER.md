# TUI05 hand-over

**Chain F builds this track** (session_016RdqYjbC8paE51AJYa3d73, branch claude/final-build-tui05-f, board 851); chain D stopped at TUI05S13.

Part 59 (formulas, rules, saved views, AI help in the builder). Branch `claude/final-build-tui05` only. Read CLAUDE.md, autobuild/CHAIN.md ("A track session, step by step"), CHAIN_D.md, then this file; notes and all findings: `NOTES.md` beside it. Plan: autobuild/plan.json (37 steps, order as there), SPEC: autobuild/SPEC.md, briefs: autobuild/steps/TUI05S*.md.

## Where it stands (11:00 UTC, 25 December, chain F)
- 14:10 UTC: 30 of 35 closed (S31 and S16 too, full verify exit 0 with 117,522 tests). `ab.mjs` is paused between two steps.
- 20:45 UTC, 25 December: PAUSED for the account's weekly limit; goes on from Thursday 31 December 13:00 UTC with the check-in.
- Done: main 55ff2d86d (TUI06, TUI01) merged and reviewed. S19, S26, S27, S29 built and independently reviewed (repairs in), one commit each ("local only: <step>") in autobuild/ahead/joined.bundle: `git fetch autobuild/ahead/joined.bundle HEAD` on this branch. Nothing is unreviewed except one line of the orchestrator in e2e/a11y/formulas.spec.ts (`goHome`: waits for the landing page; 10 of 10 runs green).
- Ran on that tree: typecheck, lint, check 0; 12,115 unit tests of the touched packages; the four own browser suites; K6 met (347.67 kB, 90.1 ms). Browser time: 58.1 s by the lines of the steps, 69.0 s measured together on 25 December (S19's review says why): S28 records both.
- Running at the pause: shared full verify "V14" (scripts/verify-and-close.sh), which gates and pushes the four steps by itself when green.

- 22:15 UTC: V14 was green (exit 0 in 5,244 s, 135,472 tests), but S19's gate was red: its new assertion on the last column of the preview needs the repair that lies in S27. The bundle now holds the same four steps without that assertion (S19 and S26 each green alone); it goes back in its own commit after S27's gate: `git apply autobuild/handoff/TUI05/last-column-assertion.patch`, run e2e/a11y/views.spec.ts. The full verify of that set is named V15 (worktree wt-V15); read "V15" for "V14" below.

- 23:40 UTC: V15 ended red (exit 1 in 5,073 s): 1 failed, 135,471 passed. The one: packages/server/test/sites/door/counters.test.ts, "has its part once in a window of the site, also when its counter began in the window before". It is main's (TWS18), no step here touches it, and it was green in V14 on the same product code; it depends on where a time window begins (guess, not looked into). Not excused and not a listed known red. PAUSED here until Thursday 31 December 13:00 UTC; `ab.mjs` is paused, nothing runs.
- First after the pause: read that test and run it alone some times; if it is a flaw of the test or of main, write it down with a number for its owner (mend it only if it stops us, and have that reviewed); then the full verify again on the same set (V16).

- 29 December, 12:45 UTC: CHAIN A goes on (branch claude/final-build-tui05-f-a, session_016VpDmotXeQhLi7VVwur6Sx; the pause is over). Main 5067f0a71 is merged first, in a worktree of the scratchpad, with the four steps of joined.bundle picked onto it; then a review of the merge, one full verify, the four gates, S28, the closing. A new container starts that merge again from this commit unless a later line here names a bundle.

- 29 December: the merge of 5067f0a71 and the four steps on it are in autobuild/ahead/joined.bundle (HEAD; old bundle is replaced), reviewed; the merge itself is on this branch, the four steps are the bundle. Runs: full verify V16 (scripts/verify-and-close.sh V16 wt-m S19= S26= S27= S29=), then the gates by itself.

- 29 December, 17:50 UTC: 34 of 35 closed on V16 (exit 0 in 8,073 s, 145,692 tests). The last-column assertion is in, its spec green. Now: merge of the newest main before S28, reviewed, so that S28's one full verify is also the closing's. Then S28, closing.

- 29 December, 22:20 UTC: S28's readings and report are in S28-open.patch beside this file (`git apply`), not gated. First full verify red on three tests of main's (time limits, see the report), second one runs since 22:14 (this machine: about 2 h 35 min; do not let door/counters.test.ts, about 70 minutes in, fall between 22:30 and 23:00 UTC). The track's own navigation bound (99.5 ms) is NOT MET and `tui05-checks.mjs` is not to be changed (chain A): S28 is blocked with the figures (`ab.mjs block`), then closing by CHAIN.md step 7; whether it lands so is the coordinator's. BLANK_PAGE.md: a fault of main's service worker, reported to chain A.

### Next step
1. `git fetch`, `git log`, `node autobuild/ab.mjs status`. 34 of 35 done: V14 went through, go to 3. Still 30: go to 2. In between: go on with the first step not closed.
2. If the scratchpad is alive, read V14.log there (red: mend, run again). If the container is new: fetch the bundle, worktree `wt-V14` at its HEAD in the scratchpad, copy scripts/ into the scratchpad (their paths name it), `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, then `verify-and-close.sh V14 wt-V14 S19=<commit> S26=<commit> S27=<commit> S29=<commit>`.
3. S28 (acceptance, sonnet; review opus) by its brief. Then the closing: see "For the closing" and CHAIN.md step 6. origin/main has moved far past 55ff2d86d: that merge is made at the closing, needs its own entry in MERGED_KB, and a review.
Open findings: F1, F2, F3 (others lie in NOTES.md without a number and go into autobuild/FINDINGS.md at the closing).

## Where the unfinished work lies: autobuild/ahead/
See its README. The scripts of chain D's session are in the tools.tar.gz of commit 85ebd97cd.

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
