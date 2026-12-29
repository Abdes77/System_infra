STATUS: DONE

Second acceptance run of track TS6C, on the merged code, after rebuilding the local databases (all but `erp_perf`). Everything is green. No product code, test or tool was changed.

## Done when

- `node autobuild/steps/ts6c-checks.mjs suites`: `ts6c-checks suites : ok`. Core 12,480 s of 12,600, with extras 16,200 s of 16,200.
- `node autobuild/steps/ts6c-checks.mjs split`: `ok`; nine lines `fails on main too`, no `NEW:`.
- `node autobuild/steps/ts6c-checks.mjs accepted`: `ok`.
- `node autobuild/steps/ts6c-checks.mjs fullrun TS6CS14b`: `ok`.
- `node autobuild/steps/ts6c-checks.mjs report TS6CS14b`: `ok`.
- `node tools/checks/kpi-log.mjs KDB9`: `kpi-log ok: row for KDB9`.
- Strict run (`pnpm accept:run --only sleep,worker-registry,backup-registry,kpi:k1,kpi:k2,kpi:k4,kpi:jobs,frozen:reviewed,e2e-gate:reviewed --strict`): all nine `pass`, exit 0. kpi:k1 257.4 s, kpi:k2 90.2 s, kpi:k4 208.3 s, kpi:jobs 334.9 s.
- `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`: all `pass`; `node tools/kpi/k3-ready.mjs` before and after: ready, 3003 of 3003 index fields.

K1 run: 3384 cases, 0 failed

Split run: 2161 files, 84,138 tests, 84,074 passed, 9 failed, 55 pending, 2386 s. All nine are main's (finding TS6A-F5); none is new:
- sql-isolation "with no tenant set, on a fresh connection ...": known 1 of 9
- sql-isolation "with no tenant set, on a connection that just served a tenant ...": known 2 of 9
- sql-isolation "with tenant A set ...": known 3 of 9
- sql-isolation "with a tenant without rows set ...": known 4 of 9
- ready-route "a queue whose reads never answer is closed at its deadline": known 5 of 9
- ready-route "lag is the oldest wait of the client queues and the due pointers; dead jobs are the last hour outside staff": known 6 of 9
- ready-route "a rejected queue read gives null for both, logged once and scrubbed, and the queue is closed": known 7 of 9
- 1415_money_default_entity "a run stopped on B resumes after A, finishes B and writes nothing twice": known 8 of 9
- default-entities "runs as a command against the test target for one tenant": known 9 of 9

Whole suite: files 2128 passed and 33 skipped of 2161; tests 83,899 passed and 62 skipped of 83,961; failures 0; time 2408 s (`pnpm verify`, `verify: ok in 2407.9 s`, the last full run)

Verify: exit 0

Full runs: three. The first was green (2605 s). The limits of kpi:jobs and S099 search were then corrected, so the run was made again: it had one failure, `packages/server/test/sso/entry.test.ts`, "OpenID Connect: the code is mailed only once the answer has been sent" (the mail was in the inbox before the response was finished). The file passes alone (18 of 18) and this track does not change it. The third run, after the last change to any file, was green.

Flaky test for the findings (not added to `autobuild/FINDINGS.md`, which a builder must not edit): `- 2026-12-24 (track TS6C, finding TS6C-14b-1): packages/server/test/sso/entry.test.ts, "OpenID Connect: the code is mailed only once the answer has been sent", red in 1 of 3 full runs, passes alone.` The test guards a sign-in timing rule (`packages/server/src/auth/after-answer.ts`; this track changed there only where the `waitUntil` lookup lives), so the cause is worth a look; it was not traced.

Readings:
- K1: 0 (target 0 leaks, at least 40 cases; 3384 cases): met
- K2: 100 (target 100 % of at least 500 cases; 19,584 of 19,584): met
- K3: 56.3 ms list p95, grouped total 681.3 ms (targets 300 and 1000 ms): met
- K4: 0 failed of 5112 requests, 0 jobs lost or run twice (target 0 of at least 5,000): met
- K5: 8.67 s signup, provisioning 1.36 s (targets 60 and 5 s): met
- K6: 69.8 ms navigation p95 (target 150): met
- K6: 331.47 kB shell gzip (target 350): met
- K7: 100 (target 100 %, 70 of 70): met
- KDB9: 0 queries while asleep, 10 s from a touch to awake, 0 pointers lost (targets 0, 10 s, 0): met

Before (main):
- K1: 0
- K2: 100
- K3: 57.2
- K4: 0
- K5: 7.86
- K6: 102.9
- K6: 331.26
- K7: 100

Worse than main:
- K5: 8.67 s against 7.86 s. Likely run-to-run noise: readings in docs/KPI_LOG.md on 23 December range from 6.04 to 8.83 s, and the first run of this step read 6.74 s on the same track code. `git diff <base> HEAD` is empty under apps/client, packages/ui, blocks, api-contract, config and e2e. Not measured again.
- K6: shell 331.47 kB against 331.26 kB (navigation is better: 69.8 ms against 102.9 ms). The same directories are unchanged; main's recorded reading is older than main's code.

Not verified: Neon really suspending; the hosted copy job.

Deploy: variables a process needs to start: none; start-up checks: none; migrations: platform 3020 to 3023 (no later ones of this track).

## Room in the time budget (seconds under `accept:run`, limit old -> new)

- rehearse:split 290.4: 600 -> 450
- kpi:jobs 334.9: 600 -> 510
- kpi:fleet 49.9: 100 -> 80
- kpi:ai 16.2: 60 -> 40
- signin:takeover 17.6: 75 -> 40; signin:routes 8.6, existing-sessions 8.6, library-facts 8.1: 75 -> 25
- extras: S093 puck 9.1: 120 -> 40; S096 ai 44: 120 -> 80; S099 search 17: 120 -> 30; S099 contract 25.2: 120 -> 40
- S095 csv 39.7: stays 60 (1.5 times is 59.6, so the 50 of the first run no longer fits)
- raised: kpi:k1, S097:kpi:k1, S099:kpi:k1 (257.4; the folder alone 279 s of wall time): 240/220/220 -> 465
- new: sleep 22.6 -> 45; worker-registry 19.7 -> 45; backup-registry 12.9 -> 30
- `kpi:k1:selftest`: limit and record are main's; not run (finding for the keeper: it runs the isolation folder five times and cannot pass in 300 s)
- `test:split`: limit unchanged (960 s); the run takes 2386 s here

Rule 14: nothing generic in this step

Decided: the one line `TS6CS14b` at the end of docs/DECISIONS.md (the limits and measurements; it replaces the line `TS6CS14`).

Deviations: kpi:jobs got 510 s, not 500 (1.5 times its 334.9 s is 502), and S099 search 30 s to pay for it. The finding line of the common file, section 2, stands in this report only (rule 11). Room was also taken from extras and sign-in suites besides kpi suites, as the brief lists. kpi:k1 got 465 s where the brief says about 434 (1.8 times the measured time), using the free room up to the extras cap. kpi:fleet was lowered to 80 to make up for S095 csv keeping 60.

Skipped: none beyond `Not verified:`.
