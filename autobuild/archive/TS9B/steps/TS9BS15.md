# TS9BS15 · Measured at 2,000,000 records, and tuned

## Outcome

The track's promises are measured on the volume data, and where a target is missed up to two rounds of tuning were tried. Lists and live totals are shown to be no slower than before the track.

## Read

- autobuild/steps/TS9B-common.md (all of it), autobuild/steps/TS9BS14.md ("The command")
- tools/kpi/totals.mjs (its head), tools/kpi/k3-compare.mjs (its head), tools/kpi/k3-ready.mjs
- for tuning: packages/records/src/store/rollup, packages/server/src/jobs/totals-sync.ts

## Owns

- readings: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/suites.json, docs/acceptance/k3-vs-base.json
- for tuning only: statements and batch sizes of packages/records/src/store/rollup, packages/records/src/rollup/constants.ts, the pauses and slices of totals-sync.ts

## Do not change

- tools, the K3 data set, any test, who gets an answer (`matchRollup`, the guards, the constraints)

## What the machine needs

4 cores, 15 GB of memory, about 59 GB free disk (22 December 2026). The first `pnpm kpi:k3` seeds `erp_perf` (2,000,000 records in one tenant, 200,000 in 1,000 others) and splits it: about 10 minutes. Estimated space: 15 GB, and 1 GB for each rollup (not measured yet); write the real figure under `Disk:`. Check `df -h /` first. **Under 20 GB free:** do not seed; run
`K3_STEP=TS9BS15 TS9B_STEP=TS9BS15 pnpm kpi:totals` once: it writes K3 and the three KPIs as not measured, each with its row. The step is then done with that said, without docs/acceptance/k3-vs-base.json. Type no reading.
**Never hold one shell call longer than ten minutes:** in the background with a log and a last line `TS9B-EXIT <code>`, polled as the common file shows. Nothing else runs meanwhile.

## In this order

1. `K3_STEP=TS9BS15 pnpm kpi:k3`: seeds, splits, migrates. Then `node tools/kpi/k3-ready.mjs` must exit 0.
2. `node tools/kpi/k3-compare.mjs --base <the commit before TS9BS01> --rounds 3`: the same data, the same machine, the code before the track against now (`git log --format=%H --grep='^TS9BS01' | tail -1`, then its parent). Before any rollup exists.
3. `TS9B_STEP=TS9BS15 pnpm kpi:totals --build --together --answers --lag --check --gate`. A stopped run is started again with the same command.
4. **Tuning**, only on a miss: find the largest loss first (EXPLAIN ANALYZE, the audit times), change, measure again, at most two rounds, a log row for each. A target still missed is reported as missed; the step is then done all the same.
5. `pnpm kpi:totals --clean`, then `K3_STEP=TS9BS15 pnpm kpi:k3 --gate` once more.

**When the container was replaced** `erp_perf` is gone: start again at 1. Readings in the files that are newer than the last change of code are kept; `readings` below tells which are missing.

## Done when

- `node autobuild/steps/ts9b-checks.mjs readings TS9BS15 TS9B-KT1 TS9B-KT3 TS9B-KT4 K3` passes
- `node autobuild/steps/ts9b-checks.mjs perf-clean` passes: where `erp_perf` exists it holds no rollup and its index is ready
- docs/acceptance/k3-vs-base.json has the comparison (not with too little disk space); "worse" is explained or tuned away
- after tuning only: `cases s03` to `cases s08` of ts9b-checks.mjs pass
- the report has `Verify: exit 0` and the lines `TS9B-KT1:`, `TS9B-KT3:`, `TS9B-KT4:`, `Daily check:`, `K3:`, `K3 against the start:`, `Disk:`, `Reused:`, `Deviations:`

## Out of scope

- The hosted database (docs/HUMAN_TODO.md, TS9BS19).

## For the reviewer

Read every tuning change as a change of who gets which number: the same rows, the same guards, the same order. If you change code that was measured, measure the part again. A reading that says "missed" stays.
