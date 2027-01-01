# TAB3S14d: review of the merge of main 20ffb91152

Model: opus
Since TAB3S14c: the merge 8f58b3ec8f brought `main`'s lines into the reviewed files, and 6cd1fc6823 made two merge lines of the contract log change records. Joined by hand were walk.ts with budget.ts, facts.ts, two test files, the logs, kpi.json and the frozen manifest; the code is right, and kpi.json again holds `main`'s figures for K1 to K6 (TAB3-R6).

I did not see the work. I read code; no test, typecheck, database command or server was run, because a long run uses this machine. I ran eight short checks that only read files: `frozen`, `blocks-first`, `experiments-imports`, `region-sweeps`, `staff-jobs`, `job-account`, `personal-tables`, `feature-keys`. All passed.

**How I compared.** For each of the 42 files both sides changed I replayed the three-way merge (base 2efc83bb8f) and compared it with the tree. 31 are the plain merge, byte for byte. The other 11 had a conflict: autobuild/FINDINGS.md, autobuild/kpi.json, docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/DECISIONS.md, docs/KPI_LOG.md, tenant-tables.test.ts, walk.ts, fleet/alert-rules.test.ts, facts.ts and tools/contract-frozen.json. No file that only the track changed was touched. Of the files only `main` changed, one differs from `main`: budget.ts.

## 1. walk.ts and budget.ts

Verdict: right, no behaviour lost.

- budget.ts:24 to 46 holds the 5,000 ms, `NO_ANSWER`, `NoAnswer` and `answerOf`. The body is the one the track had; `code` is still `'no_answer'`.
- walk.ts:22 gives `answerOf` and `NO_ANSWER` out again, so close.ts:13, watch.ts:47, steps/mend-index.ts:12 and steps/watch.ts:19 import as before.
- There is one class, so `error instanceof NoAnswer` (walk.ts:184) still fills the list of silent databases, and `code === NO_ANSWER` (steps/watch.ts:98 and 142) still holds, because `fleetErrorCode` answers the `code` of the error.
- `silentIn`, `notePosition`, `kindsOf` and `UNFLUSHED` are the track's lines. `main` still imported `updateCursor` here; the track does not use it, and the merge left it out.
- No circular import: budget.ts imports nothing, and walking the imports from walk.ts never comes back to it.

## 2. facts.ts and deadline.ts

Verdict: right.

- The track had moved `DeadlineError` and `withinDeadline` to deadline.ts; `main` had removed the queue constants beside them. Both are gone from facts.ts, which imports the two from deadline.ts (line 26) and uses `withinDeadline` at 72, 128, 139 and 205.
- deadline.ts has the same text, name, message and `unref` as the class and function `main` still had.
- The removed `LAG_QUEUES`, `FAILURE_PAGE`, `HOUR_MS`, `CLOSE_TIMEOUT_MS` and `ReadinessQueue` have no use left in the file. Everything else in it is `main`'s.

## 3. packages/db and the engine

Verdict: no rule of design 5.7 is broken.

tenant-db.ts, platform-api.ts, touch.ts, tenant-access.ts, fleet/tick.ts, fleet/cursors.ts and both experiments folders (but walk.ts) are unchanged by the merge. So are leases, pace and cursors.

| Change of main | What it means for the engine |
| --- | --- |
| registry.ts: a second key ring, for `dispatch` alone | The platform's work uses the roles `admin` and `client`; their ring and both caches (60 s, 5 min) are as before. |
| region-sweep.ts, schedules.ts: a retired or foreign database is not served | The hourly job of a tenant's tests runs where its database is served. A schedule is not claimed where it is not, or while the list cannot be read, so no run is lost. |
| queue.ts, queue-figures.ts: staff read through functions | No file of the engine opens a queue or reads its figures. |
| `databases_state_guard` (3012, 3016) | `disabled`, `preparing` and `retired` stay refused while a tenant points at the database, so a tenant with tests always has one that is in use. |
| migrate.ts, versions.ts | See point 7. |
| pg-error.ts, schema files, index.ts | Additions only. |

- **A database that does not answer, or is not served.** `closing`, `upkeep` and `mend-index` report it, pass it by and come back in the next pass, as before. Where the tenant's own job does not run, `watched_until` passes and the page gives the version before (rules 2 and 7).
- **A database whose migrations are behind.** A read of `return_wanted` or `experiment_applies` fails there, is reported and changes nothing. A release does not get so far: `db:versions --gate` runs in the migrate job and before each deploy (ci.yml:490 and 576), and it compares names and checksums, not the last name.
- **Rules 1, 3, 4, 5, 6, 8** hang on the guard, the apply, the `rev` and the triggers, none of which changed.
- **The time before the engine's part** (TAB3-R7). `rulesPart` runs before `experimentsPart` (tick.ts:275). Since `main`, the two queue rules ask the databases also where the staff process has no login of the queue; before, they answered at once there. A silent database costs up to 5 s in `worker_down` each minute and 5 s more in `jobs_failing` every five minutes, of a cron budget of 12 s. With one to eight silent databases the engine loses about one tick in five. With more than eight, asked eight at a time, it may get no turn while that lasts. Then nobody confirms the platform's tests and the old version is given (rule 7), but a return that is wanted waits. This is read, not measured.

## 4. Alert rules

Verdict: right.

- `FLEET_RULES` has 24 entries (alert-rules.ts:587 to 612): 13 before the figures, `figuresMissingRule`, the seven of the track in their order, then the three of advertising.
- `LIFECYCLE_RULES` has 11. 24 and 11 are the 35 of test/lifecycle/alert-rules.test.ts:461; test/fleet/alert-rules.test.ts:716 asks for 24.
- alert-rules.ts is the plain merge. The seven rules are of subject kind `platform` and read platform tables only, so `notReached` and `servedDatabaseIds` do not concern them.
- test/fleet/alert-rules.test.ts holds `main`'s two new cases and the billing seam beside the track's filter of its own rules. Both sides are whole.
- The comment at test/lifecycle/alert-rules.test.ts:448 says "these ten rules"; they are eleven (TAB3-R8). Both sides had it.

## 5. delete.ts and the table counts

Verdict: right.

- `main` changed comments and the order of a type only. `lockTenant` is at line 435, the row of `platform.tenants` goes at 487, and `experiment_index`, `experiment_switches` and `experiment_touches` go at 499 to 501, in the same transaction.
- I counted tenant-tables.ts: 82 `keep`, 69 `restore`, 9 `transient`, 7 `guard`, 2 `counter`, so 169 tables. The second count is 82 without the two feed tables and the three payment tables: 77. `personal_pages` is the new `restore`. The five tables of the engine are `keep`.

## 6. The frozen contract

File: `docs/contracts/tenancy.md`. All hashes below are `sha256sum` of `git show <commit>:docs/contracts/tenancy.md`.

| Commit | Hash | What |
| --- | --- | --- |
| 90fd5cacbc | 24da8a91bafa… | the track before |
| a2106c72a0 | 142357704fe7… | main |
| d296357086 | ee336cf5d19f… | the track's rows on it |
| 2efc83bb8f | 057e429eb8f6… | main |
| f57214cdb3 | 996d9a9d7dc0… | the track's rows on it |
| 20ffb91152 | 15fb0c21cf76… | main now |
| 6cd1fc6823 | c876889f9e97… | the merged file |

- The track's text against `main`'s is the same difference in all three pairs (1423 to ee33, 057e to 996d, 15fb to c876; the changed lines have one digest). It is line 131 changed and lines 135 to 137 added, all in section 3 (lines 63 to 146).
- Line 131: `experiments_open()` also answers `return_wanted text`. The three new rows are `experiment_policy`, `experiment_touch_counts` and `experiment_touch`. They are word for word the rows of 24da8a91bafa…, which TAB3S13.review.md reviewed. No line of `main` is removed or weakened, so nothing became less strict.
- What the merge brought to the track's file is exactly `main`'s own change from 057e to 15fb (same digest). So the merged file, c876889f9e970e70b787dee552e2a4bb4f64e8cc58419f03c6af9363f9ce666e, holds both sides whole. Its merge line names the real parents, and tools/contract-frozen.json has its hash.
- The change of form is needed: DECISIONS.md:18675 and 20544 are merge lines of `main` that already name 142357704fe7… and 057e429eb8f6…, and a hash can be a merge parent once (docs/HOWTO.md, "How to change a frozen contract", 3). `node tools/checks/frozen.mjs --reviewed` passes with this report in place.

**Approved:** `docs/contracts/tenancy.md` at ee336cf5d19f2bc9c402f4c54b6d564c537704f450f3555f3a510e4bb6efa01e.

**Approved:** `docs/contracts/tenancy.md` at 996d9a9d7dc0a175bc6f681b7e488746fe1b15527ff9f6310c0de875e295f6de.

## 7. Migrations and checks of main

Verdict: no order problem, no right changed on a table of the engine.

- The runner applies each file by name and skips those recorded. `main`'s platform files 3010 to 3016 and 3115 name `platform.databases`, `database_versions` and `database_checks` only; tenant 3011 is functions and a policy of schema `jobs`, tenant 4730 is `personal_pages`. No file of the track names any of these, so either order gives the same result, also where 4730 is applied before 4322, 4324 and 4328.
- 3013 takes rights on `platform.databases` from `erp_admin`, and on no other table. The engine writes nothing there.
- 4326, 4327 and 4329 carry `erp:no-transaction`; the new `--all` run uses the same `applyFile` for them.
- The page of the databases judges a schema by digest, so the track's lower numbers are seen as missing although `latest` stays 4730.
- `main` adds no check file. Its changes to `markers`, `deploy-config`, `ci-workflow`, `e2e-gate` and the lists of `blocks-first` and `egress-only` ask nothing of the track, which has no client route and no outside call.
- K1 asks for every tenant table, procedure and job. `experiment_applies` has its row in tenant-rows.ts:1401, and the two touch functions stand in client-functions.test.ts:342 and 343.
- logged.test.ts now also finds `queueReader` and `openTenantPool`; no file of the engine uses either.

## 8. The logs

- No line of `main` or of the track is lost in DECISIONS.md, but the two contract lines that changed form. Lines of the track's side missing from FINDINGS.md, ARCHITECTURE.md and BUILD_REPORT.md are older lines of `main` that `main` itself replaced.
- The section of this merge in DECISIONS.md has three `#` where its neighbours have two, and does not say that two merge lines became change records; the lines themselves do (TAB3-R8).
- **autobuild/kpi.json** (TAB3-R6). K1 to K6 are `main`'s again. K1 says 167 of 167 tenant tables; the merged tree has 169. K4 names the migrations of `main` as applied under load, not the track's eleven. The engine's own figures (KTB) are the track's.

## Findings

| Id | Severity | Where | Repair |
| --- | --- | --- | --- |
| TAB3-R6 | low | autobuild/kpi.json, K1 to K6 | The fault of TAB3-R5 is back with this merge. Measure them on the merged tree before the release, K1 first: it must say 169 tenant tables. K4 should name the track's migrations. |
| TAB3-R7 | low | packages/server-admin/src/fleet/tick.ts:275, alert-rules.ts:374 and 405 | Silent tenant databases can take the time of the engine's part in the cron tick. Nothing to repair before the merge. Note it in FINDINGS.md; later give the queue rules a share of the tick, or run `experimentsPart` first. |
| TAB3-R8 | low | packages/server-admin/test/lifecycle/alert-rules.test.ts:448; docs/DECISIONS.md:20672 | Say eleven rules; give the heading two `#` and name the two change records in one line. |

Nothing found that attacks code live in `main`, so there is no review-open-points-d.md.

## Tests to run

- packages/server-admin/test/experiments, packages/server/test/experiments
- packages/server-admin/test/fleet, packages/server-admin/test/lifecycle, packages/server-admin/test/export-delete, packages/server-admin/test/automations
- packages/server-admin/test/coverage.test.ts, test/gate, test/overrides, test/tenant-access
- packages/server/test/health and packages/server/test/isolation (whole folders)
- packages/db/test/tenant-tables.test.ts, experiment-policy-tables.test.ts, experiment-policy-functions.test.ts, experiment-touch.test.ts, queue-figures.test.ts, write-path/exports.test.ts, test/contract, test/registry, test/regions
- with ERP_SLOW_TESTS=1: packages/db/test/migrate, packages/db/test/hosts/like-main.slow.test.ts, packages/server-admin/test/fleet/registry-rows.slow.test.ts
- `pnpm verify` and K1 to K6 on the merged tree

Verdict: pass
