# Keeper repairs 2, item A: where the time of K1, K2 and K1's selftest goes

Container: 4 CPUs, 15 GB, PostgreSQL 16 on the same machine. Tree: main 615c860cc. Nothing else ran
beside a timed run. Limits (`tools/accept/suites.json`): K1 240 s, K2 100 s, selftest 300 s. As extras of S097
and S099, K1 has 220 s (twice) and K2 105 s: K1's best clean readings (221 to 243 s) are over 220 s.

## Before: three runs each

| Suite | Run 1 | Run 2 | Run 3 | Limit | Counts (equal in every run) |
| --- | --- | --- | --- | --- | --- |
| K1 | 386.7 s | 353.1 s | 357.2 s | 240 s | 3,614 cases, 130 tables, 306 procedures, 69 jobs, 68 files |
| K2 | 129.9 s | 114.0 s | 114.1 s | 100 s | 22,533 cases: frozen 737, preview 5,890, workflow 988, keys 371, views 165, webhooks 150, folder 14,232 |
| selftest | 738.5 s | 814.3 s | 779.5 s | 300 s | no fault 3,614 (0 failed), policy 3,614 (1,837 failed), membership 939 (630), handoff 29 (4), workspace-host 8 (1) |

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

## What was cut, by cause (no case, comparison or limit changed)

| Cut | Where | Before | After |
| --- | --- | --- | --- |
| Three workers wait for the database half their time | `tools/kpi/workers.ts`: one worker more than CPUs, from four CPUs on; one rule for K1 and K2 | 63 % of the CPUs busy | 84 % |
| K2 started a new process for 22 of its 24 files | `tools/kpi/k2.vitest.config.ts`: one process per worker with fresh modules, environment and connections per file, as K1 has | 114 to 130 s | 93 to 103 s |
| The set-up loaded the server's delete procedure with all its modules before it asked whether a tenant is to be deleted | `tools/db/prune-test-tenants.mjs`; every start of Vitest gains, K1 and K2 once, the selftest at each of its runs, GitHub's jobs too | set-up 7.0 s | 2.1 s |
| Round trips one after another | sign-in cases 11 and 12 of `cross-cutting.test.ts`; the internal hosts of `connectors.test.ts` case 10; `part-14-numbering.test.ts` case 6 | 4.2 / 3.7 / 3.1 s | 1.6 / 1.5 / 2.6 s (under load) |
| The list of tables came from the view `pg_tables` | `whole.ts` reads `pg_class` | 10 s of workers' time | not measured apart |

The number of workers comes from the CPUs in one place, `kpiWorkersFor`: 4 CPUs give 5, 2 CPUs give 1
(the ordinary rule), and so on. GitHub's runner for this public repository has 4 CPUs, so the rule gives
5 there; read in the log of main's run 51599852795, where never more than three files ran at a time
under the ordinary rule of CPUs less one. K1 and K2 are not among GitHub's jobs today.
Six workers were tried and are out: 265.7 s and a red case.

## After: K1 five full runs, K2 three

| Suite | Database at the start | Seconds | Red | Counts |
| --- | --- | --- | --- | --- |
| K1, run 1 | fresh (0 tenants, 27 MB) | 262.3 | 0 | 3,614 cases, 130 tables, 306 procedures, 69 jobs |
| K1, run 2 | fresh | 266.7 | 0 | the same |
| K1, run 3 | fresh | 264.0 | 0 | the same |
| K1, run 4 | 218 tenants, 81 MB | 281.5 | 0 | the same |
| K1, run 5 | 389 tenants, 96 MB | 283.8 | 0 | the same |
| K1, one more | grown (1,976 tenants, 262 MB) | 291.9 | 0 | the same |
| K2, runs 1 to 3 | 171 tenants, 62 MB (after a K1) | 93.5 / 95.3 / 102.9 | 0 | 22,533 of 22,533 |
| K2, one more | grown (2,147 tenants, 280 MB) | 93.3 | 0 | the same |
| Selftest, runs 1 to 3 | 111 / 132 / 152 MB | 580.3 / 568.9 / 573.5 | 0 | no fault 3,614 (0 failed), policy 3,614 (1,985 / 2,033 / 2,020 failed), membership 939 (630), handoff 29 (4), workspace-host 8 (1), the job without a case red |

Under `policy` more cases fail than before (1,837 / 1,856 / 1,868): with row security off a case sees the
rows of every file that runs beside it, and more run beside it now. The review compared the cases by name: under
membership, handoff and workspace-host the same cases are red as before. Under `policy` the set of red cases changes from run to run, in both
directions: 1,833 were red in all three runs compared, 17 and 52 that the old run had were green in one of the two new ones, 11 in both. They are cases that
are red only if another file writes at that moment; that this is chance and no lost detection is the review's inference.

K1's and K2's runs are from before the cut in the set-up (about 5 s less since then); the selftest's include it.

## The same hour, before and after (19:05 to 19:25 UTC, after the last cut)

The container's speed changes by the hour, so old and new were read once more side by side.

| Suite | 615c860cc with the race repaired | This branch | This branch and batch 1 together |
| --- | --- | --- | --- |
| K1 | 329.8 s, 837 CPU-seconds | 230.8 s, 780 CPU-seconds | 239.2 / 221.4 / 226.7 s, 3,637 cases, 0 failed |
| K2 | 109.6 s | 82.4 s | not run |

So the cuts take 30 % off K1 and 25 % off K2. In a fast hour both are inside their limits (240 s, 100 s); in a
slow one K1 is not (262 to 284 s above). The selftest is outside in either.

## How near the cases are to their own limits

K1 passed every run after the cuts (seven, and three more with batch 1), but more files at a time make each case longer. The cases nearest to their
limit, longest reading before and after:

| Case | Limit | Before (longest of 3) | After (longest of 5) |
| --- | --- | --- | --- |
| reports: T10B case 3: tenant job reports.export.pdf and tenant job reports.expo | 5 s | 4.35 s, 87 % | 4.90 s, 98 % |
| knowledge-playbooks: TKNW2 attack 9: only a published version reaches a prompt, of every te | 5 s | 4.31 s, 86 % | 4.03 s, 81 % |
| lifecycle: lifecycle: the export of A from a branch (the Neon stand-in) holds no  | 5 s | 2.56 s, 51 % | 3.66 s, 73 % |
| lifecycle: lifecycle: the live export of A holds no marker, id or address of B: r | 5 s | 2.54 s, 51 % | 3.57 s, 71 % |
| inbox: TINB2 attack 12: GET /api/inbox/widget/messages never returns a messag | 5 s | 2.95 s, 59 % | 3.51 s, 70 % |
| connectors: connectors: a connection changed in its row (base URL, host, way of se | 5 s | 2.48 s, 50 % | 3.48 s, 70 % |
| formulas: T07D attack 8: formula texts holding SQL or script fragments are data: | 5 s | 2.46 s, 49 % | 3.08 s, 62 % |
| print: T10A case 3: print.preview, print.render and print.emailPreview with a | 5 s | 2.37 s, 47 % | 3.02 s, 60 % |
| webhooks: T09E 4: an address inside gets no connection at create, test or delive | 5 s | 2.79 s, 56 % | 3.00 s, 60 % |
| inbox: TINB2 attack 4: one body naming A's Page and B's number stages each en | 5 s | 2.52 s, 50 % | 2.98 s, 60 % |
| lifecycle: lifecycle: no lifecycle procedure answers a record value, also while a | 5 s | 3.98 s, 80 % | 2.96 s, 59 % |
| connectors: connectors: case 10, update moves no connection to an internal address | 5 s | 2.36 s, 47 % | 2.91 s, 58 % |
| webhooks: T09E 1: B reaches A's endpoints and deliveries through no procedure th | 5 s | 2.50 s, 50 % | 2.86 s, 57 % |
| inbox: TINB2 attack 17: a widget visitor's lead joined with other channels' c | 5 s | 2.42 s, 48 % | 2.80 s, 56 % |
| knowledge-playbooks: TKNW2 attack 12: a tenant at its limits.aiRequests gets no model call  | 5 s | 2.01 s, 40 % | 2.77 s, 55 % |
| lifecycle: lifecycle: the tick working on the export and the deletion of A opens  | 5 s | 2.43 s, 49 % | 2.74 s, 55 % |
| connectors: connectors: case 10, rows written by the migrator with internal hosts  | 5 s | 3.48 s, 70 % | 2.68 s, 54 % |
| access-explain: tenant procedure access.explain: an id of B in a condition of A is a n | 5 s | 1.59 s, 32 % | 2.66 s, 53 % |
| cross-cutting: signin: 12. an enrolment-only session: SIGNIN_REQUIRED on every tenant | 5 s | 4.24 s, 85 % | 2.61 s, 52 % |
| webhooks: T09E 5: A's secret is in nothing B can read, and signs no call of B | 5 s | 2.13 s, 43 % | 2.56 s, 51 % |

The first two are in files of batch 1, which has split both (`claude/keeper-repairs-1-c`, ef1e56a1e). With both
branches together no case was over 65 % of its limit in three runs. **Without batch 1 the first one has 2 % of
room with five workers in a slow hour: the two branches belong together in main.**

## The test database grows (orders 378 and 381)

- **What stands in main already** (order 165, `tools/db/rebuild-grown.mjs`): a start of Vitest that finds a
  test database over 300 MB, and no other run beside it, drops and rebuilds it. One full `pnpm verify`
  leaves about 400 MB and 3,000 tenants, so what follows a verify starts from an empty database.
  "After three verifies" is therefore the state after one, and never lasts into the next run, unless
  another run is active at that moment: then the grown database is used and a line says so.
- **What growth costs below that limit**: K1 264 s fresh, 283 s with 200 to 400 tenants, 292 s at 262 MB. Of
  the last difference about 14 s are the set-up, which closes and deletes old tenants. The rest is spread
  over all files alike (about 8 %); no single query stands out. K2 does not notice it (93.3 s grown).
- **Who leaves tenants**: most test files leave the tenants they make; the set-up closes what is older than
  5 minutes and deletes what is closed for an hour and older than two. So several runs within two hours
  add up to the limit.
  Counted over one whole suite (2,271 files, 90,447 tests, 3,393 s, database 247 to 687 MB, 1,604 to 5,492
  tenants): 884 files made 3,869 tenants with `createTestTenant` and 878 of them left all but 67 behind. The most: `connectors/uses` 69,
  `entity-field/save` 58, `rollup/store-answer` 52, `store/numbers-entity` 51, `config/convert` 43, `rollup/answer` 41,
  `money/manual-rates` 41, `rollup/maintain` 40, `money/numbering` 39, `records-split` 38, `inbox/ai/reply` 38.
  No file stands out: the largest has 2 % of them. Making 878 files clean up would add a purge of 11 to 33 ms per tenant to every run; the
  shared start from a known state does it once for all, and is there.
- **One test was red because of the growth**, not only slow: `packages/server-admin/test/limits.test.ts`. The report it
  reads lists the 500 largest overruns of all tenants, and 573 stood there. Its own values are larger than any other now.
- **GitHub's runner** makes its database in each job: always the fresh state.
- **My first baselines** ran on a database made two hours before and used by nothing else since: near the fresh
  end. Its tenants were not counted then, so the exact state is not known.

