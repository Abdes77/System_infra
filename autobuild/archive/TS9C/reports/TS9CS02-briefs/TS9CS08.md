# TS9CS08 · The fourth shape: two group keys, measured at 2,000,000 records

## Outcome

`pnpm kpi:totals` also measures a total with two group keys, and TS9B-KT1 is met for all four shapes: p95 at most 150 ms. Where it is missed, up to two rounds of tuning were tried.

## Read

- autobuild/steps/TS9C-common.md
- tools/kpi/totals.mjs (its head, `TARGETS`, `answersReading` and the part `--answers`), tools/kpi/totals-run.ts (`questions(state)`: the list of shapes; the rollups), tools/kpi/test/totals.test.ts
- autobuild/archive/TS9B/steps/TS9BS15.md, "What the machine needs", "In this order", "When the container was replaced"; the head of tools/kpi/k3-compare.mjs
- for tuning only: packages/records/src/store/rollup/answer.ts, packages/records/src/store/totals-sql.ts

## Owns

- tools/kpi/totals.mjs, tools/kpi/totals-run.ts, tools/kpi/test/totals.test.ts
- readings the tools write: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/k3-vs-base.json
- for tuning only: the statement in answer.ts

## Do not change

- the other three shapes, their targets, the K3 data set and its harness, the rollups the tool makes, any other test; who gets an answer (`matchRollup`, the guards)

## Interfaces

- The fourth shape: sum of `price` by `status`, then `assignee`, answered by the tool's rollup B (dimensions `assignee` and `status`, measure `price`). As for the others: 200 calls after 5 to warm up, through the record store with a person's compiled policy; every call must carry `computedAt`; one answer equals the live one, else no reading.
- `TS9B-KT1` stays one entry; its `detail` names each shape with its p95, this one as `sum by two keys`. The reading is the worst of the four.
- Reuse the tool's own loop: one more entry at the **end** of `questions(state)` (the lag part takes `questions(state)[1]`), no second harness. What counts to three follows: `answersReading` (`shapes.length !== 3`), the text of `TARGETS['TS9B-KT1']`, the head comments of both files, and in totals.test.ts the made-up stages with three shapes and the expectation `[3, 3, 3]`.

## In this order

1. The tool and its test with small data.
2. `df -h /`. Under 20 GB free **and** no database `erp_perf`: do not seed; `TS9B_STEP=TS9CS08 pnpm kpi:totals --answers` then writes "not measured" itself. Type no reading. With `erp_perf` there the disk does not matter: go on.
3. `K3_STEP=TS9CS08 pnpm kpi:k3` when `node tools/kpi/k3-ready.mjs` is not 0 (it seeds `erp_perf`, about 10 minutes).
4. K3 against the code before the track, same data, same machine, before any rollup is built: `K3_STEP=TS9CS08 node tools/kpi/k3-compare.mjs --base $(git log -1 --format=%H --grep='^TS9CS02: ') --rounds 3`. A number of another container says nothing about "not worse". "Worse" (the command then exits 1, its result file is written all the same) is explained or repaired (it is this track's change to the totals path), never hidden.
5. `TS9B_STEP=TS9CS08 pnpm kpi:totals --build --answers --gate`, in the background with a log, polled in calls under ten minutes. Nothing else runs meanwhile.
6. Tuning, only on a miss: EXPLAIN ANALYZE, change, measure again, at most two rounds. A target still missed is reported as missed, and the step is then done all the same.
7. `pnpm kpi:totals --clean`

## Tests, names with these tags

- `two-keys-shape:` the list has four shapes and the small run gives the fourth a time; `two-keys-live:` an answer without `computedAt` gives no reading

## Done when

- `pnpm test tools/kpi/test` passes; if packages/records/src changed, `pnpm test:rollups` passes too (the gate runs it then)
- autobuild/kpi.json holds `TS9B-KT1` of this step (`detail` starts with `TS9CS08`), with `sum by two keys` in it, or "not measured" with the tool's reason
- docs/acceptance/k3-vs-base.json names that base commit; when it could not be seeded for lack of disk space K3 is "not measured" instead
- no worker is left running, and `erp_perf` holds no rollup
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` pass
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`, `TS9B-KT1:` (each shape's p95), `K3 against the start:` and `Tuning:`

## Out of scope

- The lag and the building time (TS9B measured them; this track does not touch upkeep). The hosted database.
