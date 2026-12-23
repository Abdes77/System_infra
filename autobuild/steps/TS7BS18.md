# TS7BS18 · Acceptance: run and record

**Needs TS6A, TS7A and TS6B merged into this branch, and TS7BS16b done.** First run
`ls packages/db/src/registry-write.ts packages/db/src/migrate-targets.ts packages/db/src/create.ts packages/db/src/hosts/regions.ts tools/db/create.mjs`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. TS6B's names were read on its branch and in its plan on 23 December 2026, compared again in autobuild/reports/TS7B-name-check-2.md; where the merged code differs, the code wins and the difference goes under "Deviations".

## Outcome

The track's acceptance is measured once and written down from the files; the gate reads the records and does not repeat the long runs. This step **repairs nothing**. A suite that fails is run once more alone (`pnpm accept:run --only <id>`), and both results go into the report; if it passes, go on. If it fails again: `STATUS: BLOCKED` with its name, both readings and the failing test. In this order:

1. **Suites**: two core entries at the end of tools/accept/suites.json. `regions-guard`, `"step": "TS7BS16"`, `pnpm test packages/server/test/isolation/regions.test.ts packages/db/test/regions packages/server/test/regions packages/jobs/test/region-databases.test.ts` (KRG2).
   `regions-signup`, `"step": "TS7BS15"`, `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts` (KRG3; without the variable vitest leaves the file out). It stands in place of the `e2e-regions` of the spec. Never name this step in `step`: a suite of a step that is not done counts as "not built".
2. **Room** (autobuild/CHAIN.md, "Room in the acceptance time budget"): the caps of tools/accept/run.mjs are never raised, no suite is dropped, `minPassed` stays. There are two caps and both new suites count in both: first compute, on the merged list, the sum of the timeouts of the suites without `extras` (core) and of all. **Core** has to fall by what the new two take beyond its free room, and only core suites help there. On 23 December 2026, with TS6A and TS7A merged, core stood at 12,275 of 12,600 s and all at 16,180 of 16,200 (20 s free; TS6B adds suites of its own), and there was room in `kpi:k1:selftest` (54 of 300 s), `rehearse:split` (278 of 600), `kpi:jobs` (304 of 600), `kpi:billing` (202 of 370) and `kpi:logs` (230 of 370); `records:slow` and `kpi:rollout` have been used already. **All** has to fall by the rest, for which the `S09x:check` extras (about 73 of 200 s) help too. After the merge of T12D (6c0367db) core stood at 12,365 s and all suites at 16,190 s, 10 s below the cap: measure, do not assume.
   Only `kpi:k1` may get a higher timeout, if this track's cases made it longer. Run each suite you change; every new timeout is at least 1.5 times its measured wall time. The measurements go into the report and one docs/DECISIONS.md line.
3. **Strict run**, over an hour, in the background and waited for: `K4_STEP=TS7BS18 pnpm accept:run --only regions-guard,regions-signup,registry,hosting,standby,rehearse:standby,kpi:k1,kpi:k2,kpi:k4,frozen:reviewed,e2e-gate:reviewed,test:e2e,test:pwa --strict`, then `node tools/accept/run.mjs --floor`. (`git fetch --unshallow origin` first when the clone is shallow.) This is the first run of the browser suites on this track's code joined to TS6A, TS7A and TS6B (`test:e2e` holds the accessibility suite too, `test:pwa` has a configuration of its own), and item 4 the first of K3, K5, K6 and K7: the readings kpi.json and suites.json hold are older than those merges, and none of them counts as this step's.
4. **Not worse than main**, once: `git show origin/main:autobuild/kpi.json`, then `K3_STEP=TS7BS18 pnpm kpi:k3 --gate` by itself in the background (through `accept:run` it is cut off at 600 s and takes about 587), with `node tools/kpi/k3-ready.mjs` before and after (without exit 0 the reading is "not measured"), and `K5_STEP=TS7BS18 K6_STEP=TS7BS18 pnpm accept:run --only kpi:k5,kpi:k6,kpi:k7`. The report has one line per KPI that starts `K3: `, `K5: `, `K6: `, `K7: ` with the reading, main's, and `not worse than main`, `worse than main` or `not measured: <reason>`. A KPI you could not measure gets main's entry back in autobuild/kpi.json, and the report says so.
5. **docs/KPI_LOG.md**, one row each with step `TS7BS18`: `KRG2` (cases passed of cases, 100 %) and `KRG3` (its line: passed, signup and provisioning time, database).
6. `pnpm test:split packages/server/test/isolation packages/server/test/regions packages/db/test/regions` once (the loops and the guard with several databases).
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
- docs/acceptance/suites.json records both new suites and every suite of item 3 as `pass`, later than the last commit; `node tools/accept/run.mjs --floor` exits 0; the caps hold (`pnpm test tools/accept/test`); no suite is gone, no `minPassed` or command changed, no timeout but `kpi:k1`'s raised, each changed one at least 1.5 times its recorded time (the gate computes this)
- `node tools/checks/kpi-log.mjs KRG2` and `node tools/checks/kpi-log.mjs KRG3` exit 0
- K3, K5, K6 and K7 are at target and not worse than main's by the gate's margins, or `not measured`; the report has every reading of the KPI table with target and verdict, K3 and K5 to K7 beside main's, the timeouts measured and changed, and what was not verified (nothing hosted: Vercel, Neon, DNS)
- no process of yours is left running

## Out of scope

Repairs of any kind; the documents (TS7BS19).
