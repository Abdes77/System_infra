# TS6CS14 · Acceptance: run and record (needs TS6A in main)

## Outcome

The finished track is measured and written down, on the current `main` (the orchestrator merged it just before this
step). This step has no review and **repairs nothing**: a failing suite fails the gate and goes to the rescue. Never
change product code, a test or a tool. The gate does not run the suites again: it reads their records.

1. **Suites.** Three entries in `tools/accept/suites.json`, core (no `extras`), none with a `minPassed`:
   `sleep` (`pnpm test packages/jobs/test/sleep.test.ts packages/jobs/test/sleep-others.test.ts`, step `TS6CS09a`), `worker-registry` (`pnpm test
   packages/jobs/test/registry-databases.test.ts packages/server/test/isolation/registry-worker.test.ts`, step `TS6CS08`),
   `backup-registry` (`pnpm test tools/backup/test/registry.test.ts`, step `TS6CS12`). Leave out what a step that was not built would have
   made (`autobuild/state.json`). Each timeout is at least 1.5 times its measured wall time.
2. **Room.** The caps (core 12,600 s, with extras 16,200 s) never move and the sum with extras is at its cap. Take what the
   new suites need from suites that run far under theirs (the `S09x:check` entries run `pnpm check`): run each one you
   lower, keep its timeout at least 1.5 times its wall time, never touch `minPassed`. The measurements stand in the report and one line in docs/DECISIONS.md.
3. **Strict run,** in the background, awaited: `pnpm accept:run --only sleep,worker-registry,backup-registry,test:split,kpi:k1,kpi:k2,kpi:k4,kpi:jobs,frozen:reviewed,e2e-gate:reviewed --strict`
   (without a suite you left out: an unknown name stops the command).
4. **Once, compared with main:** `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`, with `node tools/kpi/k3-ready.mjs` before and
   after (a K3 reading without a ready record index is "not measured"). For a KPI you could not measure, put main's entry back into
   `autobuild/kpi.json` (`git show $(node autobuild/steps/ts6c-checks.mjs base):autobuild/kpi.json`) and say so.
5. **KDB9** in docs/KPI_LOG.md: one row (date, `TS6CS14`, `KDB9`, queries while asleep, seconds to wake, pointers lost, how measured).
6. **Last command of all:** the full `pnpm verify` as the common file says; the gate reads its record in `.tmp/verify/`, and any
   other verify command would empty it.

The browser suite (`pnpm test:e2e`) runs at the track's closing; this track changes no screen.

## Read

- autobuild/steps/TS6C-common.md sections 2 and 3; autobuild/SPEC.md "KPIs of this track"
- autobuild/CHAIN.md "Room in the acceptance time budget"; three entries of tools/accept/suites.json (`grep -n -A 6 'S093:check\|"kpi:jobs"'`)
- docs/HOWTO.md "Check that K3's record index is ready"; `tail -n 5 docs/KPI_LOG.md`
- `grep -h "^KDB9:\|^Load:\|^Deviations:\|^Decided:" autobuild/reports/TS6CS*.md`

## Owns

- tools/accept/suites.json, docs/acceptance/** (written by `pnpm accept:run`), autobuild/kpi.json (written by the KPI commands), docs/KPI_LOG.md, docs/DECISIONS.md (added lines)

## Do not change

- packages/**, apps/**, e2e/**, tools/** but the one file above, package.json

## Done when

- `node autobuild/steps/ts6c-checks.mjs fullrun TS6CS14`, `suites`, `accepted` and `report TS6CS14` pass; `node tools/checks/kpi-log.mjs KDB9` exits 0
- the report has: `Whole suite:` (files, tests, failures, time); `Readings:` with one line per KPI K1 to K7 and KDB9 (reading, target, verdict); `Before
  (main):` with main's values of K1 to K7 as numbers; `Worse than main:` naming every KPI whose reading is worse, with the reason you see, or `none`;
  `Not verified:` (Neon really suspending; the hosted copy job); `Deploy:` in one line: every variable a process needs to start (expected: none), every
  start-up check (none), every migration (platform 3020 to 3023, and later ones)
- the line `Verify: exit 0`

## Out of scope

- Repairs; documents (TS6CS15); closing.
