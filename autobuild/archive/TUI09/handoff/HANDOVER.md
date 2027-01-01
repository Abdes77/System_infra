# TUI09: hand-over

**STOPPED on 30 December 2026, 17:40 UTC, by board order 1206 (the owner's 80 percent rule), and released to the chains that build on. This part is the truth; where a part below it says otherwise, it is older.**

## State

- Branch `claude/final-build-tui09-e-a`, draft pull request 288 (not ready to land). S01 to S15 are closed and reviewed: 17 of 21 steps. `ab.mjs` is paused.
- **S16 (browser journeys of the CRM) is built, NOT gated and NOT reviewed.** Attempt 1 missed the 60 s of its journeys (60.8 s); attempt 2 is commit 47aecb71a3 and measured 46.3, 49.5 and 49.7 s. Its report `autobuild/reports/TUI09S16.md` still holds `VERIFY-PENDING`.
- S16's whole run on GitHub: **52800527717** on 47aecb71a3, main 44b7b2e62c in the head. It was still running at the stop, with nothing red so far. Read it: `gh api repos/Abdes77/System_infra/actions/runs/52800527717 --jq '[.conclusion,.run_attempt]'`.
- The last commits after 47aecb71a3 change only `autobuild/` and `docs/DECISIONS.md`.
- Main in the branch: 44b7b2e62c. Main has moved on (4695771d6c with TUI19).
- Open: S17 harden, S18 acceptance, S19 documents, then the closing.

## The next commands

1. Read the board (`node autobuild/coord.mjs orders`, `board`), claim the track, work on a copy of the branch if you are another chain, and name it in `branch` of `autobuild/plan.json`.
2. `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`; `node autobuild/ab.mjs takeover`, `watchdog <id>`, `lean on`, `resume`, `next`. **`next` deletes `autobuild/reports/TUI09S16.md`** when it issues the step again: save it first and put it back. Start no builder: the work is there.
3. The run above is `success` at attempt 1: in place of the line `VERIFY-PENDING` write `Verify: GitHub run 52800527717 green at 47aecb71a3fe06611f2762754b9fbb59ba4dcf76`, then `node autobuild/ab.mjs gate --wait 540` (it also walks browser specs, about 10 minutes: run the same command again when it says `running`). Red, or green only after a re-run: no GitHub line, but a local verify (`node autobuild/steps/tui09-checks.mjs start TUI09S16 verify`, `erp_test` rebuilt before).
4. The gate issues S16's review (Opus, high). Then S17.

## Rules decided by chain A on 30 December

- The check `autobuild/steps/tui09-checks.mjs` stays as it is (it accepts GitHub's whole run, order 1031) and no closed gate runs again. **Nobody of this track edits it** (order 1197). Its gaps are for the keeper: it does not see re-runs, it does not see that GitHub tests the merge with main, and it leaves out patches, `.env.test`, `.env.e2e`, `.npmrc`, `biome.json`, `ci.yml`, `docs/contracts`.
- GitHub's run counts for a gate only with main already in the head and green at the FIRST try; else the local verify. The whole track gets one more full GitHub run, with main in it, when it lands.
- S13's and S14's reviews were red first and green on the one re-run allowed; it stands in their reports. The correction stands in `docs/DECISIONS.md`.
- S14's gate stands: the guard had been armed anew by hand after main was merged inside the step.
- TUI08's archive, overwritten by the merge 20be9071d8, is put back from main (this was done while S16 is open; the `takeover` above arms the guard on it). Before the hand-in look again: `git diff --stat origin/main HEAD -- autobuild/archive` may show no other track's file as changed.

## Traps

- **Merge main only between two steps** until the repaired `ab.mjs` is in main (orders 1199, 1203). Has the gate deleted `plan.json`: `git checkout HEAD -- autobuild/plan.json`, no second gate, wait for the repair.
- A push starts a whole run on GitHub unless its last commit says `[skip ci]`; a gate's own push starts one too: cancel it. No run while a lane pull request waits for a machine.
- Agents do not wait for a whole run: they leave `VERIFY-PENDING`.
- Closing merge: TUI05 and TUI08 are in; numbers of block types (18), the catalogue and `screen-refs.ts` must be generated or joined anew.

## Open findings

- S16, not reviewed: the label of a record just made can be "Open" for up to 30 s; repaired in the timeline only, the cause is in `packages/runtime`. A reference field opens its list on focus. A drawer's Close button is 16 px high on a phone and drawers move for people who asked for less motion (`packages/ui`, TUI01). A new database leaves about 1,450 jobs for acme, so a quote's total comes 24 to 28 s late in the first test.
- A quote with lines in two currencies shows no total and does not say why. Cancel of "New quote" opened from a deal goes to the list of quotes (as the brief says).
- "12.00" typed before the currency answers JPY is refused (nothing wrong is saved). The title of a related record that is a computed field shows the type's name or an old value. The calendar block does not know "being calculated".
- For S19: `docs/ARCHITECTURE.md` "Amounts" is outdated for form and timeline; `docs/BLOCKS.md` needs the calendar's and timeline's changes of S16; `e2e/README.md` names `autobuild/steps/tui09-checks.mjs`, which moves into the archive.
- `autobuild/FINDINGS.md`: TUI09-1 to TUI09-4 (chance reds outside the track).

# Older notes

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
