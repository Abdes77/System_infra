STATUS: DONE

# TVSP2S05b · Measure the merged tree: test phase, one whole cold verify, split, legacy; a fresh test-count baseline; K1/K2 coverage

Readings: 22 December 2026, 19:07 to 20:55 UTC, HEAD e3eab4ff3 (main 6befe96f merged). One run at a time from background scripts (`.tmp/tvsp2/s05b-run.sh`, `-run2.sh`, `-run3.sh`, `-run4.sh`), `pgrep -af 'vitest|playwright|tsx'` written at the top of each log. `erp_test` was rebuilt with `clean-db.mjs` before the verify, before legacy, before K1 and before K2.
Machine: 4 CPUs, 16 GB, PostgreSQL 16.16 with `max_connections` 100, vitest 5.1.2, 3 test workers.

Test run 1: 1190.8 s, 1 failed | log .tmp/tvsp2/m0-test.log | report .tmp/tvsp2/m0/vitest.json
Verify run 1: 1309.7 s, 0 failed | log .tmp/tvsp2/s05b-verify-1.log | report .tmp/tvsp2/s05b-verify-1.json

Test run 1 is the chain session's. It reached its end, holds all 1,523 files and started on an empty database. Outside `docs/` and `autobuild/` one file changed since: `apps/client/server/index.ts` (20 lines added, 34 removed), the repair of its only failure. Tests do read that file; the verify run covers the repaired tree and every test passed there. The verify is `TURBO_FORCE=true pnpm verify`, exit 0, test phase 1,309.5 s.

Phase typecheck: 92.1 s | passed, cold (every task forced), in the lane beside the tests of verify run 1
Phase lint: 8.5 s | passed, same run
Phase check: 95.8 s | passed, same run; 74.5 s alone afterwards (`.tmp/tvsp2/s05b-checks.log`)
Phase test:split: 1416.5 s | FAILED (exit 1): 2 failed, 57,736 passed, 41 skipped, 1,523 files, 57,779 tests; missed against 960 s by 456.5 s; `Duration 1413.32s (tests 79%, import 19%, environment 2%)`; it ran on its own three databases, which clean-db does not rebuild
Phase test:legacy: 278.0 s | passed (exit 0): 6,200 passed, 4 skipped, 150 files, 6,204 tests; missed against 250 s by 28 s; `Duration 276.73s (tests 85%, import 14%, transform 1%)`; TVSP2S01 read 204.4 s with 130 files, 5,228 tests

Failed: packages/server/test/isolation/formulas.test.ts > computed values sent, rules read as the system, the formula jobs, limits and hostile texts > T07D attack 8: formula texts holding SQL or script fragments are data: they parse or fail, nothing runs: the check `no-eval` refused `apps/client/server/index.ts:27`, an `import()` the merge had written with a non-literal argument; an assertion, not time or order. Only in test run 1; alone on this tree 9 of 9 pass (`.tmp/tvsp2/s05b-alone-formulas.log`), and it passed in verify, split and legacy | the merge, repaired
Failed: tools/money/test/default-entities.test.ts > tsx tools/money/default-entities.ts --tenant <id> > runs as a command against the test target for one tenant: only under split, alone too (exit 1 where 0 is expected). The test passes `--target test` as fixed text, so the command opens `erp_test` while the test's tenant is in the split databases. Proven: a scratch copy with `--target split` passes (removed again; `.tmp/tvsp2/s05b-split-target-proof.log`). The test is wrong, not the command | TVSP2S05e
Failed: packages/server/test/online/1415_money_default_entity.test.ts > online step 1415_money_default_entity > through runOnline > a run stopped on B resumes after A, finishes B and writes nothing twice: only under split, alone too (`promise resolved instead of rejecting`). The test calls `runOnline({ target: 'test' })`, which walks the tenants of `erp_test`, so A and B are never visited and the stop on B never happens. A scratch copy with target `split` gets past that point and then fails in the test's own `status()` with `relation "meta_t_….online_steps" does not exist`: `scratch()` of `packages/db/test/migrate/support.ts` reads another database than the run writes. Both ends of the test must follow the run's target; no sign of a fault in `packages/db/online/` | TVSP2S05e

No test failed in verify run 1 or legacy, and none failed on time in any of the four runs. The four files that failed under split in TVSP2S01 (`packages/db/test/auth-functions-org.test.ts`, `tools/domains/test/backfill.test.ts`, `packages/records/test/store/not-ready.test.ts`, `packages/server/test/health/ready-route.test.ts`) passed.

Slowest files: verify run 1 (`node tools/test/count.mjs --slowest 30 .tmp/tvsp2/s05b-verify-1.json`; the project column from vitest's own project names, since count.mjs knows only node and browser). Summed file time 2,398.3 s; these 30 hold 571.4 s, 23.8 %.

| # | file | project | seconds | tests | share |
| --- | --- | --- | --- | --- | --- |
| 1 | packages/server/test/contract/preview-rights.test.ts | node | 47.4 | 20 | 2.0% |
| 2 | packages/server/test/isolation/procedures.test.ts | node-isolated | 46.4 | 823 | 1.9% |
| 3 | packages/records/test/index-plan.test.ts | node-isolated | 42.7 | 91 | 1.8% |
| 4 | packages/jobs/test/tenant-drain.test.ts | node-alone | 32.3 | 1 | 1.3% |
| 5 | packages/permissions/test/matrix/scopes.test.ts | node-isolated | 31.9 | 3604 | 1.3% |
| 6 | packages/jobs/test/worker.test.ts | node-isolated | 26.3 | 7 | 1.1% |
| 7 | packages/server/test/inbox/ai/takeover.test.ts | node | 25.3 | 13 | 1.1% |
| 8 | packages/server/test/permissions/builder-grants.test.ts | node-isolated | 25.0 | 27 | 1.0% |
| 9 | packages/records/test/index-fill.test.ts | node | 24.7 | 10 | 1.0% |
| 10 | packages/server/test/isolation/jobs.test.ts | node-isolated | 23.6 | 52 | 1.0% |
| 11 | packages/server/test/workflows/permissions.test.ts | node-isolated | 23.4 | 30 | 1.0% |
| 12 | packages/server-admin/test/restore/swap.test.ts | node-isolated | 20.7 | 15 | 0.9% |
| 13 | packages/server/test/billing-stage/matrix.test.ts | node | 19.9 | 19 | 0.8% |
| 14 | packages/server/test/inbox/ingest.test.ts | node-isolated | 19.2 | 16 | 0.8% |
| 15 | tools/db/prune-test-tenants.test.ts | node-isolated | 19.0 | 40 | 0.8% |
| 16 | packages/server/test/isolation/platform-api.test.ts | node-isolated | 18.6 | 561 | 0.8% |
| 17 | packages/server/test/procedures/builder-field-round-trip.test.ts | node | 18.6 | 18 | 0.8% |
| 18 | packages/db/test/records-split.test.ts | node | 18.0 | 18 | 0.8% |
| 19 | packages/server/test/isolation/inbox.test.ts | node-isolated | 16.7 | 23 | 0.7% |
| 20 | packages/server/test/procedures/print.test.ts | node-isolated | 16.4 | 34 | 0.7% |
| 21 | packages/records/test/merge/merge.test.ts | node | 16.1 | 28 | 0.7% |
| 22 | packages/server/test/inbox/ai/reply.test.ts | node-isolated | 15.9 | 38 | 0.7% |
| 23 | packages/server-admin/test/gate/entry.test.ts | node-isolated | 15.4 | 11 | 0.6% |
| 24 | packages/records/test/store/computed.test.ts | node | 15.2 | 36 | 0.6% |
| 25 | packages/server/test/inbox/ai/kpi.test.ts | node-isolated | 14.8 | 1 | 0.6% |
| 26 | packages/server-admin/test/restore/dry-run.test.ts | node | 14.7 | 13 | 0.6% |
| 27 | tools/tenant-restore/test/cli.test.ts | node-isolated | 14.7 | 23 | 0.6% |
| 28 | packages/ads-signals/test/golden.node.test.ts | browser | 14.1 | 35 | 0.6% |
| 29 | packages/server/test/feed/memory.test.ts | node-isolated | 14.1 | 8 | 0.6% |
| 30 | packages/server/test/knowledge/crawl.test.ts | node-isolated | 14.1 | 11 | 0.6% |

Slowest tests: the same run

| # | file | test | seconds | status |
| --- | --- | --- | --- | --- |
| 1 | packages/jobs/test/tenant-drain.test.ts | a busy tenant is drained in time and the others are served (TK4) > drains a busy tenant within the window, serves the other within 3 s, and polls no more when idle | 32.3 | passed |
| 2 | packages/server/test/inbox/ai/takeover.test.ts | KINB7: no AI message after a member took over > 30 races: 0 AI messages queued or cleared for sending after the member's hold committed | 15.1 | passed |
| 3 | packages/server/test/inbox/ai/kpi.test.ts | KINB9 (20 conversations) > KINB9: stored to queued AI reply, debounce included: p95 at most 8 s, 0 missing, 0 double | 14.8 | passed |
| 4 | packages/server/test/workflows/exactly-once.test.ts | KW3 smoke: 5 runs through each crash point > creates one record and writes one update version per run | 10.8 | passed |
| 5 | packages/server/test/inbox/kpi.test.ts | inbox ingest (short form, 30 messages) > KINB1: messages over three tenants, one replayed twice: 0 lost, 0 duplicates, 0 in a wrong tenant; the webhook answer and the stored record in time | 10.7 | passed |
| 6 | packages/db/test/records-revert.test.ts | db:storage revert > changes nothing when the revert fails halfway (one transaction) | 10.2 | passed |
| 7 | packages/jobs/test/worker.test.ts | startWorker > writes its heartbeat at once and every 10 seconds; without dispatch it claims no pointer | 10.1 | passed |
| 8 | packages/records/test/merge/merge.test.ts | merging concurrent saves on json storage > 200 pairs of concurrent saves: no accepted change is lost, each field ends with the last accepted value | 9.7 | passed |
| 9 | packages/server/test/security/F-11-invitation-limit.test.ts | F-11: invitations per workspace and day > F-11: 50 invitations succeed, the 51st answers 422 rate_limited with no email, also after revoking | 8.8 | passed |
| 10 | packages/server/test/permissions/preview-draft-schema.test.ts | a draft that removes a role of the previewer > leaves the published rights, and a preview as that role is their own | 8.2 | passed |
| 11 | packages/server/test/feed/memory.test.ts | changes.since from memory > after a database answer, 1000 polls with nothing new cost 0 tenant statements | 8.0 | passed |
| 12 | packages/server/test/procedures/builder-field-round-trip.test.ts | a field of the CRM template (a patch entry) > sets and removes each setting of a template field | 8.0 | passed |
| 13 | packages/server/test/contract/preview-rights.test.ts | a preview over configuration storage 1 > gives no value for a field only the draft has, not an old one of its id either | 7.8 | passed |
| 14 | packages/records/test/index-end-to-end.test.ts | flag, fill and list on json storage > records written before the flag are filled, and list with the index equals list without | 7.6 | passed |
| 15 | packages/records/test/index-fill.test.ts | the fill on json storage, with writes at the same time > no write fails, and the entries then equal a fresh computation | 7.2 | passed |
| 16 | packages/jobs/test/worker.test.ts | startWorker > SIGTERM during a job lets it finish, takes no further job, exits 0 within the grace; the next worker runs the waiting job | 7.2 | passed |
| 17 | packages/server/test/workflows/latency.test.ts | KW4: save to first step finished, worker in the test process > smoke: three saves each reach their first step | 6.6 | passed |
| 18 | packages/records/test/index-plan.test.ts | plans agree on a seeded json type > generated cases agree with systemPolicy() | 6.5 | passed |
| 19 | packages/server/test/device/open.test.ts | device.open > answers 450 stored ids of one type as same with getMany called three times | 6.5 | passed |
| 20 | packages/script-sdk/test/entries.test.ts | worker.mjs > lets the next request run once a run that never settles is past its wall clock | 6.1 | passed |

CPU: idle over the run (vmstat) 26.8 % in test run 1, 24.1 % in verify, 27.4 % in split, 26.1 % in legacy; in the last three minutes 28.5, 29.2, 33.3 and 25.7 % | verify used 2,536.6 s user + 312.5 s system + 972.7 s in PostgreSQL = 2.9 of 4 CPUs on average (TVSP2S01 cold: 1,709.5 + 602.4 s) | worker occupancy as TVSP2S01 computed it (summed file time ÷ 3 workers × start to last test end): 59.8 % in test run 1, 61.1 % in verify, 60.8 % in split, 61.9 % in legacy | **that figure understates**: vitest's JSON report times a file from its first test's start to its last test's end, so imports, environments and `beforeAll`/`afterAll` hooks are missing. With them, from vitest's per-file diagnostics in the split run, the workers were busy 94.7 % (4,014.6 of 4,239.9 worker-seconds) and in legacy about 97 %. For verify there are no diagnostics; its shares (tests 78 %, import 20 %) are close to split's | files inside a test at once, verify, per minute: 2.3 to 2.6 up to 540 s, 1.3 to 2.2 up to 1,080 s, 0.9, 0.7 and 0.2 up to 1,260 s; in that last minute 341 files start, 290 of them browser files, whose time is mostly import and environment | the three `node-alone` files then run one after another for 42.7 s with two workers idle

Import: vitest's own shares: test run 1 tests 77 %, import 20 %, environment 2 %, transform 1 %; verify 78, 20, 2 %; split 79, 19, 2 %; legacy 85, 14 %, transform 1 % | measured per project in the split run (`.tmp/tvsp2/diag-split.json`), summed over the workers:

| project | files | tests (verify) | import s | s per file | environment s | tests and hooks s | of these hooks s |
| --- | --- | --- | --- | --- | --- | --- | --- |
| node-isolated | 432 | 15,586 | 638.1 | 1.48 | 0.1 | 2,026.4 | 438.9 |
| node | 644 | 11,396 | 20.5 | 0.03 | 0.2 | 871.8 | 149.5 |
| browser | 444 | 30,632 | 101.1 | 0.23 | 73.4 | 225.7 | 8.2 |
| node-alone | 3 | 9 | 0.4 | 0.14 | 0.0 | 53.5 | 3.5 |

The 47 isolated files under `packages/server/test/isolation` hold 177.7 s of the hook time and the 6 isolated ones under `packages/server-admin/test/restore` 45.4 s. Most hook time by file: `packages/server-admin/test/restore/other-tenants.test.ts` 12.6, `packages/server/test/isolation/definer-temp-types.test.ts` 11.6, `packages/server/test/isolation/print.test.ts` 11.5, `packages/server/test/isolation/workflows.test.ts` 9.8, `packages/server/test/isolation/tenant-restore.test.ts` 9.3 s. "Hooks" is the diagnostics' time minus the JSON file time, so it includes pauses between tests.

Connections: split, 280 samples every 5 s (`.tmp/tvsp2/s05b-conn.log`): peak 94 connections of the 100 a fresh server allows (97 for ordinary roles) at 20:22:07, every one of the test roles' 93 idle; the samples' own rows add PostgreSQL's 5 background processes; median 14; 3 samples of 80 or more, 20:22:07 to 20:22:17. The refusals show it was full between two samples | peak per role and database, each reached with every connection idle: erp_client 28 on `erp_test_tenant`, 13 on `erp_test_platform`, 10 on `erp_test_tenant_b`; erp_migrator 13, 9 and 4; erp_admin 11, 10 and 11; erp_dispatch 11 on `erp_test_tenant` and 5 on `erp_test_tenant_b`; the peaks do not fall together | refusals: 19 in PostgreSQL's log, all from 20:22:02 to 20:22:03, while the shared `node` files ran; all of role erp_migrator (15 on `erp_test_tenant_b`, 4 on `erp_test_tenant`); no test failed because of them. The verify run was not sampled; the server log holds no refusal in it

Old rows: counted per table with `count(*)` | after verify run 1 and `prune-test-tenants.mjs --all`, `erp_test` still held 2,469 active tenants, because `--all` deletes only tenants already closed (it deleted 46). More than on a clean database (200 or more, platform, auth, queue and log schemas): `feed.ticks` 70,461 (partitions `ticks_s0` 47,940, `ticks_s3` 22,521), `jobs.due` 58,370, `feed_part.change_log_s09` 5,297, `auth.user` 4,137, `auth.member` 3,709, `platform.tenant_domains` 2,527, `platform.tenants` 2,478, `auth.session` 2,362, `platform.usage_daily` 1,171, `auth.organization` 1,135, `platform.staff_audit` 716, `platform.tenant_overrides` 705, `auth.invitation` 612, `auth.verification` 509, `platform.service_credits` 363, `platform.email_sends` 265, `auth.account` 263, `platform.plan_features` 206 | what outlives its tenant, on the split databases (see Deviations), rows before the run -> after it -> with all 2,552 tenants closed and deleted -> after the next setup:

| table | before | after the run | tenants deleted | next setup | grows per run |
| --- | --- | --- | --- | --- | --- |
| feed.ticks (partition ticks_s0) | 273 | 70,751 | 70,751 | 70,759 | about 70,500 |
| jobs.due | 75 | 58,460 | 31 | 8 | no |
| platform.staff_audit | 45 | 759 | 759 | 759 | about 710 |
| auth.user | 81 | 4,148 | 758 | 758 | about 680 |
| auth.verification | 0 | 510 | 510 | 510 | 510 |
| platform.service_credits | 0 | 364 | 358 | 358 | 358 |
| auth.account | 0 | 263 | 247 | 247 | 247 |
| auth.invitation | 0 | 613 | 231 | 231 | 231 |
| platform.plan_features | 28 | 231 | 231 | 231 | 203 |
| auth.session | 42 | 2,366 | 224 | 224 | about 180 |
| platform.fx_rates | 0 | 150 | 150 | 150 | 150 |
| staff.user | 9 | 144 | 144 | 144 | 135 |
| auth.member | 84 | 3,718 | 209 | 209 | 125 |
| staff.verification, platform.billing_events, staff.two_factor, staff.session, platform.signups | 0 | 649 | 576 | 576 | 104 to 125 each |
| platform.plans, templates, template_versions, features | 27 | 298 | 298 | 298 | 52 to 83 each |
| feed_part.change_log_s09, tenant.audit_log, tenant.outbox, tenant.change_log | 414 | 64,963 | 0 | 0 | no |

Deleting the 2,552 tenants took 72.3 s, more than the setup's 55 s limit (`SETUP_DELETE`), and the setup deletes only tenants closed for an hour, so on a machine that runs the suite often tenant rows pile up as well.

GitHub: main's last three `verify` jobs (`gh api`, logs `.tmp/tvsp2/gh-<job>.log`): job 157826519382 (run 51090661037 attempt 2, 6befe96f) 1,870.0 s, FAILED: `tools/autobuild/coord.test.ts` "two chains on one repository > share one board through the branch, and only one of them gets a track", timed out at 5,000 ms (pull request 115); job 157759508215 (the same run, attempt 1) 1,864.9 s, FAILED: `packages/server/test/feed/memory.test.ts` "after a database answer, 1000 polls with nothing new cost 0 tenant statements" timed out at 18,000 ms and `packages/server/test/request-path/request-path.test.ts` "a locked tenant answers 402 on every procedure except those marked lockExempt" at 5,000 ms (TVSP2S05c); job 157712016537 (run 51077024558, a33e2fd5) 1,320.2 s, passed, 1,494 files, 55,640 tests | the one before, job 157565386645 (1071cf86): 1,260.7 s, passed (its workflow run failed in another job) | global setup there 27.6 to 40.9 s (5.0 s here), typecheck 48 to 72 s, check 91 to 140 s

Grown since TVSP2S01: 1,007 -> 1,523 files (+516, none gone), 34,822 -> 57,623 tests (+22,801: 21,752 in the new files, 1,049 net in old ones). The new files take 643.4 s of verify's 2,398.3 s summed file time, 191 of them in `packages/server` with 457.8 s; the 1,007 old files take 1,754.9 s (1,600.8 s in TVSP2S01's cold run). Cold verify 805.6 -> 1,309.7 s

Count: baseline 1,523 files, 57,623 tests (48 skipped), commit e3eab4ff3, from `.tmp/tvsp2/s05b-verify-1.json`, no `--rerun` (nothing failed there); test run 1, with `formulas.test.ts` from `.tmp/tvsp2/s05b-rerun.json`, compares equal | `baseline-refresh ok: 1007 files, 34822 tests at TVSP2S01 -> 1523 files, 57623 tests; 34 differences, each main's own`

Limits: verify 1,309.7 s against 1,000 s: missed by 309.7 s (track target 850 s: by 459.7 s); split 1,416.5 against 960 s: missed; legacy 278.0 against 250 s: missed. Below are all 92 tests of 3.5 s or more in any report, in 54 files, slowest file first: seconds in test run 1 / verify / split / legacy (`-`: not in that run), and the test's own limit in seconds (from vitest's task data; five from the source). Within 20 % of its limit is only `packages/db/test/contract/sql-isolation.test.ts`, three cases, only under split (TVSP2S05d). Under 3.5 s but over half of a 5 s limit: `packages/server/test/isolation/offline.test.ts` "T21B grants" 3.43 s split and "T21B 8" 2.52 s, `packages/server/test/request-path/request-path.test.ts` (402 case) 3.38 s, `packages/server/test/ai-eval/builder.test.ts` "plays every step of every script" 3.34 s, `packages/script-sandbox/test/cloudflare.test.ts` "waits wallMs + 2,000 ms" 3.05 s (a real wait), `tools/db/prune-test-tenants.test.ts` "deletes a group several at a time" 2.90 s split.

| file | test | m0 / verify / split / legacy | limit |
| --- | --- | --- | --- |
| packages/jobs/test/tenant-drain.test.ts | a busy tenant is drained in time and the others are served (TK4) > drains a busy tenant within the window, serves the other within 3 s, and polls no more when idle | 31.97 / 32.27 / 32.20 / - | 100 |
| packages/server/test/inbox/ai/kpi.test.ts | KINB9 (20 conversations) > KINB9: stored to queued AI reply, debounce included: p95 at most 8 s, 0 missing, 0 double | 14.53 / 14.78 / 16.01 / - | 900 |
| packages/server/test/inbox/ai/takeover.test.ts | KINB7: no AI message after a member took over > 30 races: 0 AI messages queued or cleared for sending after the member's hold committed | 9.23 / 15.14 / 11.13 / - | 600 |
| packages/server/test/inbox/kpi.test.ts | inbox ingest (short form, 30 messages) > KINB1: messages over three tenants, one replayed twice: 0 lost, 0 duplicates, 0 in a wrong tenant; the webhook answer and the stored record in time | 9.16 / 10.69 / 14.68 / - | 900 |
| packages/server/test/workflows/exactly-once.test.ts | KW3 smoke: 5 runs through each crash point > creates one record and writes one update version per run | 10.62 / 10.83 / 13.91 / - | 60 |
| tools/db/prune-test-tenants.test.ts | deleteClosedTestTenants: cutoffs and the time limit > touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d) | 3.45 / 3.37 / 10.95 / - | 120 |
| tools/db/prune-test-tenants.test.ts | assertLocalTestDatabases (e) > through deleteClosedTestTenants > refuses each case with the old tenant still there afterwards | 1.92 / 2.13 / 4.03 / - | 120 |
| packages/jobs/test/worker.test.ts | startWorker > writes its heartbeat at once and every 10 seconds; without dispatch it claims no pointer | 10.09 / 10.05 / 10.16 / - | 30 |
| packages/jobs/test/worker.test.ts | startWorker > SIGTERM during a job lets it finish, takes no further job, exits 0 within the grace; the next worker runs the waiting job | 7.56 / 7.15 / 7.22 / - | 40 |
| packages/jobs/test/worker.test.ts | startWorker > a job that throws on every attempt under queue.work ends as one failure row without the data of its error | 3.39 / 3.89 / 3.82 / - | 40 |
| packages/db/test/records-revert.test.ts | db:storage revert > changes nothing when the revert fails halfway (one transaction) | 10.15 / 10.16 / 10.13 / - | 60 |
| packages/server/test/isolation/tenant-restore.test.ts | the tenant restore, attacked from tenant A > tenant restore: restore_stage_put and restore_swap for A refuse a row of B with wrong_tenant, in every table, and write nothing | 5.05 / 4.55 / 10.01 / 4.77 | 120 |
| packages/server/test/isolation/tenant-restore.test.ts | the tenant restore, attacked from tenant A > tenant restore: restore_swap for A of every table it accepts leaves every row of B unchanged (primary key, xmin, md5 of the row) | 2.30 / 2.22 / 5.25 / 2.43 | 120 |
| packages/server/test/isolation/tenant-restore.test.ts | the tenant restore, attacked from tenant A > tenant restore: restore_swap for A whose stage holds rows that claim B's ids leaves every row of B unchanged | 2.17 / 2.10 / 3.89 / 1.80 | 120 |
| packages/records/test/merge/merge.test.ts | merging concurrent saves on json storage > 200 pairs of concurrent saves: no accepted change is lost, each field ends with the last accepted value | 5.60 / 9.72 / 5.35 / 4.60 | 30 |
| packages/records/test/merge/merge.test.ts | merging concurrent saves on table storage > 200 pairs of concurrent saves: no accepted change is lost, each field ends with the last accepted value | 4.09 / 3.17 / 3.44 / 5.78 | 30 |
| packages/server/test/security/F-11-invitation-limit.test.ts | F-11: invitations per workspace and day > F-11: 50 invitations succeed, the 51st answers 422 rate_limited with no email, also after revoking | 6.84 / 8.76 / 7.19 / - | 120 |
| packages/server/test/isolation/jobs.test.ts | tenant jobs > tenant job staff.tenant_restore.run: runs for A while B and C hold marked rows; nothing of B or C is read into what it produces or changed | 5.52 / 4.98 / 8.22 / 3.63 | 120 |
| packages/records/test/index-end-to-end.test.ts | flag, fill and list on json storage > records written before the flag are filled, and list with the index equals list without | 8.21 / 7.64 / 7.59 / 6.43 | 60 |
| packages/records/test/index-end-to-end.test.ts | flag, fill and list on table storage > records written before the flag are filled, and list with the index equals list without | 3.98 / 4.52 / 6.31 / 5.19 | 60 |
| packages/server/test/permissions/preview-draft-schema.test.ts | a draft that removes a role of the previewer > leaves the published rights, and a preview as that role is their own | 7.55 / 8.18 / 7.53 / - | 120 |
| packages/server/test/permissions/preview-draft-schema.test.ts | a draft that changes published record types and fields > answers every read of a preview as without the header | 6.54 / 4.73 / 5.21 / - | 120 |
| packages/server/test/feed/memory.test.ts | changes.since from memory > after a database answer, 1000 polls with nothing new cost 0 tenant statements | 6.36 / 8.04 / 7.21 / - | 18 |
| packages/server/test/procedures/builder-field-round-trip.test.ts | a field of the CRM template (a patch entry) > sets and removes each setting of a template field | 4.57 / 8.03 / 4.74 / - | 60 |
| packages/server/test/contract/preview-rights.test.ts | a preview over configuration storage 1 > gives no value for a field only the draft has, not an old one of its id either | 3.00 / 7.79 / 4.22 / - | 120 |
| packages/server/test/contract/preview-rights.test.ts | a preview over configuration storage 2 > gives no value for a field only the draft has, not an old one of its id either | 2.84 / 5.90 / 4.02 / - | 120 |
| packages/server/test/contract/preview-rights.test.ts | a preview over configuration storage 1 > gives a preview as roles no more than the live roles | 2.01 / 5.49 / 2.12 / - | 60 |
| packages/server/test/contract/preview-rights.test.ts | a preview over configuration storage 2 > gives a preview as roles no more than the live roles | 2.61 / 4.72 / 2.89 / - | 60 |
| packages/records/test/index-plan.test.ts | plans agree on a seeded json type > generated cases agree with systemPolicy() | 5.96 / 6.52 / 7.58 / 4.12 | 40 |
| packages/records/test/index-plan.test.ts | plans agree on a seeded json type > cursor walks cross groups of equal values | 3.66 / 3.61 / 4.51 / 2.20 | 40 |
| packages/records/test/index-plan.test.ts | plans agree on a seeded json type > generated cases agree with a restricted policy with a read condition and a hidden field | 3.46 / 3.60 / 4.44 / 2.07 | 40 |
| packages/records/test/index-fill.test.ts | the fill on json storage, with writes at the same time > no write fails, and the entries then equal a fresh computation | 4.13 / 7.19 / 4.44 / 5.61 | 120 |
| packages/records/test/index-fill.test.ts | the fill on table storage, with writes at the same time > no write fails, and the entries then equal a fresh computation | 4.27 / 5.94 / 3.96 / 5.07 | 120 |
| packages/records/test/index-fill.test.ts | the fill on json storage > the entries equal what maintainIndex writes | 3.63 / 5.78 / 4.85 / 5.16 | 60 |
| packages/server/test/workflows/latency.test.ts | KW4: save to first step finished, worker in the test process > smoke: three saves each reach their first step | 6.59 / 6.62 / 6.72 / - | 30 |
| packages/server/test/notifications/notify.test.ts | the job notifications.deliver > sets each queued state to skipped through its own change, and leaves other states alone | 5.63 / 5.80 / 6.52 / - | 60 |
| packages/server/test/device/open.test.ts | device.open > answers 450 stored ids of one type as same with getMany called three times | 5.62 / 6.47 / 5.50 / - | 120 |
| tools/kpi/test/k1.test.ts | K1 > knows the jobs of registerServerJobs() and registerStaffJobs() | 6.11 / 5.89 / 5.23 / - | 60 |
| tools/kpi/test/k1.test.ts | K1 > expects every procedure of the portal contract by its path, besides the tenant procedures | 3.78 / 3.43 / 3.65 / - | 60 |
| packages/script-sdk/test/entries.test.ts | worker.mjs > lets the next request run once a run that never settles is past its wall clock | 6.06 / 6.06 / 6.06 / - | 20 |
| packages/server-admin/test/restore/dry-run.test.ts | a stop between counting pages > then a resume gives the same report as an uninterrupted run | 2.11 / 5.91 / 2.80 / - | 120 |
| packages/server/test/knowledge/crawl.test.ts | knowledge.crawl on the fixture site (KK1) > reads every allowed page once, within the site, its robots rules and the slice limits | 5.75 / 5.88 / 5.83 / - | 60 |
| packages/jobs/test/schedules.test.ts | schedules > two workers on one queue run a schedule once per tenant, and once more after the interval | 5.11 / 5.69 / 5.07 / - | 40 |
| packages/jobs/test/rebuild.test.ts | rebuildPointers > delivers every unprocessed event with attempts < 10 once after the queue is lost | 5.29 / 5.57 / 5.28 / - | 90 |
| packages/server-admin/test/restore/procedures.test.ts | tenantRestore through the staff API and the staff job > a swap over the worker transaction limit leaves needs_command | 2.93 / 3.38 / 5.55 / - | 60 |
| packages/server-admin/test/restore/procedures.test.ts | tenantRestore through the staff API and the staff job > previews, the job runs the dry run to done; starts it, the job runs the real run to done | 2.84 / 3.36 / 4.14 / - | 60 |
| tools/tenant-restore/test/cli.test.ts | capture, sweep and the process > pnpm tenant:restore ends with the exit code | 4.95 / 4.59 / 5.37 / - | 90 |
| tools/tenant-restore/test/cli.test.ts | capture, sweep and the process > capture needs the fake source; sweep removes nothing young | 3.65 / 3.00 / 4.95 / - | 90 |
| tools/tenant-restore/test/cli.test.ts | needs_command and resume > a swap over the transaction limit stops in needs_command; resume finishes it | 2.95 / 3.26 / 4.40 / - | 180 |
| packages/server/test/isolation/inbox.test.ts | the unified inbox across tenants (design part 36, 6 and 13 L7) > TINB attack 4: inbox.ingest, inbox.send, inbox.email.poll, inbox.sweep and inbox.routes.reconcile run for A touch no row and no record of B or C | 3.28 / 4.21 / 5.20 / 3.47 | 120 |
| packages/server-admin/test/restore/swap.test.ts | A run stopped after every step > resumes between staging pages, after the swap’s commit, at finishing and after its pointers | 4.97 / 4.05 / 4.96 / - | 120 |
| packages/server-admin/test/restore/swap.test.ts | A swap over the transaction limit > ends in needs_command with nothing live changed; a resume without a limit finishes it | 3.89 / 3.18 / 4.30 / - | 120 |
| packages/server-admin/test/restore/swap.test.ts | a record layout change between the check and the swap > U: another settled layout after the check refuses the swap once the rows are replaced, all rolled back | 3.03 / 2.89 / 3.95 / - | 120 |
| packages/server-admin/test/restore/swap.test.ts | a record layout change between the check and the swap > Q: the records moving to the split table after the check refuse the swap, nothing live replaced | 2.72 / 2.95 / 3.69 / - | 120 |
| packages/server/test/billing-stage/matrix.test.ts | the stage matrix on a tenant host > ok: every tenant-host procedure is allowed or refused as its effect and lockExempt say | 3.02 / 4.94 / 4.23 / - | 120 |
| packages/server/test/billing-stage/matrix.test.ts | the stage matrix on a tenant host > past_due: every tenant-host procedure is allowed or refused as its effect and lockExempt say | 2.13 / 4.89 / 4.35 / - | 120 |
| packages/server/test/billing-stage/matrix.test.ts | the stage matrix on a tenant host > restricted: every tenant-host procedure is allowed or refused as its effect and lockExempt say | 2.16 / 4.47 / 3.03 / - | 120 |
| packages/records/test/store/computed.test.ts | values stored at save on table storage > Q7.55: 1,000 createRecordStore plus create on one schema parse each formula once | 1.98 / 4.93 / 3.89 / 2.96 | 180 |
| packages/records/test/store/computed.test.ts | values stored at save on json storage > Q7.55: 1,000 createRecordStore plus create on one schema parse each formula once | 2.27 / 4.71 / 3.29 / 2.92 | 180 |
| packages/server-admin/test/restore/other-tenants.test.ts | a restore of A leaves every other row alone and A at its point > through the command: a dry run, then a real run | 3.60 / 3.42 / 4.82 / - | 120 |
| packages/server-admin/test/restore/other-tenants.test.ts | a restore of A leaves every other row alone and A at its point > through the admin app and the staff job: a dry run, then a real run | 2.84 / 2.44 / 4.40 / - | 120 |
| packages/server-admin/test/logs/restore-both.test.ts | a restore of a tenant with events in both outbox tables, swapped under v2, resumed under legacy > counts, sets aside and finds again the events of both tables, and writes its entry once | 3.83 / 3.80 / 4.74 / - | 180 |
| packages/server-admin/test/logs/restore-both.test.ts | a restore of a tenant with events in both outbox tables, swapped under legacy, resumed under v2 > counts, sets aside and finds again the events of both tables, and writes its entry once | 2.72 / 3.19 / 4.46 / - | 180 |
| packages/server/test/permissions/builder-grants.test.ts | every operation against every object kind > judges each operation of customize by the kind it touches | 4.35 / 3.68 / 4.73 / - | 120 |
| packages/server/test/permissions/builder-grants.test.ts | every operation against every object kind > judges each operation of none by the kind it touches | 3.23 / 3.08 / 4.12 / - | 120 |
| packages/server/test/permissions/builder-grants.test.ts | every operation against every object kind > judges each operation of config.edit.pages by the kind it touches | 3.23 / 2.88 / 3.66 / - | 120 |
| packages/server/test/isolation/part-03.test.ts | part 03 attacks: the record store > T03 attack 7: jobs of A whose payload names B's record, field, type or file find nothing in B and change nothing of B | 3.10 / 4.07 / 4.70 / 3.41 | 180 |
| packages/server/test/isolation/part-03.test.ts | part 03 attacks: the record store > T03 attack 8: a delete in B with cascade and clear rules changes no row of A | 3.76 / 3.25 / 4.06 / 3.29 | 180 |
| packages/db/test/contract/sql-isolation.test.ts | plain SQL on schema tenant > with no tenant set, on a connection that just served a tenant, only rows of that tenant are reached (§2.4, R29) | 1.50 / 1.87 / 4.67 / - | 5 **within 20 %** |
| packages/db/test/contract/sql-isolation.test.ts | plain SQL on schema tenant > with tenant A set, only rows of that tenant are reached (§2.4, R29) | 1.70 / 1.98 / 4.34 / - | 5 **within 20 %** |
| packages/db/test/contract/sql-isolation.test.ts | plain SQL on schema tenant > with no tenant set, on a fresh connection, only rows of that tenant are reached (§2.4, R29) | 1.76 / 2.01 / 4.24 / - | 5 **within 20 %** |
| packages/db/test/contract/sql-isolation.test.ts | plain SQL on schema tenant > with a tenant without rows set, only rows of that tenant are reached (§2.4, R29) | 1.61 / 1.99 / 3.65 / - | 5 |
| packages/permissions/test/org/units.test.ts | org units and their closure > keeps the closure exact through 500 random creates and moves | 4.22 / 4.45 / 4.45 / - | 30 |
| packages/server-admin/test/staff-integration/owner-commit.test.ts | staff:owner writes the user, the end of the sessions and the audit row in one commit > shows nothing of a run that has not ended the sessions yet: the old session stays a support session | 2.46 / 4.44 / 2.52 / - | 120 |
| packages/server-admin/test/staff-integration/owner-commit.test.ts | two runs of staff:owner at once on a platform without an owner > makes one owner: the run that gets the lock second counts the first one and refuses | 2.19 / 3.92 / 2.36 / - | 180 |
| packages/permissions/test/harden-scopes.test.ts | (a) no expansion turns a refused condition into an allowing one > a refused role never allows, and its union with another role allows exactly what that role allows (property) | 4.24 / 3.37 / 4.35 / - | 50 |
| packages/server/test/background/records-index-fill.test.ts | records.index.fill > saves racing the pages of the fill are never lost from the index | 2.37 / 2.57 / 4.33 / 3.40 | 120 |
| packages/server/test/background/records-index-fill.test.ts | records.index.fill > records created, updated and deleted by the store between two runs end with the right entries | 2.30 / 3.11 / 3.88 / 2.64 | 120 |
| packages/server-admin/test/restore/auth.test.ts | C: a real run with restoreRemovedAccess > stays in auth when the auth phase fails, and the next call finishes it | 2.40 / 3.26 / 4.30 / - | 120 |
| packages/server-admin/test/restore/auth.test.ts | the guard no_owner_after > refuses a real run that would leave the tenant without an owner, and changes nothing | 1.77 / 2.32 / 3.55 / - | 120 |
| packages/jobs/test/drain.test.ts | drainOnce > a job that runs past the budget is aborted and is retried by the next pass | 4.12 / 4.15 / 4.21 / - | 30 |
| packages/server/test/workflows/flow.test.ts | the whole flow through the procedures > publish as data, a record change, an approval, a button and a signed incoming call | 2.44 / 3.68 / 4.09 / - | 90 |
| packages/server-admin/test/restore/source.test.ts | fakeSource > opens the latest capture at or before the moment, and closes it | 2.17 / 3.15 / 4.09 / - | 120 |
| packages/server/test/adapters/t15v-dodges.test.ts | dodge: slow and large — an access-point answer that drips one byte at a time stops at the timeout | 4.02 / 4.03 / 4.03 / - | 20 |
| packages/server/test/request-path/request-path.test.ts | role safety > the server entry starts with the safe role | 3.93 / 2.96 / 3.24 / - | 70 |
| packages/server/test/request-path/request-path.test.ts | role safety > with unsafeDbEnv('superuser') the server entry refuses to start | 0.31 / 2.52 / 3.61 / - | 70 |
| tools/records/test/index-fill-step.test.ts | the online step 0101_launch_record_index_fill > fills every tenant after one wait; a tenant without configuration is skipped | 2.05 / 3.70 / 2.26 / - | 120 |
| tools/records/test/index-fill-step.test.ts | the online step 0101_launch_record_index_fill > runs as the step file `pnpm db:online` loads, with the tenant handle of the runner | 1.38 / 3.60 / 1.98 / - | 120 |
| packages/server/test/procedures/invitation-link.test.ts | the link of an invitation email > never carries a host that is not an address of the invited workspace | 3.68 / 1.84 / 1.70 / - | 60 |
| packages/server/test/isolation/schedule.test.ts | the schedule across tenants (design part 37, 5; Q37.39) > TSCH attack 12: schedule.holds.sweep and schedule.calendly.sync run for A change nothing of B or C, and no key is in an answer, audit row, event, job failure, call record or log line | 2.46 / 2.60 / 3.65 / 2.78 | 120 |
| packages/server-admin/test/restore/imports.test.ts | a tenant restore and the imports of the restore point > with no hook registered: a running or queued import ends failed without chunks; a done one is untouched | 2.50 / 2.63 / 3.60 / - | 120 |
| packages/server/test/ai-eval/cli.test.ts | runEval of the workflow.step task > runs the step cases on the stand-in and writes the same report shape | 2.70 / 3.60 / 3.36 / - | 60 |

Readings TVSP2S05c asked for (test run 1 / verify / split, s): `feed/memory.test.ts` 1000 polls 6.36 / 8.04 / 7.22 of 18; `request-path.test.ts` 402 case 2.82 / 2.72 / 3.38 of 5; `ai-eval/builder.test.ts` 3.09 / 3.32 / 3.34 of 5; `online/0301_record_links.test.ts` step file 2.01 / 1.55 / 1.72; `apps/client/test/page-data-settings.test.tsx` slowest 1.44 / 1.91 / 1.90; `procedures/builder.test.ts` slowest 0.60 / 0.77 / 0.56; `isolation/print.test.ts` case 8 0.42 / 0.62 / 0.60; `connectors/leak.test.ts` 0.96 / 1.52 / 1.41; `tools/autobuild/coord.test.ts` board case 1.36 / 1.70 / 1.73; `implies.test.ts` 0.67 / 0.73 / 0.91.

K coverage: K1: 0 leaks (2510 cases, 0 failed; tenant tables covered 96 of 96; tenant procedures covered 225 of 225; tenant jobs covered 49 of 49) | K2: 100% (13003 of 13003 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow principal matrix 988, views resolve 165, matrix folder 5223))

Causes: ranked by seconds of wall time in the verify of 1,309.7 s (worker-seconds ÷ 3; import, environment and hook seconds are the split run's, so estimates for verify)
1. The tests' own time, about 800 s (2,398.3 s summed). It is spread wide: the top 30 files hold 23.8 %. The 516 new files are about 214 s of it. Largest: `packages/server/test/contract/preview-rights.test.ts` 47.4, `packages/server/test/isolation/procedures.test.ts` 46.4 (823 tests, grows with every procedure), `packages/records/test/index-plan.test.ts` 42.7, `packages/permissions/test/matrix/scopes.test.ts` 31.9 (3,604 tests), `packages/jobs/test/worker.test.ts` 26.3 (real waits), `packages/server/test/inbox/ai/takeover.test.ts` 25.3, `packages/server/test/inbox/ai/kpi.test.ts` 14.8 s in one test. Even all 30 at half their time would save only about 95 s of wall. Step: TVSP2S07
2. Imports, about 250 s, of which about 213 s are the 432 isolated files at 1.48 s each; the 644 files that share a context pay 0.03 s each. The largest single lever. Step: TVSP2S06
3. Hooks (`beforeAll`, `afterAll`), about 200 s: 146 s in isolated files (the isolation worlds and restore scratch databases), 50 s in shared ones. No JSON report shows them. Step: TVSP2S06 (shared setup); the largest files TVSP2S07
4. The lane and the cold typecheck, about 119 s: verify's test phase 1,309.5 s against 1,190.8 s alone (one pair of runs; TVSP2S01's runs of one tree differed by 77 s). CPU idle in the first minute is 1.5 %. Step: TVSP2S06
5. The end of the run, about 43 s: `node-alone` runs `tenant-drain` 32.6, `sql-isolation` 9.4 and `implies` 0.7 s one after another beside two idle workers. Step: TVSP2S06 (`implies`), TVSP2S05d (`sql-isolation`)
6. Browser environments (happy-dom), about 24 s for 444 files. Step: TVSP2S06

For the chain session: (1) TVSP2S06's brief says the workers are busy 60 % of the time. That figure leaves out imports and hooks; they are busy about 95 %, so a better order or fuller queue can win little beyond the 43 s at the end, and the time must come from import and setup cost. (2) From these figures 850 s is hard to reach: causes 2, 4, 5 and 6 are about 435 s together, and 460 s must go. (3) `packages/db/src/tenant-db.ts` (guarded) keeps the pools behind the connection peak of 94; TVSP2S05e starts with the test side. (4) `test:legacy` is over its 250 s acceptance limit now, 278.0 s, with the suite grown from 130 to 150 files. (5) No isolation assertion failed now and then in these four runs. (6) A CI change would not repair a cause found here; none is proposed.

## Done when

- `node autobuild/checks/s05b-report.mjs`: `report TVSP2S05b ok: 1 test run(s), 1 whole run(s), 3 failed tests named, baseline 1523 files, 57623 tests`.
- `node autobuild/checks/baseline-refresh.mjs --old TVSP2S01`: the `baseline-refresh ok` line under `Count:`.
- `node tools/test/count.mjs --show tools/test/count-baseline.json`: `1523 files, 57623 tests (48 skipped); commit e3eab4ff3`.
- `node autobuild/checks/count-mutations.mjs`: `count-mutations ok`.
- `node autobuild/checks/kpi-section.mjs TVSP2S05b KVSP1 KVSP2`: `kpi-section ok: TVSP2S05b KVSP1 KVSP2`. `docs/DECISIONS.md` ends with three `- TVSP2S05b:` lines.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0 (`.tmp/tvsp2/s05b-checks.log`).
- `guards.mjs`, `loosening.mjs`, `scripts.mjs`: exit 0. `sensitive-k.mjs --always`: `sensitive-k ok: K1 and K2 at target, coverage not below the measured one`. `pnpm kpi:k1 --gate` (193.1 s) and `pnpm kpi:k2 --gate` (58.9 s): exit 0.
- `node autobuild/checks/clean-db.mjs` ran last: `clean-db: erp_test rebuilt in 3.3 s; tenants 0, 24.7 MB`. After it only report checks that read files.

Deviations:
- Split and legacy ran with one more reporter (`.tmp/tvsp2/diag-reporter.mjs`, scratch) beside `dot` and `json`: the JSON report holds neither import times nor a test's own limit.
- `Old rows:` after every tenant's deletion comes from the split databases, not `erp_test`: I stopped a scratch script too late and its `clean-db.mjs` rebuilt `erp_test` first. To make every tenant deletable at once I set `created_at` and `closed_at` back in the local split databases.
- To prove the cause of the two split failures, two scratch copies of the tests stood in `tools/money/test/` and `packages/server/test/online/` for one run, then were removed.
- During the split run I read GitHub's job logs with `gh api` and ran short analyses of earlier reports, a few CPU-seconds each. Beside the verify ran only file reads and small shell commands.

Skipped: none. Nothing goes to `docs/HUMAN_TODO.md`.

Rule 14 search: not applicable (measurement only).

UI deferred: none.
