# TUI09: hand-over

**SINCE 29 DECEMBER 2026: chain A, on `claude/final-build-tui09-e-a` (order 995). The pause and every "chain E" and "31 December" below are over. Now: main 5067f0a71 is merged first, then S10 is closed with one full verify that covers both.**

**29 Dec, 13:00 UTC: main is merged (58f82b9d2) and its review done. `S10-review.patch` now holds both reviews, to apply on that merge; "To close S10" goes on at its point 4, one full verify is owed.**

**WHO BUILDS IT.** Since 25 December 2026, 06:42 UTC (board orders 808, 817): chain E, on the copy `claude/final-build-tui09-e`, started from b2ef249f4. Chain D's branch `claude/final-build-tui09` is left as it was; nothing is pushed there. Reports go to chain E's chain session, `session_01LiNex3EWvEKm6pVDSwp3dq` (board line 888; not the one in `autobuild/CHAIN_E.md`), which opens the pull request and merges.

**THE WAKE RULE.** At the first wake after a stop of more than two hours, before any work: `git fetch origin`; `node autobuild/coord.mjs board`. The track is claimed by another chain, or this branch holds commits that are not this session's: change nothing, push nothing, send the chain session two lines. Else go on from here. Parked on 25 December, 15:05 UTC, by the chain session (board line 916) until the reset on 31 December 21:00 UTC. The check-in `trig_01Ju5vx2nm4BAMSSpjaw8LFx` does not run hourly while parked; it fires once, on 31 December at 21:20 UTC. After that set it back to `43 * * * *`.

Track TUI09 (part 59: timeline, interactions, quotes, calendar for sales people). Branch `claude/final-build-tui09-e`, first cut from main 507155d4. Written again at every closed step. Read first: `autobuild/specs/TUI09/ORDERS.md` (the full orders and every later ruling), then `autobuild/CHAIN.md` "A track session, step by step".

## Where it stands (25 December 2026)

- Closed, reviewed, pushed: S01 form look, S02 detail look, S03 `copyFrom`/`createLabel`, S04 detail delete and tab feature (2588982a0, given to TUI02, TUI05, TUI06), S05 calendar look (654461f2c), S05a calendar on a phone (ab69fe82d), S05b money in the form's save (7730be662, sent to the chain session).
- Closed after that: S06a (878c80dbe): `useRecordHistory` and three entries in main's `SCREEN_REFS`; full verify exit 0 with 90,529 tests, so the merge is covered.
- S07 timeline, reading (a133c6562). Its last full verify is NOT green: exit 1, the one red is the known one of TS9B-16-1 (see Traps).
- S08 composer and mentions (7ad53a36a): last full verify exit 1, only the known red (see Traps); the builder's run of it, exit 0, covers the merge of b069e2035.
- S09 reply, edit, delete (bcd294b67): the review's full verify exit 0, 97,167 tests.
- Main d4c2ca2bc is merged after S09 (4c25823ab): typecheck, lint, check and 4,569 tests of blocks, runtime, config and the assistant pass. By hand: `runtime/src/data/timeline.ts` keeps main's `OwnCache`/`maySend` and our `readAfterRefusal`. A full verify of it ran from 04:35 UTC; its result is in `verify-merge.txt` beside this file. No such file, or no `RESULT` line: it is owed, or comes with S10's.
- That verify ended with exit 0 (111,116 tests).
- Main 9d38f8b31 is merged on top (cd3ace447, 25 December, by chain E; eight files, each two additions side by side): typecheck, lint, check, frozen and e2e-gate reviewed pass; blocks, runtime, builder, assistant and `tools/ai` tests pass (two files were red by time beside the static checks, green alone: `runtime/test/inbox/conversation-timeline.test.tsx`, `server/test/assistant-files/pictures.test.ts`). Its full verify comes with S10's.
- S10 IS BUILT, NOT CLOSED: 11 of 21 steps are closed. The builder's work is d6a32bc0c (gate passed, full verify exit 0 in 4,408 s, 114,375 tests). The independent review (Opus, high) is done and changed code: three faults repaired, each with a test (records of a source refused later stayed on the screen; the title and the pointing field offered fields that do not work). These changes are NOT in the branch's code: they are `S10-review.patch` beside this file, which holds the report too (`S10-review.md` is a copy to read).
- What S10 still owes: ONE full verify that ends with exit 0 on the reviewed code. The review's two whole runs were exit 1 (3 failed; then 1 failed, 114,378 passed), only by the 200 ms limits of `packages/ads-text/test/hardening.test.ts`; its other run was stopped, already red. Main has the repair of that package's speed (pull request 224, merge 8a8fd3a7b); this branch does not. Never raise the limit or add the file to `KNOWN`.

### To close S10, in this order

1. `git log origin/claude/final-build-tui09-e` and the board (wake rule). New session: `node autobuild/ab.mjs takeover --lean`, `watchdog <id>`.
2. Merge main. 8a8fd3a7b merges WITHOUT a conflict (tried 25 December) and is enough for this verify. The newest main (495fd1887) conflicts in eleven files, among them `blocks/list/{Component.tsx,settings.ts}`, `fields/FieldValue.tsx`, `assistant/screen-refs.ts` and its fixture and test: that merge is a piece of work of its own, with an independent review; do it between S10 and S11.
3. `git apply autobuild/handoff/TUI09/S10-review.patch` (checked against d6a32bc0c). `pnpm install`, `pnpm db:migrate`.
4. `node autobuild/ab.mjs resume`; `next` prints the review of S10 again: do not start that agent, its work is the patch.
5. Rebuild `erp_test` (gate note of the brief), then `node autobuild/steps/tui09-checks.mjs start TUI09S10 review-verify` and `wait`. It takes 73 to 80 minutes on this machine, with nothing beside it. Exit 0: write the `Verify:` line into `autobuild/reports/TUI09S10.review.md` in place of the red one, with a sentence on what was merged.
6. `node autobuild/ab.mjs gate --wait 540`. Not tried: how the gate takes a merge of main and this hand-over commit in the middle of a review.
7. S10 closed: delete `S10-review.patch` and `S10-review.md`, report, merge the newest main, then S11.

- `node autobuild/ab.mjs status` and `autobuild/plan.json` say the rest; briefs in `autobuild/steps/TUI09S*.md`, reports in `autobuild/reports/`.

## What comes next, in order

1. S10 (close it, see above), S11 gallery page and browser journey of the timeline, S12 `print.button`, S13 to S15 CRM, S16 journeys, S17 harden, S18 acceptance, S19 documents.
2. Close: archive to `autobuild/archive/TUI09/`, delete `autobuild/specs/TUI09/`, merge main, checks, pull request "Final build, TUI09: ...", "ready" to the chain session, wait for "at the head, merge main".

## Rulings not built yet

- S12: take TUI10's commits 390a0ad54 and e6914b700 for the `print` block; build none.
- S17: `packages/print/src/walk.ts` still prints a tab whose `feature` is off (our own gap from S04); repair it there.
- At TUI06's merge one test of `packages/blocks/test/form/money.test.tsx` ("asks again for an amount refused in the guessed currency ...") must expect 12505 KWD to be saved; the form needs no change.
- S10 to S16: the review of S09 left all "Reply" buttons with one accessible name, and no browser suite has run the composer, the editor or the delete question yet: S11's journey.
- S11, S16: browser tests of this track take at most 60 s together (timeline 15, calendar-phone 5, CRM 40).
- Orders 132/139: a whole local `test:e2e` may not be possible; look at what main says before S17; else the proof is GitHub's `e2e` plus our own specs, reported as "not run whole locally".
- At closing, only if TUI01's part A is in main: buttons of form and detail move to MainAction/PageAction.
- TUI10 S06c (`claude/final-build-tui10-d`) also changes the "Edit" and "New record" conditions in detail and list; TUI05 (5b1382a36) also adds to `screen-refs.ts`. Who lands second joins by hand and runs both tracks' tests.
- Node ids of this track: pages 003019-003039, menu 00400c-004039, nodes 501900-503999 (prefix 0190f200-0000-7000-8000-000000). Reserved by others: TUI17 pages 003040-49, menu 004040-49, nodes 504000-999; TUI01 page 003050, menu 004050, nodes 505000-99.

## Owed to other tracks

- At closing: one line in `autobuild/FABLE_OWED.md` for S06a (review of what the assistant may write, done on Opus at high).
- Calendar findings of order 274 (a source nobody may read; a phone that scrolls sideways): S05a repaired the phone. The hidden source is confirmed and OPEN, and not ours to build (ruling of 24 Dec: do not touch `packages/config/src/resolve.ts` or `solo-settings.ts`): it is one row, `calendar: { needed: 'sources', tied: [] }`, in TUI10's `packages/config/src/setting-ties.ts` (TUI10S03 on `claude/final-build-tui10`; the rows are closed in 8d35c67cd on `claude/final-build-tui10-d`; never cherry-pick, it comes with main); the same for list `columns`, detail `sections`, form `sections`. To test once it is in main: a member for whom the calendar's only source is hidden gets no block and no box "settings could not be upgraded"; as the page's root, page and menu item go and the home page passes it over; an admin still sees it.

## Not verified

- `test:e2e` and `test:a11y` were never run whole on this branch.
- On a phone the calendar's month and week open at the first weekday, today can be out of view (S05 review; for S15).
- At 768 px the calendar page scrolls sideways by 162 to 256 px (S05a review). Likely `packages/ui/src/layout/app-shell.tsx:568` (`min-w-0` only without a sidebar), TUI01's file; told the chain session, not proven.
- A block first shown through the lazy path is mounted again (`Boundary.tsx`), so typed text could be lost: met in a test only (S05b review).

## Traps

- Red by time in full verifies of 25 December, outside this track: `packages/ads-text/test/hardening.test.ts` (repaired in main), `ai-map-request` (size) and `decide/speed` (S10's report names the runs).
- The newest main: a new screen that writes after a wait uses `ownWork()` of `apps/client/src/own-api.ts` (board line 912).
- `BEFORE` in `tui09-checks.mjs` holds 190 and 29; main's floors are 199 and 30: correct it with the checks of S17.

- Order 705 (in the tree since the merge): use `utcText` (`packages/records/src/store/get.ts`) and `afterSql` (`store/cursor.ts`), no own copies; an old cursor of a time sort is refused with `invalid_cursor`.
- Second known chance case: `packages/intake/test/plan-size.test.ts`, "50 tables of 500 columns", red by its milliseconds alone (repair: `claude/chain-d-repairs-2`). Not yet in `KNOWN` of our check script.
- `packages/records/test/rollup/store-answer.test.ts` "memory-separate" ran over its 5 s in two of three full runs of S06a's review (FINDINGS TS9B-16-1), passes alone; in `KNOWN` since 25 December by the chain session's ruling: time-out only, the only red of the run, green alone 2 of 3 on a clean database, exit 1 always named. The full verify takes 50 to 57 minutes since the merge.
- Red by chance, pass alone: `packages/db/test/isolation-probe.test.ts` (known race); once `theme-public` and `schedule_slot_unavailable`, cause unknown. Rebuild `erp_test` first (gate note of every brief).
- Briefs and plan are guarded while a step is issued. To change them: after the REVIEW agent finished: `pause`, `gate`, edit, `replan`, `resume`, `next`.
- A second attempt of a Sonnet step starts on Opus high, whatever `ab.mjs` prints.
- Merge of main is owed at closing, or earlier at a step boundary (orders 198, 207, 250, 255, 270 in ORDERS.md). Merge, never rebase. After "ready": no merge and no push until the chain session writes "at the head". The track never merges its own pull request.

## For the pull request (as far as known)

- `Deploy:` no migration of our own so far; the feature keys `records.comments`, `records.history`, `calendar.view`, `print.templates` start off for every workspace.
- `docs/HUMAN_TODO.md`: nothing of ours so far.
- TUI05 merges our a133c6562 (S01 to S07): tell the chain session when something of S01 to S07 is renamed or changes its meaning.

## Commands

`pg_ctlcluster 16 main start`; `node autobuild/ab.mjs takeover`; `node autobuild/ab.mjs next`; start the agent it prints; `node autobuild/ab.mjs gate --wait 540` (tool timeout 600 s); repeat.
