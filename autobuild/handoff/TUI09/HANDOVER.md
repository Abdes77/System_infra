# TUI09: hand-over

**SINCE 29 DECEMBER 2026: chain A, on `claude/final-build-tui09-e-a` (order 995); reports go to its chain session (`@parent`). The pause, "chain E" and "31 December" below are over.**

**30 Dec, 10:35 UTC: S01 to S13 are closed; S14 is built and gated, its review (2 changes, `TUI09S14.review.md`) waits for one whole run, then `gate`. Main 5656e4d24a is in. Draft pull request 288.**

- Whole runs (orders 1031, 1113, 159): GitHub's green run on 288 counts, in the report as `Verify: GitHub run <id> green at <sha>`; the check script asks GitHub. Push with `[skip ci]` in the last commit when no run is wanted; cancel the run a push of `ab.mjs` starts; no run while a lane pull request waits for a machine: then locally (`tui09-checks.mjs start <step> verify` or `review-verify`, `erp_test` rebuilt before).
- After a merge of main INSIDE a step, compare `autobuild/{plan.json,SPEC.md,state.json}` with HEAD before the gate: main archived other tracks' files of these names, and the gate's guard then deletes ours. Cure: put them back from HEAD, `ab.mjs takeover`, `watchdog`, `lean on`, `next`, put the step's report back (`next` deletes it), `gate`. Check the `protect` list by hand first.
- Agents do not wait for a whole run: they leave `VERIFY-PENDING`.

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
- S10 is closed on 29 December, with the merge of main 5067f0a71 (`autobuild/reports/TUI09-merge-main-5067f0a71.review.md`). Open from that review: "12.00" typed before the currency answers JPY is refused (nothing wrong is saved); `docs/ARCHITECTURE.md` "Amounts" is outdated for form and timeline (S19); the client's first load is 345.91 of at most 350 kB.

- `node autobuild/ab.mjs status` and `autobuild/plan.json` say the rest; briefs in `autobuild/steps/TUI09S*.md`, reports in `autobuild/reports/`.

## What comes next, in order

1. S12 `print.button`, S13 to S15 CRM, S16 journeys, S17 harden, S18 acceptance, S19 documents.
2. Close: archive to `autobuild/archive/TUI09/`, delete `autobuild/specs/TUI09/`, merge main, checks, pull request "Final build, TUI09: ...", "ready" to the chain session, wait for "at the head, merge main".

## Rulings not built yet

- S12: takes TUI10's block, as its brief says; builds none.
- S17: `packages/print/src/walk.ts` still prints a tab whose `feature` is off (our own gap from S04); repair it there.
- S10 to S16: the review of S09 left all "Reply" buttons with one accessible name, and no browser suite has run the composer, the editor or the delete question yet: S11's journey.
- S11, S16: browser tests of this track take at most 60 s together (timeline 15, calendar-phone 5, CRM 40).
- Orders 132/139: a whole local `test:e2e` may not be possible; look at what main says before S17; else the proof is GitHub's `e2e` plus our own specs, reported as "not run whole locally".
- At closing, only if TUI01's part A is in main: buttons of form and detail move to MainAction/PageAction.
- TUI10 S06c (`claude/final-build-tui10-d`) also changes the "Edit" and "New record" conditions in detail and list; TUI05 (5b1382a36) also adds to `screen-refs.ts`. Who lands second joins by hand and runs both tracks' tests.
- Node ids of this track: pages 003019-003039, menu 00400c-004039, nodes 501900-503999 (prefix 0190f200-0000-7000-8000-000000). Reserved by others: TUI17 pages 003040-49, menu 004040-49, nodes 504000-999; TUI01 page 003050, menu 004050, nodes 505000-99.

## Owed to other tracks

- TUI10 (branch `claude/final-build-tui10-d-e-a`): `blockTitle` loses the title of `datasource.table` in the assistant's catalogue; S12 repairs it on our side only.
- TUI01: the icon of a nested menu entry is nearly invisible on the dark side menu (`SidebarMenuSubButton`, `packages/ui`); found in S14, so "Quotes" has no icon.
- Our own, owed at closing: `MainAction`/`PageAction` for `detail/Actions.tsx` and the form's footer (TUI01's part A is in main; no step owns it); K2 was stopped at its 100 s limit on main on 29 December, S18 needs a pass; measure the shell's base again after the last merge of main.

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
