# TAB1S12 review

One fault found and repaired in the harness of KTB 3, one small gap closed. Both KPIs were measured again.
KTB 4 still misses its target.

## Found and changed

1. **Serious (the measurement, not the product): the harness hid the call it looks for.** At both ends of
   each block KTB 3 reads the open tests through the engine. The engine keeps such a list for 10 seconds, so
   a page that asks the engine was answered from the list of that look and sent no statement.
   - Proof: in a scratch copy `records.list` asked `openTests()` when `experiments.core` is on, with short
     blocks (20 calls per load). `experiments_open` was not among the statements that came only with open
     tests. With the repair the same copy reports it (208 without, 209 with, target missed).
   - The builder's recorded run had blocks of about 15 s, so its look covered most of a block, not all of it.
   - Repair: `openNow` in `tools/kpi/experiments-child.ts` forgets the kept lists after each look, with the
     engine's own test seam. New test: "leaves no list behind that would answer a page without a statement";
     it fails without the repair.
2. **Minor: KTB 3 answered the database role of its process, and nobody read it.** It now stops unless the
   role is `client`, as KTB 4 did already.

## Measured again (full size, once each, because the harness changed)

| | builder | review | exit (review) |
| --- | --- | --- | --- |
| KTB3, target 1.05 | 1.0075 | 1.0149, met; 208 statements in both states, 0 added | 0 |
| KTB4, target 10 ms | 24.42 ms | 25.87 ms, missed (kept list 3.41 ms) | 1 |

The builder's report lines, `docs/acceptance/experiments.json` and `autobuild/kpi.json` hold the second
readings; the report names the first ones and why there are two. `docs/KPI_LOG.md` has all four rows.
KTB 1 and KTB 2 were not run again: the code they use did not change.

## Open, not repaired here

- **KTB 4 is missed because of `openTests({ fresh: true })`**, not because of the number of units: a unit is
  found by its primary key in 5 pages and 0.05 ms, and the kept list meets the target. The repair belongs in
  `packages/server/src/experiments/open.ts`, which this step does not own. That the draws also wait for the
  pool of 4 connections is the builder's guess; I did not measure it either.
- A statement text that comes only with open tests counts as a miss, however seldom. In one short trial a
  read of `tenant.user_roles`, not of the engine, came only then by chance. Neither run of 40 blocks showed
  this. If a later run misses by such a statement, the log row names it.
- The import check, not the count of statements, is what finds a page that asks the engine in both states
  alike.

## Checked without a finding

- The states differ: 0 and 0 tests with the feature off, 200 and 20 with it on, seen at both ends of every
  block by the engine's reads; anything else ends the run.
- KTB 4 calls the real `openTests` and `drawUnit` as the client role; every timed call is in the percentile,
  only the calls that open the connections are not; every answer is compared with what was asked. No timed
  call holds a transaction while it asks the small pool.
- Sizes are counted in the database after the seed, and a smaller set is refused. `--units` records nothing.
  No room, a deadline and a break are recorded as null with their reason.
- No new index or migration, no product code changed, no frozen contract file changed, nothing copied from
  outside.

## Commands

- `node autobuild/steps/tab1-checks.mjs reading TAB1S12 KTB3` and `KTB4`: pass.
- `pnpm test tools/kpi/test/experiments.test.ts`: 81 passed.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each. The full `pnpm verify` was not run,
  as `TAB1-common.md` says for a review; the next step's full run covers the change.
- `erp_experiments_kpi` is gone, no child process is left; 15,020 MB of disk used at the end.
