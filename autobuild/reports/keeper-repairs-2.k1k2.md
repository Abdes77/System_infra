# Keeper repairs 2, item A: where the time of K1, K2 and K1's selftest goes

Container: 4 CPUs, 15 GB, PostgreSQL 16 on the same machine. Tree: main 615c860cc. Nothing else ran
beside a timed run. Limits (`tools/accept/suites.json`): K1 240 s, K2 100 s, selftest 300 s.

## Before: three runs each

| Suite | Run 1 | Run 2 | Run 3 | Limit | Counts (equal in every run) |
| --- | --- | --- | --- | --- | --- |
| K1 | 386.7 s | 353.1 s | 357.2 s | 240 s | 3,614 cases, 130 tables, 306 procedures, 69 jobs, 68 files |
| K2 | 129.9 s | 114.0 s | 114.1 s | 100 s | 22,533 cases: frozen 737, preview 5,890, workflow 988, keys 371, views 165, webhooks 150, folder 14,232 |
| selftest | 738.5 s | open | open | 300 s | no fault 3,614 (0 failed), policy 3,614 (1,837 failed), membership 939 (630), handoff 29 (4), workspace-host 8 (1) |

K1's run 3 had one red case by chance (`experiments.test.ts`, attack 6): it lists the tables of the
scratch queues of other files and reads one that its file has dropped since. Repaired by cause.

## What the machine does during K1 (353 s, three workers)

- 890 CPU-seconds of the 1,412 there are: 63 %. PostgreSQL 356, Node 534. Disk wait 15 s.
- The workers are idle 47 % of the time (CPU profile of seven files): each waits for one statement at
  a time (626,000 statements a run, 0.2 ms and more each). Three workers cannot fill four CPUs.
- Before the first file: 11 to 13 s (global setup 6.4 s, the start of Vitest the rest); after the
  last one 4 to 5 s (the expected tables, procedures and jobs are read then).

| Part of the workers' time (1,030 s) | Seconds | Share |
| --- | --- | --- |
| Building worlds: 37 of them (35 files), 4.0 s each, two tenants at once | 151 | 15 % |
| Loading the modules of each file afresh | 88 | 9 % |
| Fingerprints: 2,607, median 18.5 ms (tenant rows 46 s, catalog twice each 10 s) | 58 | 6 % |
| `refresh`: 748, median 15.9 ms | 14 | 1 % |
| The cases themselves (calls through the app, jobs, races, planned waits) | about 720 | 70 % |

New database connections: about 3,000 a run at 7 to 10 ms each, about 30 s. No statement stands out:
the fingerprint's own is 7 % of PostgreSQL's time, everything else is below 2 %. A commit waits 0.6 ms
for the disk.

## K1 per file (median of three runs; fingerprints and worlds from an instrumented run)

| File | Cases | Seconds | of it cases | of it hooks | Modules | Fingerprints | World |
| --- | --- | --- | --- | --- | --- | --- | --- |
| schedule.test.ts | 43 | 78.3 | 73.7 | 4.6 | 0.7 | 54 in 2.2 s | 4.1 |
| jobs.test.ts | 72 | 63.5 | 58.6 | 4.9 | 5.2 | 282 in 6.0 s | 4.2 |
| inbox.test.ts | 40 | 54.5 | 48.8 | 5.6 | 4.9 | 53 in 2.0 s | 4.1 |
| procedures.test.ts | 464 | 28.8 | 23.7 | 5.0 | 5.0 | 464 in 7.6 s | 4.3 |
| procedures-2.test.ts | 464 | 27.9 | 24.1 | 3.8 | 0.5 | 465 in 9.3 s | 3.4 |
| print.test.ts | 17 | 27.2 | 14.9 | 12.3 | 0.8 | 10 in 0.7 s | 4.0 |
| platform-api.test.ts | 636 | 26.7 | 22.8 | 4.0 | 0.7 | 635 in 12.3 s | 3.4 |
| part-03.test.ts | 12 | 25.4 | 20.9 | 4.5 | 0.8 | 26 in 0.9 s | 3.7 |
| procedures-valid.test.ts | 169 | 24.1 | 19.9 | 4.1 | 0.8 | 170 in 3.5 s | 4.0 |
| tenant-restore.test.ts | 10 | 23.3 | 16.7 | 6.5 | 0.7 | 0 in 0.0 s | 0.0 |
| definer-temp-types.test.ts | 6 | 21.0 | 0.0 | 21.0 | 0.8 | 0 in 0.0 s | 3.6 |
| portal.test.ts | 85 | 20.8 | 15.7 | 5.2 | 0.8 | 83 in 1.9 s | 4.2 |
| hosting.test.ts | 27 | 20.3 | 19.4 | 0.9 | 0.7 | 0 in 0.0 s | 0.0 |
| cross-cutting.test.ts | 29 | 19.9 | 15.5 | 4.4 | 1.1 | 46 in 1.3 s | 3.9 |
| portal-data.test.ts | 26 | 19.6 | 13.1 | 6.5 | 0.8 | 0 in 0.0 s | 0.0 |
| knowledge-playbooks.test.ts | 13 | 18.3 | 14.3 | 4.0 | 1.5 | 0 in 0.0 s | 0.0 |
| data-sources.test.ts | 14 | 18.0 | 13.3 | 4.7 | 0.8 | 0 in 0.0 s | 3.7 |
| sso.test.ts | 14 | 17.5 | 10.9 | 6.6 | 0.9 | 29 in 1.0 s | 4.0 |
| experiments.test.ts | 28 | 17.3 | 12.9 | 4.4 | 1.5 | 22 in 0.7 s | 3.5 |
| part-14.test.ts | 38 | 16.8 | 8.1 | 8.7 | 1.0 | 35 in 0.9 s | 4.2 |
| lifecycle.test.ts | 14 | 16.8 | 14.7 | 2.1 | 1.3 | 0 in 0.0 s | 0.0 |
| connectors.test.ts | 8 | 16.7 | 12.2 | 4.5 | 1.0 | 0 in 0.0 s | 4.0 |
| workflows.test.ts | 6 | 16.5 | 4.2 | 12.3 | 1.0 | 20 in 0.5 s | 3.9 |
| limits.test.ts | 11 | 16.2 | 8.1 | 8.1 | 1.5 | 13 in 0.6 s | 3.8 |
| tables.test.ts | 520 | 16.1 | 14.4 | 1.7 | 1.4 | 0 in 0.0 s | 0.0 |
| webhooks.test.ts | 10 | 16.0 | 14.4 | 1.6 | 1.1 | 0 in 0.0 s | 0.0 |
| notifications.test.ts | 16 | 16.0 | 11.4 | 4.6 | 0.8 | 37 in 1.0 s | 3.9 |
| comments.test.ts | 7 | 14.7 | 5.4 | 9.4 | 1.2 | 12 in 0.4 s | 3.5 |
| kept-files.test.ts | 199 | 14.2 | 9.8 | 4.4 | 1.1 | 10 in 0.5 s | 3.8 |
| reports.test.ts | 5 | 14.0 | 8.3 | 5.6 | 1.2 | 13 in 0.6 s | 4.1 |
| oauth.test.ts | 22 | 13.9 | 9.3 | 4.6 | 1.1 | 0 in 0.0 s | 4.1 |
| formulas.test.ts | 9 | 13.1 | 7.9 | 5.2 | 1.0 | 13 in 0.5 s | 4.8 |
| import-version.test.ts | 5 | 11.8 | 4.4 | 7.4 | 1.2 | 2 in 0.1 s | 4.8 |
| knowledge.test.ts | 14 | 9.5 | 4.4 | 5.1 | 1.1 | 12 in 0.3 s | 4.0 |
| theme-public.test.ts | 10 | 9.3 | 1.3 | 7.9 | 1.4 | 9 in 0.3 s | 4.8 |
| email.test.ts | 9 | 8.8 | 3.3 | 5.4 | 1.2 | 24 in 0.6 s | 4.0 |
| offline.test.ts | 9 | 8.6 | 7.3 | 1.3 | 1.3 | 0 in 0.0 s | 0.0 |
| access-scopes.test.ts | 5 | 8.6 | 2.6 | 6.0 | 1.2 | 8 in 0.3 s | 3.8 |
| access-explain.test.ts | 4 | 8.4 | 3.5 | 4.8 | 1.1 | 5 in 0.3 s | 4.7 |
| settings-module.test.ts | 14 | 8.3 | 6.6 | 1.7 | 1.5 | 0 in 0.0 s | 0.0 |
| audit-log.test.ts | 9 | 7.8 | 6.3 | 1.5 | 1.4 | 0 in 0.0 s | 0.0 |
| changes.test.ts | 13 | 7.6 | 5.4 | 2.2 | 1.3 | 0 in 0.0 s | 0.0 |
| record-storage.test.ts | 7 | 7.6 | 6.9 | 0.6 | 1.2 | 0 in 0.0 s | 0.0 |
| sign-in-tables.test.ts | 93 | 7.4 | 7.2 | 0.1 | 0.1 | 0 in 0.0 s | 0.0 |
| billing.test.ts | 15 | 7.1 | 2.3 | 4.8 | 1.3 | 12 in 0.3 s | 4.1 |
| client-functions.test.ts | 22 | 7.0 | 1.8 | 5.2 | 1.1 | 2 in 0.2 s | 4.0 |
| resolved-cache.test.ts | 2 | 6.5 | 0.9 | 5.6 | 1.6 | 0 in 0.0 s | 4.1 |
| config-rows.test.ts | 8 | 5.8 | 0.4 | 5.4 | 1.7 | 4 in 0.1 s | 4.9 |
| fleet.test.ts | 6 | 5.8 | 4.9 | 0.9 | 1.7 | 0 in 0.0 s | 0.0 |
| org-units.test.ts | 7 | 5.7 | 0.9 | 4.8 | 1.3 | 8 in 0.2 s | 5.0 |
| record-type-moves.test.ts | 21 | 5.4 | 4.7 | 0.7 | 1.2 | 0 in 0.0 s | 0.0 |
| rollouts.test.ts | 8 | 5.4 | 4.7 | 0.7 | 1.5 | 0 in 0.0 s | 0.0 |
| portal-domains.test.ts | 9 | 4.8 | 2.8 | 2.0 | 1.2 | 0 in 0.0 s | 0.0 |
| health-ready.test.ts | 1 | 4.7 | 0.1 | 4.6 | 1.2 | 0 in 0.0 s | 3.9 |
| part-32.test.ts | 5 | 4.4 | 3.2 | 1.2 | 1.5 | 0 in 0.0 s | 0.0 |
| config-resolved-pages.test.ts | 14 | 4.1 | 2.1 | 2.0 | 1.2 | 0 in 0.0 s | 0.0 |
| reporting-copy.test.ts | 8 | 4.1 | 2.0 | 2.1 | 1.7 | 0 in 0.0 s | 0.0 |
| workspace.test.ts | 8 | 3.8 | 2.1 | 1.8 | 1.3 | 0 in 0.0 s | 0.0 |
| logs.test.ts | 9 | 3.6 | 3.1 | 0.5 | 1.8 | 0 in 0.0 s | 0.0 |
| queue.test.ts | 7 | 3.5 | 2.7 | 0.8 | 1.2 | 0 in 0.0 s | 0.0 |
| connection-uses.test.ts | 3 | 2.8 | 2.3 | 0.5 | 1.3 | 0 in 0.0 s | 0.0 |
| part-14-numbering.test.ts | 6 | 2.8 | 2.2 | 0.6 | 1.9 | 20 in 0.4 s | 0.0 |
| config-conversion.test.ts | 1 | 2.0 | 1.7 | 0.3 | 0.2 | 0 in 0.0 s | 0.0 |
| staff.test.ts | 211 | 2.0 | 1.4 | 0.6 | 1.6 | 0 in 0.0 s | 0.0 |
| dispatch-role.test.ts | 4 | 1.8 | 1.7 | 0.1 | 1.5 | 0 in 0.0 s | 0.0 |
| staff-access.test.ts | 4 | 0.4 | 0.2 | 0.2 | 1.8 | 0 in 0.0 s | 0.0 |
| client-role.test.ts | 1 | 0.1 | 0.1 | 0.0 | 0.0 | 0 in 0.0 s | 0.0 |
| whole.test.ts | 8 | 0.0 | 0.0 | 0.0 | 1.8 | 9 in 0.0 s | 0.0 |

## K2 per file (median of three runs)

320 CPU-seconds of 456 (70 %), three workers, one process per file; before the first file 7.8 s.

| File | Cases | Seconds | Modules |
| --- | --- | --- | --- |
| permissions/test/preview-matrix.test.ts | 5890 | 37.3 | 0.9 |
| permissions/test/matrix/scopes.test.ts | 1803 | 33.3 | 0.6 |
| permissions/test/matrix/delegation.test.ts | 3721 | 23.2 | 0.4 |
| permissions/test/matrix/part-03.test.ts | 602 | 20.3 | 0.4 |
| permissions/test/matrix/scopes-table.test.ts | 1801 | 18.6 | 0.5 |
| permissions/test/matrix/tags.test.ts | 898 | 17.7 | 0.5 |
| permissions/test/matrix/part-14.test.ts | 52 | 16.8 | 2.6 |
| permissions/test/matrix/part-10b.test.ts | 353 | 14.8 | 2.8 |
| server/test/api-keys/matrix.test.ts | 371 | 12.0 | 8.3 |
| permissions/test/workflow-principal-matrix.test.ts | 988 | 9.7 | 0.4 |
| server/test/webhooks/payload-matrix.test.ts | 150 | 9.5 | 4.2 |
| permissions/test/contract/matrix.test.ts | 737 | 9.5 | 0.4 |
| permissions/test/matrix/portal.test.ts | 1234 | 8.1 | 0.5 |
| permissions/test/matrix/part-36.test.ts | 254 | 7.0 | 0.3 |
| permissions/test/matrix/part-14-numbering.test.ts | 10 | 7.0 | 2.8 |
| permissions/test/matrix/actions.test.ts | 1956 | 6.8 | 0.5 |
| permissions/test/matrix/part-07c.test.ts | 41 | 6.2 | 0.4 |
| permissions/test/matrix/part-32.test.ts | 945 | 4.5 | 0.5 |
| permissions/test/matrix/part-10a.test.ts | 145 | 4.3 | 1.6 |
| permissions/test/matrix/part-07d.test.ts | 225 | 3.4 | 2.0 |
| permissions/test/matrix/part-37.test.ts | 43 | 1.9 | 0.3 |
| permissions/test/matrix/part-06a.test.ts | 29 | 0.9 | 0.4 |
| config/test/views-resolve.test.ts | 165 | 0.8 | 0.6 |
| permissions/test/matrix/part-ts10a-pages.test.ts | 120 | 0.3 | 0.2 |
