# TS6CS14b · Acceptance: run and record

## Outcome

The finished track is measured and written down, on the current `main` (the orchestrator merged it just before this
step). This step has no review and **repairs nothing**: a failing suite fails the gate and goes to the rescue. Never
change product code, a test or a tool. The gate does not run the suites again: it reads their records.

**Second time.** The first run (its report: autobuild/reports/TS6CS14.first.md) met everything but `kpi:jobs` (repaired in the tool by TS6CS14a) and
one test of the split run. Main was merged again since. Use the first run's measurements as the starting point, but every timeout you set is judged by a time recorded now.
**Before the first command** rebuild the local databases, all but `erp_perf`, as the common file says under migrations: they grow with every run and slow everything.

1. **Suites.** Three entries in `tools/accept/suites.json`, core (no `extras`), none with a `minPassed`:
   `sleep` (`pnpm test packages/jobs/test/sleep.test.ts packages/jobs/test/sleep-others.test.ts`, step `TS6CS09a`), `worker-registry` (`pnpm test
   packages/jobs/test/registry-databases.test.ts packages/server/test/isolation/registry-worker.test.ts`, step `TS6CS08`),
   `backup-registry` (`pnpm test tools/backup/test/registry.test.ts`, step `TS6CS12`). Leave out what a step that was not built would have
   made (`autobuild/state.json`). Each timeout is at least 1.5 times its measured wall time.
2. **Room, before the strict run.** First the K1 run of the common file (section 1): it also gives K1's time. K1 took 289 s on this machine on the merged code against main's limit of 240 s: give `kpi:k1`, `S097:kpi:k1` and `S099:kpi:k1` at least 1.5 times what it takes now (about 434 s). No case is left out or skipped for time.
   The caps (core 12,600 s, with extras 16,200 s) never move. The sums now are core 12,600 (full) and all 16,120, so about 314 s of core and 742 s in all are needed, less the 80 s that are free. Core room comes only from core suites, by the rule of
   autobuild/CHAIN.md, "Room in the acceptance time budget". What the first run measured (seconds taken, limit now -> its limit): core `rehearse:split` 288.4, 600 -> 450; `kpi:jobs` 332.1, 600 -> 500 (TS6CS14a made it a few seconds longer);
   `kpi:fleet` 52.3, 100 -> 90; `kpi:ai` 19.8, 60 -> 40; `signin:takeover` 20.1, 75 -> 40; the suites of sign-in routes 8.9, existing sessions 9.2 and library facts 9.6, 75 -> 25 (ids in the file): about 475 s. Extras: S093 puck 9.5, 120 -> 40;
   S095 csv 25.7, 60 -> 50; S096 ai 48.1, 120 -> 80; S099 search 17.5, 120 -> 40; S099 contract 22.8, 120 -> 40: 290 s. Lower only as many as are needed, and record a new time for each. The line `TS6CS14:` of the first run is not in
   docs/DECISIONS.md any more or tells limits that are not in the file: your line says it replaces it.
   `kpi:k1:selftest` (300 s) runs the isolation folder five times and cannot pass in its limit, on main neither: leave its limit, do not run it, and put main's entry of docs/acceptance/suites.json where it is; it is a finding for the keeper. Run
   each one you lower with `pnpm accept:run --only <ids>`, keep its timeout at least 1.5 times its wall time, never touch `minPassed`, nor `test:split` in any way. The
   measurements stand in the report and one line in docs/DECISIONS.md. `suites` compares every changed or new timeout with the recorded time.
3. **Strict run,** in the background, awaited: `pnpm accept:run --only sleep,worker-registry,backup-registry,kpi:k1,kpi:k2,kpi:k4,kpi:jobs,frozen:reviewed,e2e-gate:reviewed --strict`
   (without a suite you left out: an unknown name stops the command). If `kpi:k1` misses here, its case is unknown: do the K1 run again and name it.
   If `kpi:k4` misses, keep its whole output in the report. One known cause lies in main (packages/server/src/shutdown.ts resets a request that has arrived while build A stops: one or two
   requests, all `proxy: A failed: read ECONNRESET`, 0 jobs lost). Say whether every failed request fits that; the step is then `STATUS: BLOCKED` all the same: never repeat K4 until it is green.
   **Then `pnpm test:split` once, outside `accept:run`**, in the background with nothing beside it (over 1,800 s; its suite allows 960 s, and on main itself nine tests fail,
   finding TS6A-F5). Wait for it with the loop of the common file, section 2, on this log:
   (whole runs only, never `--shard`)
   `nohup sh -c 'pnpm test:split --reporter=json --outputFile=.tmp/ts6c-split.json > .tmp/ts6c-split.log 2>&1; echo "TS6C-EXIT $?" >> .tmp/ts6c-split.log' >/dev/null 2>&1 &`
   `node autobuild/steps/ts6c-checks.mjs split` holds the nine names and prints every failed test. Any other failure is this track's and blocks (`STATUS: BLOCKED`), with one exception, by the rule of autobuild/CHAIN.md
   "Keep going" (flaky tests outside the track go to the findings): a test in a file this track does not change, that autobuild/FINDINGS.md already names as unsteady (TS6A-F7, TS6A-F8, TS6C-09b-1), and that passes
   alone in split mode right after (`pnpm test:split <file>`). The report then has the line `Known unsteady: <file> | <finding id> | alone: passed`, and the probe checks it.
4. **Once, compared with main:** `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`, with `node tools/kpi/k3-ready.mjs` before and
   after (a K3 reading without a ready record index is "not measured"). For a KPI you could not measure, put main's entry back into
   `autobuild/kpi.json` (`git show $(node autobuild/steps/ts6c-checks.mjs base):autobuild/kpi.json`) and say so.
5. **KDB9** in docs/KPI_LOG.md: one row (date, `TS6CS14b`, `KDB9`, queries while asleep, seconds to wake, pointers lost, how measured).
6. **Last command of all:** the full `pnpm verify` as the common file says; the gate reads its record in `.tmp/verify/`, and any
   other verify command would empty it.

The browser suite (`pnpm test:e2e`) runs at the track's closing; this track changes no screen.

## Read

- autobuild/steps/TS6C-common.md: "K1" in section 1, sections 2 and 3; autobuild/SPEC.md "KPIs of this track"
- autobuild/CHAIN.md "Room in the acceptance time budget"; three entries of tools/accept/suites.json (`grep -n -A 6 'S093:check\|"kpi:jobs"'`)
- docs/HOWTO.md "Check that K3's record index is ready"; `tail -n 5 docs/KPI_LOG.md`
- `grep -h "^KDB9:\|^Load:\|^Deviations:\|^Decided:" autobuild/reports/TS6CS*.md`

## Owns

- tools/accept/suites.json, docs/acceptance/** (written by `pnpm accept:run`), autobuild/kpi.json (written by the KPI commands), docs/KPI_LOG.md, docs/DECISIONS.md (added lines)

## Do not change

- packages/**, apps/**, e2e/**, tools/** but the one file above, package.json

## Done when

- `node autobuild/steps/ts6c-checks.mjs fullrun TS6CS14b`, `suites`, `split`, `accepted` and `report TS6CS14b` pass; `node tools/checks/kpi-log.mjs KDB9` exits 0
- the report has: `Whole suite:` (files, tests, failures, time); `Readings:` with one line per KPI K1 to K7 and KDB9 (reading, target, verdict); `Before
  (main):` with the values of K1 to K7 at the commit that `node autobuild/steps/ts6c-checks.mjs base` prints, as numbers (main's 3dc414200: K1 0, K2 100, K3 57.2 ms, K4 0, K5 7.86 s, K6 102.9 ms and 331.26 KB, K7 100; compare with the file); `Worse than main:` naming every KPI whose reading is worse, with the reason you see, or `none`;
  `Not verified:` (Neon really suspending; the hosted copy job); `Deploy:` in one line: every variable a process needs to start (expected: none), every
  start-up check (none), every migration (platform 3020 to 3023, and later ones)
- and `K1 run:`; `Split run:` with the failed tests by name, each beside the one of the nine it is, or `none`; the line `Verify: exit 0`

## Out of scope

- Repairs; documents (TS6CS15); closing.
