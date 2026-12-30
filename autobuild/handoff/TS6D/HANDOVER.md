# TS6D: hand-over (chain A, 30 December 2026, 17:50 UTC, stopped by order 1206)

Branch `claude/final-build-ts6d-e-a`, draft pull request 307 (it only serves GitHub's run, it is no request to land). The next session runs
`node autobuild/ab.mjs takeover --lean`, then `resume`; another chain first makes its own copy of the branch and names it in
`autobuild/plan.json`. New container: `git fetch --unshallow origin` (`frozen.mjs --reviewed` needs the history), `pnpm install
--frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`. The check-in of the old session is deleted.

## Closed and green

- 28 of 32 steps: everything up to TS6DS12, each reviewed independently and closed by both gates. The last full verify, eleven parts, exit 0:
  a652ee095a (30 December, 14:21 to about 16:45 UTC, `autobuild/reports/TS6DS12.md`).
- `main` is merged up to e7da8fba1 (6024badd3a). The merges up to 18e051dd6 are reviewed on Fable.

## Open: step TS6DS13c, issued, attempt 1 (three parts, `autobuild/steps/TS6DS13a.md`, `13b.md`, `13c.md`)

**Part 13a is built, not reviewed, its report is missing.** What the builder left:

- Green on the final code: typecheck, lint, check; `packages/db/test/copy` (734 tests); the tests of reviewed lists with `tools/kpi/test` and
  `tools/perf/test` (3,896). `pnpm kpi:move --gate --records 20000` exit 0 twice: KDB5 0 differing of 181,264 rows, 2,316 stored writes, 0 lost,
  0 wrong; KDB6 window 1.9 s of at most 60 s; KDB7 0 failed of 5,092 requests of the other tenants, 1,063 of them during the move.
  Stopped with SIGTERM in the bulk copy: exit 143 after 5 s, no process left, the databases of `multi` empty.
- Repaired on the way: `tools/perf/seed.ts` (all history tables share one time), `tools/kpi/move-run.ts` (the comparison leaves out a
  record's row only if the ledger wrote it, and after the switch), `tools/kpi/move.mjs` (a promise not awaited, the text of KDB7).
- **Not proven:** that the command refuses to start beside a test run (the try named a test file that does not exist); SIGTERM inside the
  read-only window; the full size.

**Next, in this order**

1. One agent (opus, high): prove the refusal (`pnpm test packages/db/test/copy` in the background, wait for "global setup: ok", then
   `pnpm kpi:move --records 1000` must exit 1 and change nothing), then write `autobuild/reports/TS6DS13a.md` (`STATUS: DONE`).
2. Commit with exactly the subject `TS6DS13c: 13a built`. The checks look for this commit and for `TS6DS13c: 13b built`; without them they
   compare with TS6DS12, which is looser.
3. A new agent for 13b (1,000,000 records), the second commit, a new agent for 13c with `autobuild/reports/TS6DS13c.md`.
4. One independent review (opus, high) of all three parts; then one full verify; then both gates. A repair of the engine or of `kpi:move`
   after the full reading needs a new full reading.

Then 14 (harden), 15 (acceptance), 16 (documents).

## How a step is closed

Build, independent review (its report is kept), one full verify on the reviewed tree, the build gate, the review report put back, the review
gate. The scripts of the last session are in `scripts/` (they name its scratchpad folder: change that first): `full.sh <run>` runs the eleven
parts (start it detached; about 2 h 10 min), `finish.sh <run> <step> <start>` waits, writes the lines into both reports and runs both
gates, `again.sh` repeats one shard, `show.sh` prints the state. GitHub's run may stand in for it (order 1031), but the pull request must not
conflict with `main`, and nothing is pushed for a run while the lane waits for machines: use `[skip ci]` in every other commit.

## Open findings

- **Must be in before the track lands:** TS6DS14 refuses a move to a database of another region without a hook (`cross_region`), with or
  without files (`autobuild/reports/TS6D-merge-main-6.review.md`).
- **Owed at closing:** the independent review (Fable, high) of the merge of main e7da8fba1, together with the last merge.
- Owed on Fable (`autobuild/FABLE_OWED.md`): TS6DS10b, TS6DS10c. Planned on Fable: the review of TS6DS14.
- TS6DS15 needs `pnpm test:e2e` green; its last known local run was cut off at 2,400 s, a limit nobody may raise. GitHub's `e2e` jobs may be the
  way.
- For the keeper, in `autobuild/FINDINGS.md`: TS6D-F1 (`sleep.test.ts`), F2 (`permit.test.ts`), F3 (`shared-list.test.tsx`, `limits.test.ts`).
- After TS6DS14 is reviewed: tell the chain that builds TS6E branch and head; TS6E waits for it.
- TS6DS14 must settle the audit row of a member change when a window opens in between (its brief says how).

## Traps

- Merge `main` only between two steps, and not before the repaired `ab.mjs` is in main (orders 1199 and 1203). Then look at
  `git diff --stat origin/main HEAD -- autobuild/archive`: files of other tracks there are put back from `origin/main` (order 1205).
- `autobuild/kpi.json` holds the reading of 20,000 records; a smaller run overwrites it. A run takes about 4 minutes at any small
  size. Never run it beside vitest: both use the same databases. One vitest at a time, as `pnpm test <path>` from the root.
- Edit briefs or the plan only between two steps, while paused. In TS6DS15 make no commit between its first command and its gate.
- By the time of day, `sites/door/counters.test.ts` can fail from 22:30 to 23:00 UTC and `sealed-path.test.ts` across midnight UTC.
- A background task of an agent ends with the agent: start long runs detached, from the session.

## For the closing

- For TS10B: no type copy while the tenant has an open move. For TS7B: the staff API does not see a `crossRegion` hook. Nobody tells a
  tenant's admins that an announced move was cancelled (no brief asked for it). The OAuth token that may be lost when a window starts.
- No hosted database was touched. "Ready" goes to the chain session with the `Deploy:` line.
