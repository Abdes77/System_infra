# TS7BS18 · Acceptance: run and record

**Needs `main` merged into this branch and TS7BS17 done.** First run
`ls autobuild/reports/TS7B-merge-main-1.md autobuild/reports/TS7B-security-review.md autobuild/reports/TS7BS17.md autobuild/specs/TS7B-JOIN.md packages/server/test/regions/closed.test.ts packages/server-admin/test/tenants/region-closed.test.ts`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. Track TS6B is not in this branch: no suite, command or number of it belongs here.

## Outcome

The track's acceptance is measured once and written down from the files; the gate reads the records and does not repeat the long runs. This step **repairs nothing**. A suite that fails is run once more alone (`pnpm accept:run --only <id>`), and both results go into the report; if it passes, go on. If it fails again: `STATUS: BLOCKED` with its name, both readings and the failing test. In this order:

1. **Suites**: two core entries at the end of tools/accept/suites.json. `regions-guard`, `"step": "TS7BS16"`, `pnpm test packages/server/test/isolation/regions.test.ts packages/db/test/regions packages/server/test/regions packages/jobs/test/region-databases.test.ts packages/jobs/test/region-loops.test.ts packages/server-admin/test/tenants/region-closed.test.ts tools/regions/test` (KRG2, and that North America is closed).
   `regions-signup`, `"step": "TS7BS15"`, `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts` (KRG3; without the variable vitest leaves the file out). It stands in place of the `e2e-regions` of the spec. Never name this step in `step`: a suite of a step that is not done counts as "not built".
2. **Room** (autobuild/CHAIN.md, "Room in the acceptance time budget"): the caps of tools/accept/run.mjs (12,600 s core, 16,200 s all) are never raised, no suite is dropped, `minPassed` stays. **Measure first**: compute, on the list as the merge of `main` left it, the sum of the timeouts of the suites without `extras` (core) and of all; numbers in older reports are void. (On 23 December 2026 `main` alone stood at 12,585 and 16,195 s: 15 and 5 s free.) Both new suites count in both sums; core has to fall by what they take beyond the free room, and only core suites help there.
   Suites with a timeout far above their last recorded time then: `kpi:k1:selftest` (54 of 300 s, an old reading: it runs the K1 suite, so run it), `rehearse:split` (278 of 600), `kpi:jobs` (304 of 600), `kpi:billing` (199 of 370), `kpi:logs` (230 of 370); for the sum of all also the `S09x:check` extras (about 73 of 180 s). Run each suite you change; every new timeout is at least 1.5 times its measured wall time. The measurements go into the report and one docs/DECISIONS.md line.
   **K1.** `kpi:k1` has 240 s and took 235 s before the merge of `main`. Only this suite may get a higher timeout: 1.5 times its measured time, when the room you free allows it. When it does not, the timeout stays at 240 s and the strict run may end the suite by time: **that is accepted with 0 leaks** (chain A, 23 December 2026). Then run `pnpm kpi:k1 --gate` alone with nothing beside it; it must exit 0. Either way the report gets a line `K1: 0 leaks (<cases, coverage>) in <s> s, <within its timeout | over 240 s, accepted>`. A leak, or a K1 that fails for any other reason than time, is `STATUS: BLOCKED`.
3. **Strict run**, over an hour, in the background and waited for: `K4_STEP=TS7BS18 pnpm accept:run --only regions-guard,regions-signup,registry,hosting,test:replica,standby,rehearse:standby,kpi:k1,kpi:k2,kpi:k4,frozen:reviewed,e2e-gate:reviewed,test:e2e,test:pwa --strict`, then `node tools/accept/run.mjs --floor`. (`git fetch --unshallow origin` first when the clone is shallow.) **This is the first run on the joined code** (this track with TS6A, TS7A, TS9A and all else in `main`) of the browser suites (`test:e2e` holds the accessibility suite too, `test:pwa` has a configuration of its own), of the slow standby tests on real pairs of clusters after TS7BS14 changed the switch (suite `standby`, which runs tools/standby/test with `ERP_SLOW_TESTS=1`) and of K4 with this track's migrations; item 4 is the first of K3 and K5 to K7. The readings that kpi.json and suites.json hold are older than that merge or were taken on `main`: none of them counts as this step's.
4. **Not worse than main**, once: `git show origin/main:autobuild/kpi.json`, then `K3_STEP=TS7BS18 pnpm kpi:k3 --gate` by itself in the background (through `accept:run` it is cut off at 600 s and takes about 587), with `node tools/kpi/k3-ready.mjs` before and after (without exit 0 the reading is "not measured"), and `K5_STEP=TS7BS18 K6_STEP=TS7BS18 pnpm accept:run --only kpi:k5,kpi:k6,kpi:k7`. The report has one line per KPI that starts `K3: `, `K5: `, `K6: `, `K7: ` with the reading, main's, and `not worse than main`, `worse than main` or `not measured: <reason>`. A KPI you could not measure gets main's entry back in autobuild/kpi.json, and the report says so.
5. **docs/KPI_LOG.md**, one row each with step `TS7BS18`: `KRG2` (cases passed of cases, 100 %) and `KRG3` (its line: passed, signup and provisioning time, database).
6. `pnpm test:split packages/server/test/isolation packages/server/test/regions packages/db/test/regions` once (the loops and the guard with several databases), and `ERP_SLOW_TESTS=1 pnpm test tools/db/test/regions-target.slow.test.ts` (in no suite).
7. The full `pnpm verify` as the **last** command: the gate reads .tmp/verify/vitest.json, and any other `tools/verify.mjs` command empties that folder. Not through the suite `verify`: that one stops at 1,000 s, on time only. From that file the report gets a line `Test time: <s>`: the seconds of this track's new test files together, and the slowest three (docs/HOWTO.md, "Keep pnpm verify under its limit").

## Read

- autobuild/CHAIN.md "A track is finished when" and "Room in the acceptance time budget"; autobuild/SPEC.md "KPIs of this track" (its step ids are void: autobuild/plan.json holds)
- tools/accept/run.mjs lines 1 to 60, the last entries of tools/accept/suites.json; docs/HOWTO.md "Check that K3's record index is ready"; the last rows of docs/KPI_LOG.md

## Owns

- tools/accept/suites.json; docs/acceptance/** and autobuild/kpi.json (written by the commands); docs/KPI_LOG.md and docs/DECISIONS.md (added lines)

## Do not change

- packages/**, apps/**, e2e/**, tools/** but suites.json, package.json, vitest.config.ts, playwright.config.ts

## Done when

- `pnpm verify` exits 0 as item 7 says, and the report has the line `Verify: exit 0 in <seconds> s`
- docs/acceptance/suites.json records both new suites and every suite of item 3 as `pass`, later than the last commit (`kpi:k1` alone may be there as ended by its limit, with the line `K1: ` of item 2; the gate runs K1 itself); `node tools/accept/run.mjs --floor` exits 0; the caps hold (`pnpm test tools/accept/test`); no suite is gone, no `minPassed` or command changed, no timeout but `kpi:k1`'s raised, each changed one at least 1.5 times its recorded time (the gate computes this)
- `node tools/checks/kpi-log.mjs KRG2` and `node tools/checks/kpi-log.mjs KRG3` exit 0
- K3, K5, K6 and K7 are at target and not worse than main's by the gate's margins, or `not measured`; the report has every reading of the KPI table with target and verdict, K3 and K5 to K7 beside main's, the timeouts measured and changed, and what was not verified (nothing hosted: Vercel, Neon, DNS; nothing with TS6B)
- no process of yours is left running

## Out of scope

Repairs of any kind; the documents (TS7BS19).
