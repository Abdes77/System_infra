# TS7ES12 · Acceptance: run and record

## Outcome
The track is measured once and written down from the files. This step repairs nothing. A suite that fails is run once more alone; if it fails again: `STATUS: BLOCKED` with its name, both readings and the failing test. In this order:

1. **Room.** No suite is added and no command or `minPassed` changes: the new tests lie in folders that suite `regions-guard` already runs (packages/db/test/regions, packages/server/test/regions). Its time grows. Measure it (`pnpm accept:run --only regions-guard`); its new timeout is at least 1.5 times that. The caps that tools/accept/test/accept.test.ts holds are never raised. Read today's figures first: the sum of the core timeouts in tools/accept/suites.json against the cap, and for each suite its timeout against 1.5 times its longest passed time in docs/acceptance/suites.json. When the room left is too small, lower the suites with the most to spare, run each one you lower, and leave at least 1.5 times its measured time. The figures go into the report, one docs/DECISIONS.md line and the "ready" message; wait for nobody.
2. **Strict run**, in the background and waited for: `K4_STEP=TS7ES12 pnpm accept:run --only regions-guard,regions-signup,regions-messages,registry,hosting,test:replica,standby,rehearse:standby,kpi:k1,kpi:k2,kpi:k4,frozen:reviewed,e2e-gate:reviewed,test:e2e,test:pwa --strict`, then `node tools/accept/run.mjs --floor`. (`git fetch --unshallow origin` first when the clone is shallow.)
3. **The full measure**, alone and in the background (about 20 minutes): `KPI_STEP=TS7ES12 pnpm kpi:regions --gate --log`, output in `.tmp/ts7e-kpi-regions.log`. It writes the rows KRG4, KRG5, KRG7, KRG10, KRG11. Add the rows KRG2, KRG3 and KRG6 by hand from their runs.
4. `pnpm test:e2e:regions` once.
5. **Not worse than main**: `K3_STEP=TS7ES12 pnpm kpi:k3 --gate` alone, with `node tools/kpi/k3-ready.mjs` before and after (without exit 0: "not measured"), and `K5_STEP=TS7ES12 K6_STEP=TS7ES12 pnpm accept:run --only kpi:k5,kpi:k6,kpi:k7`. One line per KPI, starting `K3: `, `K5: `, `K6: `, `K7: `: reading, main's (`git show origin/main:autobuild/kpi.json`), and `not worse than main`, `worse than main` or `not measured: <reason>`. A KPI not measured keeps main's entry.
6. `pnpm test:split packages/server/test/isolation packages/server/test/regions packages/db/test/regions` once.
7. The full `pnpm verify` as the **last** command: the gate reads .tmp/verify/vitest.json, which any other `tools/verify.mjs` command empties. From that file a line `Test time: <s>`: the seconds of this track's new test files, and the slowest three.

## Read
- autobuild/CHAIN.md "A track is finished when" and "Room in the acceptance time budget"; autobuild/SPEC.md "KPIs of this track"
- tools/accept/run.mjs lines 1 to 60, tools/accept/suites.json; docs/HOWTO.md "Check that K3's record index is ready"; the last rows of docs/KPI_LOG.md

## Owns
- tools/accept/suites.json (timeouts only); docs/acceptance/** and autobuild/kpi.json (written by the commands); docs/KPI_LOG.md, docs/DECISIONS.md (added lines)

## Do not change
- packages/**, apps/**, e2e/**, tools/** but suites.json, package.json, the configurations

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES12: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- No hosted service is touched. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- `pnpm verify` exits 0 as item 7 says, and the report has the line `Verify: exit 0 in <seconds> s`
- docs/acceptance/suites.json has every suite of item 2 as `pass`, later than the last commit; `node tools/accept/run.mjs --floor` and `pnpm test tools/accept/test` exit 0
- docs/KPI_LOG.md has a row with step `TS7ES12` for each of KRG2 to KRG7, KRG10 and KRG11 (older rows of TS7B do not count)
- K3, K5, K6 and K7 are not worse than main's by the gate's margins, or `not measured`
- the report has every KPI with target and verdict, each timeout measured and changed, and what was not verified (nothing hosted: Vercel, Neon, a real distance between regions; nothing with TS6B)
- no process of yours is left running

## Out of scope
Repairs of any kind; the documents (TS7ES13).
