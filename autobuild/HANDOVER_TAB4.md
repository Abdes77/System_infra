# Hand-over of track TAB4

For whoever continues: autobuild/steps/TAB4-session.md is the procedure; autobuild/state.json is where the run is.
Session: session_016RdqYhVbz9akyiTBSGAWhq (chain F). Check-in: trig_01616Bn7w5oococuJsBdpS5E, minute 36.

## State on 25 December 2026, 02:45 UTC

- **Done and reviewed:** TAB4S01.
- **TAB4S02a (migrations 4330 to 4333): second attempt built and committed as work in progress; all commands of its gate pass but `verified` and `report`.** Missing: one full `pnpm verify` to its end, the report, the gate, the review. It was read independently after the first attempt (no MUST; its two points are 4332 and 4333).
  - The full run was not started because it takes 45 to 65 minutes and the account may stop at about 03:20 UTC.
  - Red in the cut full run of the first attempt, each green alone: KINB9 (packages/server/test/inbox/ai/kpi.test.ts, 8,230 ms for 8,000) and the split-tenant archive case of export-delete.test.ts (5,010 ms for 5,000). Both look like load; that is not proven.
  - Red once in the first gate run of the second attempt, green after: "A10 an active schedule whose job is gone is armed once" (packages/server-admin/test/restore/import-schedules.test.ts). Likely the real clock passing 02:30 UTC, not proven: start no full run that is in its tests at 02:30.
- **Plan:** 24 steps; rounds 2 to 4 and the later points are in autobuild/PLAN_REVIEW.md.

## Next

1. The step is issued, attempt 2, and its builder waits for a word: `SendMessage` to agent ae5289d6108581066 that the full verify may start. Is that agent gone (a new session or container): `node autobuild/ab.mjs next` and start its builder again; the brief and this page tell it what is missing (no `autobuild/reports/TAB4S02a.md` in the tree yet, the text of attempt 1 is in `git show 1e67fd754:autobuild/reports/TAB4S02a.md`).
2. Gate, then the review. Nothing has to be paused for it: all plan changes are in place. One `node autobuild/ab.mjs replan` is due when `current` is null (a new step, TAB4S03d, came into the plan): `pause` while the reviewer works, `gate`, `replan`, `resume`, `next`.
3. Then TAB4S02b, S03a, S03b, S05a, S05d, S05b, S07a: they need only `main`.
4. Then the merge of TAB2 at 15774e4fd27cc80d09b4c234fff5a31d1a4a87b2 (order 542), list 3 of the session page. Look on the board first whether chain E named a later head.
5. TAB3 is not ready (`node autobuild/steps/tab4-checks.mjs condition TAB3`). Its TAB3S09d takes on the comparison of confirmed amounts and the switch limits.

## Said to others

- TAB5, TAB6, TWS6: the changed `Proposer` (reader in every member, `prepare` with an id, `madeByStaff`, `past`) and the rules for `facts` and `amounts` (order 610).
- Chain E: conditions of the past-figures hook, order 569, and its answer on ended tests with little history, order 632: both are in TAB4S03d.md.
