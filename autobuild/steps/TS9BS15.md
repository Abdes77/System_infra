# TS9BS15 · Acceptance

## Outcome

The finished track is measured on the final code. The report says plainly what is met, what is missed and what is not verified.

## Read

- autobuild/steps/TS9B-common.md, section 1 and 4
- autobuild/SPEC.md "KPIs of this track"; autobuild/steps/TS9BS13.md "What the machine needs"
- the readings of main: `git fetch origin main && git show origin/main:autobuild/kpi.json`
- `grep -h -A 8 "Not checked:\|TS9B-KT" autobuild/reports/TS9BS1[34].md`

## Owns

- what the commands write: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/suites.json; docs/DECISIONS.md (added lines)

## Do not change

- all code, tests, tools and documents. This step repairs nothing.

## Run in this order, one at a time, each to its end, in the background with polls under ten minutes

1. `git fetch --unshallow origin 2>/dev/null; pg_ctlcluster 16 main start; pnpm db:setup`
2. `K4_STEP=TS9BS15 pnpm accept:run --only test:legacy,test:rollups,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` (about 15 minutes)
3. `pnpm accept:run --only test:e2e --strict` (about 35 minutes; it starts and stops its own servers)
4. `K3_STEP=TS9BS15 pnpm accept:run --only kpi:k3 --strict`; before and after it `node tools/kpi/k3-ready.mjs` (without exit 0 the reading is "not measured")
5. `TS9B_STEP=TS9BS15 pnpm kpi:totals --gate` (up to about an hour)
6. `K5_STEP=TS9BS15 K6_STEP=TS9BS15 pnpm accept:run --only kpi:k5,kpi:k6,kpi:k7`
7. TS9B-KT2: the line `TS9B-KT2:` of the slow oracle (`ERP_SLOW_TESTS=1 pnpm exec vitest run packages/records/test/rollup/oracle.slow.test.ts --reporter=default`), a row `| <date> | TS9BS15 | TS9B-KT2 | ... |` in docs/KPI_LOG.md and the entry in autobuild/kpi.json in the form of its neighbours
8. the full `pnpm verify` as the **last** command, as the common file shows. The gate reads its record in `.tmp/verify/`; any later verify command would empty it. Never as suite `verify` of `accept:run`: that stops at 1,000 s.

A KPI command whose step variable does not exist writes the current step by itself. A suite that fails on a test the track cannot touch: run that test alone; if it passes, run the suite once more and say so. A red test of the track, a K1, K2 or K4 miss, a difference in
TS9B-KT2, a red browser suite: `STATUS: BLOCKED`. A missed speed target (K3, K5 to K7, TS9B-KT1, KT3, KT4) is reported with its reading and that of main, not BLOCKED; so is a KPI recorded as "not measured", with its reason.

## Done when

- the line `Verify: exit 0`, and `Whole suite:` with files, tests, failures and time of that run
- the lines `TS9B-KT1:` to `TS9B-KT4:` and `K1:` to `K7:` (reading, target, met or missed), `Before (main):`, `Not verified:`
- `Deploy: migration 3200 (tenant, additive, three new tables and four functions); no new variable; nothing runs until the feature totals.rollups is on, except one daily read per tenant`, corrected if the code says otherwise
- `node autobuild/steps/ts9b-checks.mjs fullrun TS9BS15`, `scope TS9BS15` and `readings TS9BS15 TS9B-KT1 TS9B-KT2 TS9B-KT3 TS9B-KT4 K3` pass
- one line `- TS9BS15: ...` in docs/DECISIONS.md: the full `pnpm verify` ran to its end in this step, with its exit code and time; the gate checked its record and did not repeat it
- no server is running

## Out of scope

- Documents (TS9BS16). The merge of main and the pull request (closing).
