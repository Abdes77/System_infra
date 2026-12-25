STATUS: BLOCKED

Every run of the brief was made and recorded. Two things are red, and nothing was repaired or run again to get them green.

1. `kpi:jobs` missed in the strict run: KJ2 p95 3.01 s against a target of 3 s (max 5.31 s). `lost 0, twice 0`, KJ3 1.43 s met. The same command passed earlier in this step (KJ2 p95 1.49 s, the room run), and docs/KPI_LOG.md shows 1.26 to 2.81 s before. The cause was not traced; a near-limit timing is likely, a slowdown of this track is not excluded.
2. `pnpm test:split` has one failure outside the nine of TS6A-F5: `packages/server-admin/test/plans/billing-policies.test.ts`, "edits default with the values it has; there is no procedure that removes a policy". It passes alone (9 of 9 with `pnpm test:split <file>`). It is the known shared-list race, findings TADF-04b-1, TS7A-F2 and TS6C-09b-1 (the file compares the whole list of plans while other files add plans). No file of it or of `packages/server-admin/src/plans` is changed by this track.

## Done when

- `node autobuild/steps/ts6c-checks.mjs suites`: fails with one line, `suite "kpi:jobs" has no passed run newer than the last commit to judge its timeout by` (item 1). Core sum 12,390 s of 12,600, with extras 16,170 s of 16,200.
- `node autobuild/steps/ts6c-checks.mjs split`: fails with one line, the `NEW:` test of item 2; the nine others print `fails on main too`.
- `node autobuild/steps/ts6c-checks.mjs accepted`: not run after this report; it cannot pass, `suite "kpi:jobs": fail` (item 1).
- `node autobuild/steps/ts6c-checks.mjs fullrun TS6CS14`: the full run is green and newer than the last commit; before this report existed the check's only complaint was the missing `Verify:` line. Not run after.
- `node autobuild/steps/ts6c-checks.mjs report TS6CS14`: cannot pass, it needs `STATUS: DONE`.
- `node tools/checks/kpi-log.mjs KDB9`: `kpi-log ok: row for KDB9`, exit 0.

K1 run: 2832 cases, 0 failed

Split run: 1835 files, 73,098 tests, 73,045 passed, 10 failed, 43 pending, 2183 s. Failed:
- sql-isolation "with no tenant set, on a fresh connection ..." : known 1 of 9 (TS6A-F5, 5 s time limit)
- sql-isolation "with no tenant set, on a connection that just served a tenant ..." : known 2 of 9
- sql-isolation "with tenant A set ..." : known 3 of 9
- sql-isolation "with a tenant without rows set ..." : known 4 of 9
- ready-route "a queue whose reads never answer is closed at its deadline" : known 5 of 9
- ready-route "lag is the oldest wait of the client queues and the due pointers; dead jobs are the last hour outside staff" : known 6 of 9
- ready-route "a rejected queue read gives null for both, logged once and scrubbed, and the queue is closed" : known 7 of 9
- 1415_money_default_entity "a run stopped on B resumes after A, finishes B and writes nothing twice" : known 8 of 9
- default-entities "runs as a command against the test target for one tenant" : known 9 of 9
- billing-policies "edits default with the values it has; there is no procedure that removes a policy" : NEW, none of the nine (TS6C-09b-1)

Whole suite: files 1808 passed and 27 skipped of 1835; tests 72,872 passed and 50 skipped of 72,922; failures 0; time 2141 s (`pnpm verify`, `verify: ok in 2143.5 s`)

Verify: exit 0

Readings:
- K1: 0 (target 0 leaks, at least 40 cases): met
- K2: 100 (target 100 % of at least 500 cases; 19,052 of 19,052): met
- K3: 47.7 ms list p95, grouped total 697.2 ms (targets 300 and 1000 ms): met
- K4: 0 failed of 5410 requests, 0 jobs lost or run twice (target 0 of at least 5,000): met
- K5: 6.74 s signup, provisioning 1.12 s (targets 60 and 5 s): met
- K6: 73.8 ms navigation p95 (target 150): met
- K6: 321.27 kB shell gzip (target 350): met
- K7: 100 (target 100 %, 70 of 70): met
- KDB9: 0 queries while asleep, awake 10 s after a touch, 0 pointers lost (targets 0, 10 s, 0): met (suite `sleep`, passed in the strict run)

Before (main):
- K1: 0
- K2: 100
- K3: 59.9
- K4: 0
- K5: 6.11
- K6: 76.7
- K6: 319.73
- K7: 100

Worse than main:
- K5: 6.74 s against 6.11 s. Likely run-to-run noise (readings of 6.65 and 7.17 s in docs/KPI_LOG.md on 22 and 23 December).
- K6: shell 321.27 kB against 319.73 kB (navigation is better). This track changes nothing under apps/client, packages/ui, blocks, api-contract or config (`git diff 4258035c0 HEAD` is empty there); main's recorded reading is older than main's code.
- Not a KPI value, but seen: K3's grouped total 697.2 ms against 553.3 ms (inside 1000 ms), and K4's latency p50 7568 ms, p95 10163 ms against 132 and 3167 ms on main, with 0 failed requests. The K4 latency is the highest in today's rows of docs/KPI_LOG.md (p50 59 to 1239 ms before); the cause was not traced and should be looked at.

Not verified: Neon really suspending; the hosted copy job.

Deploy: variables a process needs to start: none; start-up checks: none; migrations: platform 3020 to 3023 (no later ones).

## Room in the time budget (seconds under `accept:run`, limit old -> new)

- rehearse:split 288.4: 600 -> 450
- kpi:jobs 326.3 (332.1 in the strict run): 600 -> 500
- kpi:fleet 52.3: 130 -> 90
- kpi:ai 19.8: 120 -> 40
- signin:takeover 20.1: 75 -> 40; signin:routes 8.9, existing-sessions 9.2, library-facts 9.6: 75 -> 25
- extras: S093 puck 9.5: 120 -> 40; S095 csv 25.7: 120 -> 50; S096 ai 48.1: 120 -> 80 (a first try at 40 timed out); S099 search 17.5: 120 -> 40; S099 contract 22.8: 120 -> 40
- raised: kpi:k1, S097:kpi:k1, S099:kpi:k1 (303.1; 240 s timed out before): 240/220/220 -> 480
- new: sleep 25.3 -> 45; worker-registry 20.9 -> 45; backup-registry 13.9 -> 30
- measured, not changed: rehearse:restore 40.8 (70), rehearse:recovery 41.8 (60)

## For the rescue

- `kpi:k1:selftest` (core, 300 s) timed out at 300.1 s and its entry in docs/acceptance/suites.json now says `fail`. It was not lowered. tools/kpi/k1-selftest.mjs runs the whole isolation folder five times, and one run takes about 276 s here, so it needs far more than 300 s (the old record of 53.9 s is from a much smaller folder). It is not in this step's strict run, but the closing run will meet it, and the room for it has to be found (about 2,000 s by the 1.5 times rule).
- `kpi:k3`: the first run ended at its 600 s limit while it was still building the volume data in erp_perf (`k3-ready` before it: cannot check). The second run, with the index ready before and after, passed in 91.9 s. docs/acceptance/suites.json holds the second.
- docs/KPI_LOG.md and autobuild/kpi.json also got the rows the KPI commands write (KJ, KF, KS, KX). The KJ values now in kpi.json are those of the strict run (KJ2 `pass: false`).

Rule 14: nothing generic in this step

Decided: the one line `TS6CS14` at the end of docs/DECISIONS.md (which limits were lowered and raised, with the measurements).

Deviations: room was taken from extras suites and from the sign-in suites besides the brief's candidates, because `kpi:k1` needs 480 s in three entries; `kpi:k1:selftest`, a candidate of the brief, was not lowered (see above). `kpi:k3` was run twice (see above).

Skipped: none beyond `Not verified:`.
