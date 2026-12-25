# The time budget of the acceptance suites (order 402): first version

Written on 25 December 2026 by the keeper's repairs 2. No limit, no cap and no `minPassed` is changed by it.

## Verdict: DOES NOT FIT

- **With every suite at 1.5 times its longest time, core needs 23,230 s. The cap is 12,600 s: 10,630 s are missing.** That is 22,910 s for the suites of today and 320 s for the new ones whose seconds are known. TS6B's `migrate-all` and `hosts` (order 520) are not in it: no seconds yet.
- All suites together (core and extras) need 25,980 s against 16,200 s: 9,780 s are missing.
- Lowering every core suite that is far under its limit gives 381 s; 6 s are free. 34 core suites are under 1.5 times today.
- Even without `verify`, `test:e2e`, `test:legacy` and `test:split`, the asks alone (table below) come to 1000 s against 387 s of room: 613 s are missing.

**Owner question, default: the caps stay.** By order 402 no time-out changes then, and these wait: `kpi:k1`, `kpi:k2` and `kpi:k1:selftest` (run to their end and reported as not met on time, order 327), the quiet step `kpi:kinb9`, T20C's `portal:rate`, T06D's `kpi:meter`, TS6C's `sleep`, `worker-registry` and `backup-registry`, TS6B's `migrate-all` and `hosts`.

A smaller step the keeper could take without the owner, if the default is read less strictly: everything asked except the selftest, `kpi:meter` and TS6B's two comes to 370 s and fits into the 387 s of room. It leaves the 32 other suites under 1.5 times as they are. I did not do it: order 402 says all or nothing.

**The keeper's ruling, 25 December 2026 (order 647):** no limit is raised and no cap moves. The smaller step is not taken: K1 took 392, 357 and 352 s on three other machines, so a limit from this one would not hold there. The owner question is CACC-1 in `docs/OPEN_QUESTIONS.md`.

## The asks

| Ask | More core seconds, at 1.5 times | Seconds behind it |
| --- | ---: | --- |
| `kpi:k1` 240 to 390 | 150 | 253.7 / 238.4, by me; 256 to 298 on TS6C's machine (order 545) |
| `kpi:k2` 100 to 130 | 30 | 83.3 / 78.5, by me |
| `kpi:k1:selftest` 300 to 800 | 500 | 528.7, by me |
| `kpi:kinb9`, new | 60 | the keeper's figure; the step is not built on this head |
| `portal:rate`, new | 40 | 26.8 at most, from order 461 |
| `sleep`, `worker-registry`, `backup-registry`, new | 90 | 22.6, 19.7 and 12.9, from order 545 (it asks 85) |
| `kpi:meter`, new | 130 | from order 461, not measured here |
| `migrate-all`, `hosts`, new | not known | order 520 |

Asks to lower a limit that this table does not carry: `workflow-permissions` 50, `billing-stage:matrix` 35, `logs:slow` 21, `rehearse:recovery` 50 (order 545) and `egress:attacks` 20, `check:selftest` 56 (order 461) are all under 1.5 times the longest time.

## How it was measured

- **By me:** 4 CPUs, 16 GB, one suite after the other, nothing else running but one reviewer that only read. Commit 9bd16328a (main b069e2035 merged). First round 24 December 23:44 to 25 December 01:13 UTC, `test:split`, K1, K2 and the selftest until 02:19 UTC. Most suites ran ONCE; the ruling asks for more, so a second round is owed. The runner is `runCommand` of `tools/accept/run.mjs` with a wide limit.
- **Reference:** a fixed loop of 1,000 million additions before each suite took 511 to 991 ms, mostly 600 to 750. The one-minute load at the start of a suite (up to 8.6) is the tail of the suite before it.
- **Recorded:** the slowest run with result "pass" or "missed" in any version of `docs/acceptance/suites.json` in main since 7 December, with its date; its machine is not known. For the K suites, records from before this batch's cuts do not count.
- `verify` was run once, before: 24 December 22:14 UTC, on the merge of main 60cd040ec, 3,249 s, 6 of its 96,612 tests red (a role missing in this machine's database).
- `test:split` ran once to its end: 3,134 s, 11 of its 97,141 tests red, not looked into yet. Like `verify`, it counts with that time: a green run does the same work.
- `test:e2e` was not run here; its figure is a record. `live:email`, `live:stripe` and `S096:test:live-ai` ask outside services and were not run; they count with today's limit.
- 1.5 times is rounded up to 10 s, at least 10 s.
- **Red here:** `kpi:k3` (no reading: a transaction ran past 5 s; its figure is a record), `standby` (its list of roles did not know `erp_finder_import`; repaired after the run) and `kpi:device` (KI1 missed: warm/cold 0.85, at most 0.6; main's own reading of 24 December missed it too, 0.87). These red runs do not count as a time.

## Core suites

| Suite | Limit | Measured by me (s) | Slowest recorded | 1.5 × longest | Gives | Needs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `verify` | 1000 | 3249 (red) | 967.4 (2026-12-18) | 4880 |  | 3880 |
| `test:e2e` | 2400 | - | 2137.5 (2026-12-22) | 3210 |  | 810 |
| `test:a11y` | 566 | 388 | 378.8 (2026-12-22) | 590 |  | 24 |
| `test:pwa` | 60 | 49.2 | 47.9 (2026-12-23) | 80 |  | 20 |
| `test:split` | 960 | 3134.2 (red) | 826.5 (2026-12-17) | 4710 |  | 3750 |
| `test:legacy` | 225 | 505.4 | 153.8 (2026-12-12) | 760 |  | 535 |
| `test:rollups` | 160 | 109.3 | 105.9 (2026-12-24) | 170 |  | 10 |
| `check:selftest` | 70 | 20.1 | 49.1 (2026-12-22) | 80 |  | 10 |
| `rehearse:restore` | 60 | 50.2 | 45.4 (2026-12-23) | 80 |  | 20 |
| `rehearse:recovery` | 60 | 45 | 37.2 (2026-12-23) | 70 |  | 10 |
| `staff-roles` | 30 | 25.6 | 17 (2026-12-12) | 40 |  | 10 |
| `staff-access-log` | 40 | 29.9 | - | 50 |  | 10 |
| `test:org-closure` | 25 | 13.4 | 25.6 (2026-12-23) | 40 |  | 15 |
| `access-scopes` | 40 | 18 | 26.1 (2026-12-11) | 40 |  |  |
| `access-delegation` | 110 | 40.4 | - | 70 | 40 |  |
| `kpi:k1` | 240 | 253.7 / 238.4 | 235.4 (2026-12-22) | 390 |  | 150 |
| `kpi:k2` | 100 | 83.3 / 78.5 | 95.8 (2026-12-24) | 130 |  | 30 |
| `kpi:k3` | 600 | 65.7 (red) | 587 (2026-12-21) | 890 |  | 290 |
| `kpi:k4` | 340 | 243.9 | 234.7 (2026-12-24) | 370 |  | 30 |
| `kpi:k5` | 60 | 40.7 | 39.8 (2026-12-23) | 70 |  | 10 |
| `kpi:k6` | 225 | 151.3 | 148.6 (2026-12-23) | 230 |  | 5 |
| `kpi:k7` | 40 | 23.7 | 26.3 (2026-12-21) | 40 |  |  |
| `kpi:jobs` | 490 | 324.9 | 470.1 (2026-12-08) | 710 |  | 220 |
| `kpi:billing` | 330 | 210.4 | 207.4 (2026-12-23) | 320 | 10 |  |
| `kpi:fleet` | 70 | 53.1 | 68.1 (2026-12-23) | 110 |  | 40 |
| `kpi:rollout` | 60 | 33.1 | 36.6 (2026-12-21) | 60 |  |  |
| `kpi:device` | 200 | 145.3 (red) | 130.3 (2026-12-09) | 200 |  |  |
| `kpi:offline` | 120 | 84.7 | - | 130 |  | 10 |
| `kpi:k1:selftest` | 300 | 528.7 | 1021 (2026-12-23) | 800 |  | 500 |
| `pending:none` | 10 | 0.1 | 0.1 (2026-12-23) | 10 |  |  |
| `frozen:reviewed` | 15 | 1.6 | 3.3 (2026-12-23) | 10 | 5 |  |
| `e2e-gate:reviewed` | 10 | 0 | 0.1 (2026-12-21) | 10 |  |  |
| `data-sources:safety` | 50 | 40.7 | - | 70 |  | 20 |
| `egress:attacks` | 40 | 5.1 | 14.6 (2026-12-18) | 30 | 10 |  |
| `connectors:leak` | 30 | 13 | 19.7 (2026-12-18) | 30 |  |  |
| `findings:schema` | 10 | 0.1 | 0.1 (2026-12-23) | 10 |  |  |
| `findings:closed:S089` | 10 | 0 | 0 (2026-12-23) | 10 |  |  |
| `findings:closed:S090` | 10 | 0.1 | 0 (no date) | 10 |  |  |
| `live:email` | 60 | - | - | not measured |  |  |
| `live:stripe` | 60 | - | - | not measured |  |  |
| `records:index-plan` | 80 | 60.1 | 37.6 (2026-12-12) | 100 |  | 20 |
| `findings:closed:T01AS01` | 10 | 0 | 0 (2026-12-09) | 10 |  |  |
| `findings:closed:T01AS04` | 10 | 0 | 0 (2026-12-09) | 10 |  |  |
| `billing-stage:matrix` | 60 | 32 | 31.9 (2026-12-23) | 50 | 10 |  |
| `workflow-format` | 20 | 8.8 | 11.4 (2026-12-23) | 20 |  |  |
| `rehearse:split` | 430 | 290.3 | 396.3 (2026-12-10) | 600 |  | 170 |
| `records:slow` | 120 | 43.5 | 77.9 (2026-12-23) | 120 |  |  |
| `workflow-permissions` | 90 | 38.8 | 46.9 (2026-12-23) | 80 | 10 |  |
| `workflow-engine` | 360 | 225.6 | 206.6 (2026-12-12) | 340 | 20 |  |
| `signin:takeover` | 35 | 15.1 | 25.9 (2026-12-23) | 40 |  | 5 |
| `signin:routes` | 20 | 5.9 | 7.9 (2026-12-23) | 20 |  |  |
| `signin:existing-sessions` | 30 | 6.5 | 18.6 (2026-12-23) | 30 |  |  |
| `signin:library-facts` | 30 | 5.7 | 19.8 (2026-12-23) | 30 |  |  |
| `script-sandbox:compile` | 15 | 4.4 | 3 (2026-12-18) | 10 | 5 |  |
| `script-sandbox:limits` | 15 | 7.3 | 6.1 (2026-12-18) | 20 |  | 5 |
| `views-resolve` | 15 | 4.8 | 2.6 (2026-12-18) | 10 | 5 |  |
| `regions-messages` | 20 | 2.7 | 1.3 (2026-12-17) | 10 | 10 |  |
| `kpi:logs` | 346 | 266 | 249.2 (2026-12-18) | 400 |  | 54 |
| `logs:slow` | 45 | 18.8 | 16 (2026-12-18) | 30 | 15 |  |
| `test:logs-v2` | 40 | 25.2 | 21.1 (2026-12-18) | 40 |  |  |
| `portal:signin` | 30 | 15.6 | 13.4 (2026-12-22) | 30 |  |  |
| `portal:containment` | 25 | 10.2 | 10.8 (2026-12-21) | 20 | 5 |  |
| `portal:domains` | 25 | 11 | 16.3 (2026-12-21) | 30 |  | 5 |
| `portal:matrix` | 40 | 22.1 | 18.1 (2026-12-24) | 40 |  |  |
| `kpi:ai` | 40 | 18.2 | 27.4 (2026-12-22) | 50 |  | 10 |
| `kpi:lifecycle:kl3` | 50 | 35 | 31.3 (2026-12-23) | 60 |  | 10 |
| `kpi:lifecycle:kl4` | 265 | 140.8 | 164.2 (2026-12-23) | 250 | 15 |  |
| `lifecycle:slow` | 45 | 20.5 | 27.3 (2026-12-23) | 50 |  | 5 |
| `ai:conversations` | 30 | 13.9 | 16.9 (2026-12-24) | 30 |  |  |
| `ai:actions` | 46 | 19.6 | 30.1 (2026-12-24) | 50 |  | 4 |
| `blocks:chat` | 30 | 4.2 | 4.1 (2026-12-24) | 10 | 20 |  |
| `test:replica` | 120 | 62.8 | - | 100 | 20 |  |
| `registry` | 60 | 10.9 | - | 20 | 40 |  |
| `hosting` | 60 | 23 | - | 40 | 20 |  |
| `standby` | 150 | 89.5 (red) | - | not measured |  |  |
| `rehearse:standby` | 130 | 77 | - | 120 | 10 |  |
| `api-keys:safety` | 50 | 19 | - | 30 | 20 |  |
| `api-keys:latency` | 60 | 33.2 | - | 50 | 10 |  |
| `sso:takeover` | 36 | 16.1 | - | 30 | 6 |  |
| `sso:library-facts` | 30 | 4.1 | - | 10 | 20 |  |
| `scim:server` | 75 | 38.3 | - | 60 | 15 |  |
| `webhooks` | 120 | 50.7 | - | 80 | 40 |  |

Sum of the limits today 12,594, at 1.5 times 22,910, cap 12,600.

## Extras

| Suite | Limit | Measured by me (s) | Slowest recorded | 1.5 × longest | Gives | Needs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `S093:test-packages/builder/test/puck` | 30 | 9.3 | 8.3 (2026-12-23) | 20 | 10 |  |
| `S093:test:e2e-e2e/extras/puck.spec.ts` | 165 | 42.2 | 107 (2026-12-23) | 170 |  | 5 |
| `S093:check` | 180 | 72.7 | 76.3 (2026-12-23) | 120 | 60 |  |
| `S094:test-packages/server-admin/test/audit-usage` | 40 | 9.6 | 12.8 (2026-12-23) | 20 | 20 |  |
| `S094:test:e2e-e2e/extras/admin-audit-usage.spec.ts` | 165 | 28 | 31.2 (2026-12-23) | 50 | 115 |  |
| `S094:check` | 180 | 72.7 | 76.7 (2026-12-23) | 120 | 60 |  |
| `S095:test-packages/server/test/csv` | 40 | 36.6 | 15.4 (2026-12-23) | 60 |  | 20 |
| `S095:test:e2e-e2e/extras/csv.spec.ts` | 165 | 35.3 | 94.6 (2026-12-23) | 150 | 15 |  |
| `S095:check` | 180 | 72.7 | 81.6 (2026-12-23) | 130 | 50 |  |
| `S096:test-packages/server/test/ai` | 100 | 61.8 | 41.2 (2026-12-23) | 100 |  |  |
| `S096:test-packages/blocks/test/chat` | 30 | 4.2 | 4.2 (2026-12-23) | 10 | 20 |  |
| `S096:check` | 180 | 72.7 | 86.4 (2026-12-23) | 130 | 50 |  |
| `S096:test:live-ai` | 60 | - | - | not measured |  |  |
| `S097:test-packages/server/test/domains` | 50 | 13.8 | 18 (2026-12-23) | 30 | 20 |  |
| `S097:kpi:k1` | 220 | 253.7 / 238.4 | 12.2 (no date) | 390 |  | 170 |
| `S097:tools/kpi/validate.mjs---pass-K1` | 60 | 0 | 0 (no date) | 10 | 50 |  |
| `S097:test:contract-packages/db/test/contract/client-role.test.ts` | 60 | 3.6 | 1.4 (no date) | 10 | 50 |  |
| `S097:check` | 180 | 72.7 | 79.2 (2026-12-23) | 120 | 60 |  |
| `S098:test-packages/blocks/test/print` | 30 | 2.7 | 2.1 (2026-12-23) | 10 | 20 |  |
| `S098:test:e2e-e2e/extras/pdf.spec.ts` | 165 | 33.9 | 95.8 (2026-12-23) | 150 | 15 |  |
| `S098:check` | 180 | 72.7 | 81.5 (2026-12-23) | 130 | 50 |  |
| `S099:test-packages/server/test/search` | 50 | 13 | 17.9 (2026-12-23) | 30 | 20 |  |
| `S099:kpi:k1` | 220 | 253.7 / 238.4 | 13.2 (no date) | 390 |  | 170 |
| `S099:tools/kpi/validate.mjs---pass-K1` | 60 | 0 | 0 (no date) | 10 | 50 |  |
| `S099:kpi:k2` | 105 | 83.3 / 78.5 | 6.1 (no date) | 130 |  | 25 |
| `S099:tools/kpi/validate.mjs---pass-K2` | 60 | 0 | 0 (no date) | 10 | 50 |  |
| `S099:test:contract-packages/db/test/contract/rls-catalog.test.ts-packages/db/test/contract/client-role.test.ts-packages/db/test/contract/sql-isolation.test.ts` | 120 | 20.1 | 2.6 (no date) | 40 | 80 |  |
| `S099:check` | 180 | 72.7 | 97.8 (2026-12-23) | 150 | 30 |  |

Sum of all limits today 15,849, at 1.5 times 25,660, cap 16,200.
