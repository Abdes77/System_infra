# TAB2S11 · KTB 4, the ticks at full size

Needs in the tree: tracks TAB1 (as far as the chain session named a commit) and TAB7, both merged at the commits the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S09 TAB1S10 TAB1S12 TAB7`. Names quoted from TAB1 come from its briefs, written before some of its steps were built; they are to be checked against the code first; the code wins.

## Outcome

`node tools/kpi/experiments.mjs --only KTB4 --part tick --gate` says how long the ticks take with 5,000 tenants, 10,000 tenant tests, 200 platform tests and 10 million units. The number is real or honestly missing: what was not measured at full size is reported as not measured.

## Read

- autobuild/steps/TAB2-common.md
- tools/kpi/experiments.mjs and tools/kpi/experiments-child.ts: the part `ask` of KTB 4 (seed in slices, free disk, sizes counted after the seed, `--units`, the record file, the deadline); the place where `--part tick` says that it belongs to TAB2
- packages/server-admin/src/experiments/{tick,figures,measure}.ts; packages/server/src/experiments/{tenant-tick,figures,tenant-measure}.ts

## From TAB1's step S12 (the code wins)

- In `KPIS.KTB4` of `tools/kpi/experiments.mjs` move `tick` from `later` to `parts`; `measureKtb4` gets `part` in its options and does not read it yet. The seed to share is what it does up to `mustReach('KTB4', size, wanted)`: the child's `plant`, `seedUnits`, `countSet`. Add an op to `OPS` in `experiments-child.ts` for the ticks.
- `record` and `writeRecord` keep one entry per KPI key: the tick's reading has the key `KTB4-tick` and never overwrites `KTB4`.
- The seeded units are due 14 days after they were seen and were all seen in the last hour: a tick needs a later `now` or other times.
- `packages/server/src/experiments/open.ts` belongs to TAB1, which is repairing it: never change it here. If the ticks are slow because of it, report that.

## Owns

- the part `tick` in tools/kpi/experiments.mjs and tools/kpi/experiments-child.ts, its cases in tools/kpi/test/experiments.test.ts; the key `KTB4-tick` in docs/acceptance/experiments.json, autobuild/kpi.json and docs/KPI_LOG.md, written by the command (step through `KTB_STEP`)
- an index the measurement proves necessary: a new migration in 4313 to 4319 on a table of this track, with its reason and both readings in the report

## Interfaces

- **The record**, as TAB1's: `{ step, at, value, target, pass, reason?, size, counts }`, value in ms, the largest platform tick. `size { tenants, tenantTests, platformTests, units }`, counted in the database after the seed; `counts { platformTicks, verdictPasses, dueUnits, tenantTicks, platformMaxMs, tenantP95Ms, roundMinutes, workers }`.
- **Target** "platform tick at most 2 s; tenant tick p95 at most 1 s; one hourly round of all tenants at most 15 min with two workers".
- **Platform**: on TAB1's seed, the units given due times so that a day brings a million of them: about 350 fall due every 30 seconds, spread over the 200 tests. 60 ticks of the real part `experiments`, one after the other with the clock moved 30 seconds each, so that at least 5 passes of verdicts lie among them; every tick is timed and none left out. The kind is the measured stand-in, whose answers cost nothing; say so in the note, because a real kind's reading of revenue comes on top (its time for 500 persons is measured once and written beside it).
- **Tenants**: every tenant has two open tests, a tenth of them with due units. Two worker processes run the real job once for each of the 5,000 tenants; p95 of one run and the length of the whole round.
- The harness opens the gates as TAB1's does. Its own deadline is 5,400 s; at the deadline it stops, drops the database and records `null` with the reason. Under 15 GB of free disk it seeds nothing and records `null`. A smaller size by `--units` is printed as `Not measured at full size:` and never recorded.
- **A miss is written as a miss.** Meeting the target is not a condition of this step, a complete and fresh reading is. Look for the cause first (`explain (analyze, buffers)`), repair it where this step owns the file, else report it. Never repeat a run until it passes: the report names every reading and why it was run again.

## Done when

- `KTB_STEP=TAB2S11 node tools/kpi/experiments.mjs --only KTB4 --part tick --gate` ran to its end on the final code (in the background; the gate reads its record and does not run it again); its exit code is in the report
- `node autobuild/steps/tab2-checks.mjs reading TAB2S11 KTB4-tick` passes: the record is complete, newer than the last change of code, equal to autobuild/kpi.json, and the report has the line `KTB4-tick: <value> ms …, target met` (or `target missed`; or `KTB4-tick: not measured, <reason>`)
- `pnpm test tools/kpi/test/experiments.test.ts` passes: at and over each target, too few ticks, a set that is too small, the deadline, the record file; `psql` lists no `erp_experiments_kpi`
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `KTB4-tick:`, `Exit code:`, `Seed:`, `Disk:`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer

The gate only reads what this harness wrote, so the harness is what you review. Are units really due in the timed ticks, and are they settled (count the totals before and after)? Are all ticks in the numbers? Do the tenants' runs go through the real job? If you change the harness or product code, run the measurement again and put the new numbers in **the builder's report lines** too.

## Out of scope

- The part `ask` (TAB1); the acceptance list.
