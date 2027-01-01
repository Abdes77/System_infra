# TUI10: hand-over, renewed after each piece (the account may stop at any time)

**Closed on 31 December 2026 by chain F's track session** (`claude/final-build-tui10-f`, pull request 339): 24 of 24 steps, the rights
review on Fable, the merges of main and of bundle 21. Everything below is history; its paths under `autobuild/reports`, `steps` and
`handoff` are in this archive now.

## STATE NOW: stopped 30 December 2026, 17:40 UTC (board order 1206)

Chain A's session `session_016VpDmoiV9WXAGkFCbtHTZn` stopped in the middle of S18; its check-in is deleted. Branch
`claude/final-build-tui10-d-e-a`, code at `c3f6a6f93f` (only this file changed after it). **21 of 24 steps are closed** (S01 to S17). Left:
S18's verify and review, the rights review, S19 (acceptance), S20 (documents), the closing. This section goes before everything below.

**Green, and on which code**
- S01 to S17: built, reviewed, full verify exit 0 each; the last on S17's review (143,878 passed, 86 skipped).
- S18 is built, on `c3f6a6f93f`: `beside` 3,393 passed; `test:e2e` 241 passed in 2,258.9 s (limit 2,400) and `test:a11y` 48 in 452.9 s
  (limit 566), both in `docs/acceptance/suites.json`, valid as long as no product file changes; journeys 45.7 of 60 s; first load
  349.25 of 349.25 kB.

**Not done**
- S18's full verify was stopped by hand after about 13 minutes of tests; no test was red until then. It proves nothing.
- `c3f6a6f93f` is a "wip" commit and **has had no independent review**.
- The rights review (`autobuild/reports/TUI10rights.review.md`): SPEC, "For the track session only". It reads the files of S18's
  `Rights changed:` line, S06d's files and the merge `9b112884d4` (never reviewed independently). S19's gate is red without it.

**Next commands**
1. `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, `git fetch --unshallow` when shallow. Another branch name:
   change `branch` in `plan.json` first.
2. `node autobuild/ab.mjs takeover --lean`, then `start`. `next` prints the builder of S18: **do not start it, the step is built.**
3. `node autobuild/steps/tui10-checks.mjs start TUI10S18 verify`, then `wait` (about 95 minutes). Green: put `Verify: exit 0 in <n> s` in place of
   `Verify: running` in `autobuild/reports/TUI10S18.md`, then `node autobuild/ab.mjs gate --wait 540`. Red: a new agent with the log.
4. The reviewer the gate prints (opus, high), its verify in the same way; a reviewer who changes code also runs the browser suites again.
5. The rights review; S19; S20; the closing by `autobuild/CHAIN.md`, "A track session, step by step".

**Open findings** (details in the reports of S17 and S18)
- The first PDF after a start takes about 4.5 of 5 s; most of it lies between the outbox and the queue, cause not known.
- No room is left in the first load: the reserve is part two of `room-S15.md`, a small wait at the first report page.
- `documents-flow.test.ts` "flow race" (main's) was red once by two equal company codes; a second time it is a fault to look into.
- `FieldValue` draws nothing for several references (main's own gap). A very long word without a space is slow in Chromium.

**Traps**
- Merge main **only between two steps**, never while S18 is open, until the repaired `ab.mjs` is in main (board 1199, 1203).
- At that merge: keep the case `attachment` of `FieldValue.tsx`; measure main alone again and correct `MAIN` and `BEFORE` in
  `tui10-checks.mjs`; look whether git wrote this run's files over `autobuild/archive/TUI08` (board 1205, item 4).

**Chain E builds this track since 25 December 2026** (board orders 808 and 817), on the copy `claude/final-build-tui10-d-e`,
started from chain D's `3a8f66d3aa`. Chain D's branch `claude/final-build-tui10-d` is not touched; its session does nothing at
its wake. Who continues after chain E: check the claim on the board, copy the branch, change `branch` in `plan.json`, then
`node autobuild/ab.mjs takeover --lean`.

**Chain A builds this track since 29 December 2026** (order 995), on `claude/final-build-tui10-d-e-a`, session
`session_016VpDmoiV9WXAGkFCbtHTZn`; the park below is over. Main 5067f0a71 is merged (`9b112884d4`); that merge has had no independent
review yet: its files that touch permissions belong to the rights review of S17/S18, which is still owed. The briefs S12 to S20 and the
chunk groups `settings` and `contracts` were reviewed on Opus (accept with repairs, `autobuild/reports/TUI10settings.review.md`). First
load 346.02 of 349.25 kB, tight for S14 and S15. Who continues: copy the branch, `branch` in `plan.json`,
`node autobuild/ab.mjs takeover --lean`, `resume`, `start`. What stands below is of 25 December.

**30 December: S12, S13a (in place of S13), S14 to S17 closed, built, reviewed, full verify exit 0: 21 of 24; S18: see the top. At the next merge of main keep the case `attachment` of `FieldValue.tsx`. First load 349.14 of 349.25 kB; reserve: part two of `room-S15.md`. `documents-flow.test.ts` "flow race" was red once by two equal company codes (S15's report): a second time it is a fault to look into.** No agent waits for a
full verify: the session does and enters the result (gate notes). The shared context, loader,
frame and table for S13 to S15 (also for TS9C and TUI15, which reuse `ReportFrame`) stand in `packages/blocks/src/report/`. A full verify
takes about 105 minutes here.

## Where it stood (25 December 2026, 14:36 UTC)

- Closed and reviewed: S01 to S11, S06a to S06d: **15 of 24**. S12 is issued in `state.json`, but its agent was
  stopped at once by the park: no work exists, nothing is half done.
- S11: full verify exit 0 in 3029 s; the review changed nothing. How a screen draws a table with calculated columns: the
  `Finding:` line of `autobuild/reports/TUI10S11.md`, which S12 needs.
- S10's review repaired six faults; full verify on the final code: exit 0 in 3011 s. The repairs were not seen in a browser. Under
  the visual editor the document preview stands beside the canvas only from 1920 px (the brief said 1280).
- S09's review ended with a full verify on the final code: exit 0 in 3118 s, 114,910 passed, 63 skipped. It read the merges of
  main `c4da0cdb7` and `b10d0b3e7` too: nothing lost or doubled. Its fix of the dialog "New page" (Escape and "Cancel" wait
  while the page is sent) was not seen in a browser.
- **Main 9d38f8b310 is merged** (`b10d0b3e7`); K1 `--gate` on it: 0 leaks, 3957 cases.
- Order 705 is done (`listOutputs` uses `utcText`). K7-F5 was already repaired here (`data/print.ts`, `stillMine`).
- **Size check** (`tui10-checks.mjs shell`), by a ruling of 25 December (docs/DECISIONS.md): 5 kB over the first load of the main
  the branch holds. **At every merge of main** measure that main alone (a worktree, `pnpm install`, `pnpm bundle:report`,
  `shellKb` of `apps/client/dist/bundle-report.json`) and correct `MAIN` in the script, or it refuses. Now 327.01 of 328.38 kB.
- **At the next merge of main**: the keeper's repairs (pull request 254, in main since 25 December) change `packages/runtime/src/render/OpenPageProvider.tsx` too. Keep
  both: `const { mine } = ownCache(queryClient)` before the `import()` of the renderer, and `mine()` asked after the file is made
  and before `downloadBlob`, and in the `catch`. Its test `late-download.test.tsx` and our `print-page.test.tsx` must both be green.
- The chain session of chain E is `session_01LiNex3EWvEKm6pVDSwp3dq` since 11:16 UTC (board lines 878 and 888).
- No Fable agent before the reset of 31 December 21:00 UTC (board orders 871 and 872): a review that needs it runs on Opus, with a
  line in `autobuild/FABLE_OWED.md`.

## Over: parked since 25 December 2026, 14:40 UTC

Parked by the chain session (the account's week is used up; reset on Thursday 31 December 21:00 UTC; it wakes this session about
21:10). The hourly check-in `trig_01PwxpKtt89eDXmccA6KeZVX` is switched off. To go on:

1. The board (`node autobuild/coord.mjs board`): is TUI10 still chain E's, and does the branch hold no commit of another session?
   If not: change nothing, push nothing, tell the chain session.
2. Same session: switch the check-in on again (`update_trigger`, enabled true). Another session: "Who continues" above, and a
   check-in of its own.
3. `node autobuild/ab.mjs resume`, then `next`: it prints S12 (report frame and report table) again; start its builder. Then S13 to
   S20 as in `plan.json`. Main moves on (495fd18879 on 25 December); merge it between two steps when the chain session says so, or at
   the closing.

## Owed

- Seen in no browser: the repairs of the reviews of S08, S09 and S10. S17 looks at these screens.
- The browser suites (not run since the merge of main); one review on the stronger model for the files of a
  `Rights changed:` line in S17 or S18, with S06d's files.
- The clone must not be shallow (`git fetch --unshallow`), or `frozen --reviewed` is red.

## To go on

1. A new container: `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
2. Same session: `node autobuild/ab.mjs start`. Another session: `node autobuild/ab.mjs takeover --lean`, then `start`.
3. Read `autobuild/SPEC.md`, "For the track session only": which agents may run on Fable (one is left, for S17 or S18), and what to do instead.
4. A step issued with changes not committed: the patch, if there is one, is `<step>.patch` in this folder.

## Traps

- **Never edit `autobuild/SPEC.md`, `plan.json` or a brief while a step is issued.** The gate restores the file and counts a
  failed attempt. A passing gate issues the next step at once. To change the plan: `pause` before the review gate, gate, edit, `replan`, `resume`.
- Full verify takes 32 to 43 minutes; nothing runs beside it. Reds so far were in files the steps do not touch, and green alone:
  `db/test/registry/sealed-path.test.ts` (run crossed midnight UTC), `tools/db/prune-test-tenants.test.ts`,
  `db/test/migrate/invalid-index.test.ts`, `api-contract-admin/test/contract.test.ts` (time limits).
- Before a full verify or K1: one small test run (it applies new migrations to the test databases), then
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` and `vacuum analyze` (local databases only).
- `RuntimeDataProvider.tsx` is chain C's: at a merge main's side stands whole and only our `building`, `outputs` (with
  `mine: cache.mine`) and `emails` are added. Client state is keyed by user or dropped (order 387).
- TUI09 changes the blocks list and detail (`30724ad68`, `27d2a5050`, `b24745b06`): whoever lands second passes `canEdit` and
  `leads` on to `Actions`, joins `readAfterRefusal` of its timeline.ts with our `data/refusal.ts`, and runs both tracks' tests.
- **The first load has 1.37 kB of room left** after S09: any later step with the `shell` gate can fail on it; take room from this
  track's own part, never raise the 5 kB.
- When the gate finds a changed protected file it removes the report too: a patch made after it does not hold the report.
- A step's report needs its marked lines (`Seen:` and so on) at column one, or the gate refuses it and removes the report.
- Known chance red: `packages/intake/test/plan-size.test.ts` "50 tables of 500 columns", when red by its milliseconds alone.
- The formula editor (`@erp/ui/formula-editor`, `LazyFormulaEditor`, `useFormulaTools`) is in the tree now, for S16.

## Deploy line and owner's work

- Deploy: nothing yet; S20 writes the line. Closed steps brought no migration of this track. New features stay off until switched on.
- HUMAN_TODO: nothing yet.

## Other tracks

- TUI01 answered the wish of order 134 in order 151: the shell's entry for My files is registered at the closing merge, not in S08.
- Told to the chain: the blocks `list` and `form` show "cannot be shown" when every column is hidden; main's record hooks give
  their last answer beside a refusal; CSV export and page PDF are still saved when another user signed in meanwhile (by reading).
