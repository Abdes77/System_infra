# TS7DS03 · Acceptance run of track TS7D

## Outcome

The track's acceptance suite `regions-messages` is in the acceptance list, KRG1 is read and logged, and the gate of this step
runs the commands of "A track is finished when" (autobuild/CHAIN.md) that apply to a track that touches no tenant data,
sign-in, permission, migration or screen: the browser suite at its floor, K1 and K2, the frozen-contract and browser-exception
reviews, and `regions-messages`, all with `--strict`. The gate also fails unless the independent reviews of TS7DS01 and
TS7DS02 exist. You repair nothing: all code is protected.

## Read

- autobuild/SPEC.md, "KPIs of this track"; autobuild/CHAIN.md lines 213 to 233 ("A track is finished when")
- tools/accept/run.mjs lines 1 to 30; tools/accept/suites.json (the last five entries: the shape)
- tools/accept/test/accept.test.ts lines 154 to 170 (the two limits on the sum of the time limits)
- autobuild/steps/ts7d-checks.mjs, subcommands `accept` and `krg1`; autobuild/steps/TS7D-contract.md section 1 (JSON edits)
- docs/KPI_LOG.md lines 1 to 8 and its last 3 rows; docs/DECISIONS.md, the TS7D section at its end

## Owns

- tools/accept/suites.json: one entry appended as the last of `suites`, these keys and values in this order:
  `{ "id": "regions-messages", "command": "pnpm test packages/regions", "step": "TS7DS01", "timeout": 20 }`, then
  `pnpm exec biome format --write tools/accept/suites.json`
- docs/acceptance/suites.json and autobuild/kpi.json: written only by `pnpm accept:run` and the KPI commands, never by hand
- docs/KPI_LOG.md: one row appended; docs/DECISIONS.md: two lines appended at the very end

## Do not change

- packages/**, apps/**, e2e/**, tools/checks/**, tools/kpi/**, tools/accept/run.mjs, tools/accept/test/**, .dependency-cruiser.cjs,
  package.json, vitest.config.ts, playwright.config.ts (the gate puts them back and fails the step); every other document;
  anything under autobuild/ but kpi.json

## Interfaces

- Why the limit is 20 s: the sum of every time limit, extras included, may be at most 16,200 s (`MAX_EXTRAS_TOTAL_SECONDS`,
  checked by tools/accept/test/accept.test.ts inside `pnpm verify`); main's list sums to 16,180 s. Never raise a limit, never
  shorten another suite's, never mark the entry `extras`. Closing rule (also for the merge of main at closing): if main's sum
  plus 20 is over 16,200, the `regions-messages` entry is removed again, the tests still run inside `pnpm verify` and KRG1
  stays proven by the `krg1` probe; that is recorded in docs/DECISIONS.md and told to the chain session. Now, if the sum does
  not fit, report BLOCKED with the numbers.
- The KPI_LOG row, five columns: `| <today, YYYY-MM-DD> | TS7DS03 | KRG1 | 100 % (<n> of <n>) | target met; every case of
  design part 31, 5.2 refused with its code, a rotated key list accepted, the test vector checked (autobuild/steps/ts7d-checks.mjs
  krg1 --seen; pnpm test packages/regions) |`, `<n>` from the probe's line. If it does not print n of n, write what it prints
  and `target missed`.
- DECISIONS lines: `- TS7DS03: suite regions-messages added (20 s, the room left under the 16,200 s sum; closing rule: removed
  again if main's sum leaves no room, KRG1 then proven by the krg1 probe and verify); KRG1 <n> of <n>; the browser suite, K1,
  K2 and the frozen and browser-exception reviews are run by this step's gate with --strict.` and `- TS7DS03: nothing imports
  @erp/regions, so K3 to K7 cannot change; main's readings stand and are not measured again.`
- The gate, after you: `pnpm accept:run --only regions-messages,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,test:e2e
  --strict` (about 45 minutes), `node tools/accept/run.mjs --floor`, the `accept` probe (the suite entry against the plan
  commit, the readings, `autobuild/reports/TS7DS01.review.md` and `TS7DS02.review.md` present and not empty), `krg1 --seen` and
  `node tools/checks/kpi-log.mjs KRG1`. Do not run the long suites yourself; they do not fit your ten minutes per command, and
  the gate's run is the one recorded in docs/acceptance/suites.json.
- When something fails inside a suite (test:e2e, kpi:k1, kpi:k2, frozen:reviewed, e2e-gate:reviewed, regions-messages) or a
  review report is missing, rather than in the files you own: write `STATUS: BLOCKED`, naming the suite or report and its
  reading. Do not try to repair it.

## Done when

- `pnpm verify` exits 0 (it runs tools/accept/test/accept.test.ts against the new entry)
- `pnpm accept:run --only regions-messages --strict` exits 0 and records `pass` in docs/acceptance/suites.json
- `node --import tsx autobuild/steps/ts7d-checks.mjs krg1 --seen` prints `KRG1: <n> of <n> …`
- `node tools/checks/kpi-log.mjs KRG1` exits 0
- `git diff --stat` lists only tools/accept/suites.json, docs/acceptance/suites.json, docs/KPI_LOG.md, docs/DECISIONS.md and
  autobuild/kpi.json (if written)

## Out of scope

- docs/BUILD_REPORT.md, ARCHITECTURE, HOWTO, THREAT_MODEL (TS7DS04); any repair of code (report what failed instead)
