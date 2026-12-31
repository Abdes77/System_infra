# TAB3S09c · A platform tick within 2 seconds, a round of the watch within 5 minutes

Repair of two missed targets. `node autobuild/steps/tab3-checks.mjs needs TAB3S09c` comes first.

## Outcome

At the full size (5,000 tenants, 200 open platform tests, 10,000,000 units) every one of 60 platform ticks ends within 2,000 ms, and each of the 200 open tests is looked at by the watch at least every 5 minutes (10 ticks of 30 s), in the first round too. The **cause** of the slow pieces is known and named with measurements, and the repair takes away that cause.

## What is known (24 December 2026, `KTB4 --part tick`, alone on the machine)

- The longest tick took 2,457 ms. Tick 29: due-units 438, watch 970, mend-index 1,042, the others 5. Tick 54: due-units 912, verdicts 491, watch 571 (23 tests), mend-index 56. The other 58 took at most 1,903. p50 1,474, p95 1,863.
- `mend-index` has a share of 50 ms and took a second: a share is asked between two pieces of work, so one piece was slow. Which one, and why, nobody knows.
- One round of the watch over 200 tests took about 12 ticks (11 to 20 tests a tick), 6 minutes. A look was expected to take 10 ms.
- The first pass of the verdicts took 13 ticks; TAB2 alone had 8, and its brief allowed 10 (five minutes).
- An idea nobody tried: the watch stops earlier in a tick once it has looked at its part of the tests, so that a slow piece does not come on top of 1.4 s. It hides a slow piece and does not explain one.

## Read

- autobuild/steps/TAB3-common.md; autobuild/reports/TAB3-merge-TAB2.md, section "TAB2S11b"; autobuild/reports/TAB2S11b.md ("What the reading says", "For the chain session:"); autobuild/reports/TAB3-merge-main.md, only what it says about `experiments/`
- packages/server-admin/src/experiments/{pace,tick,walk,watch,figures}.ts and steps/{watch,recheck,mend-index}.ts; `lookAtTest` in packages/server/src/experiments/watch-input.ts and what it asks; policy.ts and kept.ts for what `policyOf(kind, { fresh: true })` costs
- `ticks` in tools/kpi/experiments-child.ts; `ktb4TickReading` and `measureKtb4Ticks` in tools/kpi/experiments.mjs
- packages/server-admin/test/experiments/{watch,recheck,tick,pace,walk}.test.ts

## Owns

- in packages/server-admin/src/experiments/: pace.ts, tick.ts, watch.ts, walk.ts and steps/{watch,recheck,mend-index,upkeep}.ts; packages/server/src/experiments/watch-input.ts; an index as a new migration 4329 (`concurrently`, a file of its own), only when a plan read with `explain (analyze, buffers)` shows it is the cause
- **added** cases in the five test files above; in tools/kpi the part `tick` only: more detail in the record, never another size, number of ticks, target or order; its test; docs/KPI_LOG.md and autobuild/kpi.json by the command; one line in docs/DECISIONS.md

figures.ts belongs to TAB2 and stays as it is. When the cause lies there, report `STATUS: BLOCKED` with the measurement and the smallest repair.

## How

1. **Find the cause first.** Note, for the diagnosis, each statement and each piece of work of a tick with its time (a wrapper around the runner in the harness's child, or `auto_explain`/`log_min_duration_statement` in the database of the harness), and beside it what PostgreSQL did at that moment (`pg_stat_activity`, `pg_stat_bgwriter`/`pg_stat_checkpointer`, autovacuum in the log) and the pauses of the process itself (event loop delay, garbage collection). Name for each piece over 200 ms: the statement or the wait, the plan, the cause. Separate a cause in the code from one of the machine: a checkpoint or autovacuum after the seed is of the machine, and the harness may let that end once *before* the first tick (as it does with its one vacuum) when it says so in the detail; never between ticks.
2. Explore with a smaller set (`--units`, printed and never recorded) where it shows the same thing; it takes about a minute. The full size is for what only it shows, and for the reading. Nothing runs beside a measurement: no test, no second harness.
3. Repair the cause. Then check that the sum of the least shares and the longest single pieces fits into 2,000 ms with room, and that 10 ticks hold a round of the watch and one of the verdicts at 200 tests, also when due-units is at its longest.

## What must stay

- No target, size, limit or number of ticks is changed, and no test is changed or weakened.
- A wanted return is first and waits for nothing. The confirmation is the last thing of the watch and names only tests that were looked at. A test nobody looked at is never confirmed.
- The watch decides on a fresh policy (`fresh: true`), and every move carries the `rev` that was read. One policy per kind and tick stays the rule. Nothing is kept longer than today to save time.
- No step and no test starves: tests that fail, a kind that never answers, a full tick. The cases of the group "in a tick that other steps filled" hold unchanged.
- `mend-index` stays last; its walk still reaches every tenant within its day, each through `getTenantDb` or the platform's own read.

## Done when

- `KTB_STEP=TAB3S09c node tools/kpi/experiments.mjs --only KTB4 --part tick --gate` exits 0 on the final code (longest tick at most 2,000 ms). Run it to the end **twice** on the final code and give both readings; a second one that misses is a miss. Every run at full size is named in the report, with why it was made. Do not repeat until one passes.
- the detail of the reading names the longest round of the watch in ticks (first round and all), counted from its cursor, and it is at most 10; the first pass of the verdicts is named, at most 10 ticks
- added cases: at 200 open tests with a full tick each time, a round of the watch ends within 10 ticks; a slow piece in one step takes its time from the later work that can wait, not from the returns, and not from the watch's least share; the cause you repaired, as a case that fails without the repair
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments` and `pnpm test tools/kpi/test/experiments.test.ts` pass; `psql` lists no `erp_experiments_kpi`
- the three phases and one full `pnpm verify` exit 0
- the report has at the start of a line `Verify: exit 0 in <n> s`, `Cause:` (each slow piece, its cause, its measurement), `KTB4-tick:` (both readings), `Watch round:`, `Verdict pass:`, `Rule 14:`, `Settled details:`, `For later steps:`

A target that is still missed is written as a miss, with the step that takes the time and what would remove it; the rest of the step is finished all the same.

## Out of scope

- figures.ts and TAB2's other files; `KTB4 --part ask`; the tenant's hourly job; alerts and procedures. No review follows here: TAB3S14a and TAB3S14b read this code as part of the required review.
