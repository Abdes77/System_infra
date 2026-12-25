# TS6D: hand-over (chain E, parked on 25 December 2026, 15:05 UTC, at 95 % of the account's week)

Branch `claude/final-build-ts6d-e` (chain E's copy of `claude/final-build-ts6d`; nothing goes to the old branch). Another session goes
on with `node autobuild/ab.mjs takeover --lean`; the same one with `resume`, but only after the points under "First" are done: until
then the run stays paused. New container: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`. The
rules: `autobuild/CHAIN.md`, "A track session, step by step"; the notes of `autobuild/plan.json`. The chain session:
session_01LiNex3EWvEKm6pVDSwp3dq (chain E); it wakes this track after the reset, Thursday 31 December, 21:10 UTC. The hourly check-in
trig_01VH93UpN29pbYyWwxnyL3q1 is off; switch it on again when the track goes on.

## State

- 24 of 35 steps are done, reviewed and pushed: everything up to TS6DS08b, and 10b, 10c, 10d. No step is half built.
- `main` is merged up to fd342940e. **This last merge has no independent review and no K1 run.** Its full `pnpm verify` exited 0
  (2,448 s; 116,965 tests passed, 63 skipped). Report: `autobuild/reports/TS6D-merge-main-4.md`. The merges before it are reviewed.
- Next in plan order: 11a, 11b, 11c, 11d, 12, 13a, 13b, 13c, 14, 15, 16.

## First, in this order

1. `pnpm kpi:k1 --gate` on the merge.
2. The independent review of the merge by an agent that did not see the work (isolation: on Fable at high under 70 % usage, else on
   opus at high with a line in `autobuild/FABLE_OWED.md`). It looks above all at: what the builder changed beyond the merge (a sleeping
   dedicated target of a move is woken; scheduling a move locks the tenant's row first; an automatic deletion past its line that waits
   for a move), the decision on `lifecycle/auto.ts` (TS6DS11b's point, solved another way than its brief says), and the files the
   builder did not read or read only in part (`packages/jobs/src/worker.ts`, `restore/versions.ts`, the five named in the report).
   One full verify if it changes something.
3. Correct the briefs of 11a, 11b, 11c, 11d, 12, 13a, 13b, 14 and 16 by "Briefs that no longer match" of the report (opus, high), then
   `validate`, `replan`, `resume`, `start`.

## To do between steps

- After TS6DS14 is reviewed: tell the chain session branch and head at once (track TS6E of chain F waits for it).
- **Fable reviews**: planned for 11a, 11b, 11d and 14; read the usage before each (at 70 % or more: opus, and a line in
  `autobuild/FABLE_OWED.md`). Owed and to be done again on Fable after the reset: TS6DS10b, TS6DS10c.
- TS6DS14 must settle the audit row of a member change when a window opens in between (its brief says how).
- The suites of this track run by `pnpm accept:moves`, outside the acceptance run (order 764).

## Traps

- Edit a brief or the plan only while paused with no step issued: `pause` before the review gate of the step before, then gate, edit,
  `validate`, `replan`, `resume`, `start`. After `next` it counts against the builder.
- Tests only as `pnpm test <path>` from the root, one vitest at a time.
- A verify that runs across midnight UTC can fail in `packages/db/test/registry/sealed-path.test.ts` 5b.
- The known reds of `main` stand in the rules of every brief.
- No push to a branch with an open pull request before the chain session says "at the head".

## For the closing

- The four findings for T11F are all in `main`.
- For TS10B: no type copy while the tenant has an open move. For TS7B: the staff API does not see a `crossRegion` hook. Also the OAuth
  token that may be lost when a window starts, and whatever was not verified (no hosted database was touched).
- "Ready" goes to the chain session with the `Deploy:` line; it opens the pull request.
