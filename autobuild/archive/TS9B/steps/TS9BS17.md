# TS9BS17 · Acceptance: the readings

## Outcome

Every KPI that takes the volume data or a browser is read on the final code. The tools write the numbers; the report repeats them and says what is met, missed and not measured.

## Read

- autobuild/steps/TS9B-common.md, sections 1 and 4; autobuild/SPEC.md "KPIs of this track"
- autobuild/steps/TS9BS15.md, "What the machine needs" and "When the container was replaced"
- the readings of main: `git fetch origin main && git show origin/main:autobuild/kpi.json`

## Owns

- what the commands write: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance (suites.json, k3-vs-base.json); docs/DECISIONS.md (added lines)

## Do not change

- all code, tests, tools and documents. This step repairs nothing and types no reading.

## Run in this order, one at a time, each to its end, in the background with polls under ten minutes

1. `pg_ctlcluster 16 main start; pnpm db:setup; df -h /` (under 20 GB free: as TS9BS15 says, with `TS9BS17` as the step; then only the exactness part of 4, and 6)
2. `node tools/kpi/k3-ready.mjs`. If it is not 0: `K3_STEP=TS9BS17 pnpm kpi:k3` directly, which seeds; the suite's own limit of 600 s is too short for that. Then again.
3. `K3_STEP=TS9BS17 pnpm accept:run --only kpi:k3 --strict`, and `k3-ready.mjs` once more
4. `TS9B_STEP=TS9BS17 pnpm kpi:totals --build --answers --lag --gate`, then `TS9B_STEP=TS9BS17 pnpm kpi:totals --exactness --gate`, then `pnpm kpi:totals --clean`
5. only if TS9BS16 changed product code: `node tools/kpi/k3-compare.mjs --base <the commit before TS9BS01> --rounds 3`
6. `K5_STEP=TS9BS17 K6_STEP=TS9BS17 pnpm accept:run --only kpi:k5,kpi:k6,kpi:k7`

**On a retry** keep what is there: `readings TS9BS17 <ids>` names what is missing or older than the last change of code; run only that.

A missed target (K3, K5 to K7, TS9B-KT1, KT3, KT4) is reported with its reading and that of main, not BLOCKED; so is a KPI recorded as "not measured" by a tool, with its reason. A difference in TS9B-KT2 is `STATUS: BLOCKED`.

## Done when

- `node autobuild/steps/ts9b-checks.mjs readings TS9BS17 TS9B-KT1 TS9B-KT2 TS9B-KT3 TS9B-KT4 K3 K5 K6` passes
- `node autobuild/steps/ts9b-checks.mjs scope TS9BS17` and `perf-clean` pass
- the report has the lines `TS9B-KT1:` to `TS9B-KT4:`, `K3:`, `K5:`, `K6:`, `K7:` (reading, target, met or missed), `Before (main):`, `Not measured:`
- no server and no worker is running

## Out of scope

- The suites and the full verify (TS9BS18).
