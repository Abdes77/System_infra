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
2. **Room, before the strict run.** First the K1 run of the common file (section 1): it also gives K1's time. `kpi:k1` ran 235.4 s of its 240 s on main before this
   track's cases, so it gets at least 1.5 times what it takes now, and so do `S097:kpi:k1` and `S099:kpi:k1`, the same command at 220 s. No case is left out or skipped for time.
   The caps (core 12,600 s, with extras 16,200 s) never move; the core sum is 12,585 s, the sum with extras 16,195 s. The three new suites and `kpi:k1` are core, so the
   room must come from **core** suites (lowering one frees both sums; the extras alone cannot give it): rough need 290 s core, 610 s in all. Take it by the rule of
   autobuild/CHAIN.md, "Room in the acceptance time budget", from suites that run far under their limit. Candidates (limit / last recorded, s): `rehearse:split` 600/277.8,
   `kpi:k1:selftest` 300/53.9, `kpi:jobs` 600/303.5, `kpi:fleet` 130/18.5, `kpi:ai` 120/19.6; the figures are old, so measure each again (`rehearse:split` and `kpi:jobs` also run this track's worker); the `S09x:check` entries are no source (`pnpm check` took 114 s of 180 s on 23 December). Run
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
   `node autobuild/steps/ts6c-checks.mjs split` holds the nine names and prints every failed test. Any other failure is this track's and blocks (`STATUS: BLOCKED`), also one of the
   two tests that TS6A-F7 and TS6A-F8 saw red once: name the finding beside it, so that the rescue knows.
4. **Once, compared with main:** `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`, with `node tools/kpi/k3-ready.mjs` before and
   after (a K3 reading without a ready record index is "not measured"). For a KPI you could not measure, put main's entry back into
   `autobuild/kpi.json` (`git show $(node autobuild/steps/ts6c-checks.mjs base):autobuild/kpi.json`) and say so.
5. **KDB9** in docs/KPI_LOG.md: one row (date, `TS6CS14`, `KDB9`, queries while asleep, seconds to wake, pointers lost, how measured).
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

- `node autobuild/steps/ts6c-checks.mjs fullrun TS6CS14`, `suites`, `split`, `accepted` and `report TS6CS14` pass; `node tools/checks/kpi-log.mjs KDB9` exits 0
- the report has: `Whole suite:` (files, tests, failures, time); `Readings:` with one line per KPI K1 to K7 and KDB9 (reading, target, verdict); `Before
  (main):` with the values of K1 to K7 at the commit that `node autobuild/steps/ts6c-checks.mjs base` prints, as numbers (main's 4258035c0: K1 0, K2 100, K3 59.9 ms, K4 0, K5 6.11 s, K6 76.7 ms and 319.73 KB, K7 100; compare with the file); `Worse than main:` naming every KPI whose reading is worse, with the reason you see, or `none`;
  `Not verified:` (Neon really suspending; the hosted copy job); `Deploy:` in one line: every variable a process needs to start (expected: none), every
  start-up check (none), every migration (platform 3020 to 3023, and later ones)
- and `K1 run:`; `Split run:` with the failed tests by name, each beside the one of the nine it is, or `none`; the line `Verify: exit 0`

## Out of scope

- Repairs; documents (TS6CS15); closing.
