STATUS: DONE
# main (2efc83bb8f) merged into TS7E

Not pushed. Not proven here: the full `pnpm verify`, which runs after this step with the machine to itself. An independent review is still to come.

## The two sides
- Ours, 3cbe025e2d: an old TS7B (b0c04a8bf) and main f91b68c12, joined by this track; TS7ES01 (migration 3120); the repairs of merges 1 and 2.
- Theirs: main with the final TS7B (pull request 192, 4117a99956, head fbb43eb674), which joined the same region code with main's registry, queue and worker by itself and was reviewed seven times.

Git had two merge bases (f91b68c12, b0c04a8bf). Main's file was taken whole in every conflict, and what only this track has was put on it again. `git diff origin/main` is therefore the whole of this track, and short.

## Conflicts (56)
| File | Settled |
| --- | --- |
| db `contract.ts`, `index.ts`, `platform-api.ts`, `role-check.ts`, `client-role.extras.json` | main's; it holds every line of ours |
| db `queue.ts`, `region-sweep.ts`, `registry.ts` | main's join, see the repairs |
| db `schema/platform.ts` | both: main's, and the six tables of 3120 |
| db tests `guard`, `registry-env`, `dispatch`, `touch` | main's |
| db test `recording.ts` | main's way to tell a tenant pool; repaired, see "Found on the way" |
| jobs `lane.ts`, `drain.ts`, `worker.ts`, `schedules.ts` | main's, with the three guards below |
| jobs tests `region-databases`, `region-loops`, `schedules` | main's, with ours' cases that main has not |
| server-admin `fleet/locales/en.json`, `export.ts`, `delete.ts`, `auto.ts`, `procedures/delete.ts`, `procedures/export.ts`, `export-delete.test.ts` | main's |
| server-admin `archive.ts` | main's, with the region filter |
| server `connectors/oauth/callback.ts`, `middleware/procedure-errors.ts`, `portal/app.ts`, `advance-support.ts` (test), `regions/loops.test.ts`, `isolation-inputs/platform-api.ts`, `isolation/platform-api.test.ts` | main's |
| server `isolation/client-functions.test.ts`, `isolation/world.ts` | both: the eight trigger functions, the five fingerprints of 3120 |
| tools `accept/suites.json`, `checks/index.json`, `dev/lib.mjs`, `dev/secrets-env.test.ts`, `jobs/rebuild.ts` | main's |
| tools `regions/set.mjs`, `regions/test/set.test.ts` | main's (TS6C is out), with TS7E-F1 |
| `docs/contracts/tenancy.md`, `tools/contract-frozen.json` | main's, byte for byte; a merge line, and our last merge line made a change record |
| ARCHITECTURE, DECISIONS, HOWTO, KPI_LOG, RUNBOOK, THREAT_MODEL, FINDINGS | main's, then the lines only this track wrote. The automatic join had whole sections of TS7B twice, in the old and the final wording: the old ones are gone |
| `docs/acceptance/suites.json`, `autobuild/kpi.json` | main's; our one entry main lacks (`blocks:chat`) added |

Joined without a conflict and set back to main's: `accept.test.ts`, `line.test.ts` and `env.test.ts` (then ours' row added to `line.test.ts`), `parts-tick.ts`, `managers-job.ts`, `region-sweeps.mjs` (then ours' names added). `lifecycle/other-region.ts` was a second definition of `servedElsewhere` and `OTHER_REGION` and is deleted.

## The repairs of our merges
| Repair | Now |
| --- | --- |
| **Merge of TS7B** | |
| both lifecycle runners end `other_region` | main's own: `delete.ts` `mayDelete`, `export.ts`; also a restore (`restore/engine.ts`) |
| no automatic deletion for another region | main's own: `servedByStaffSql` in `dueSql` (`auto.ts`) |
| no archive run for a database of another region | **carried over** (`archivedDatabaseIds`, `archive.ts`) |
| `other_region` in the alert's codes | main's own (`alert-rules.ts`) |
| OAuth callback on the app host | main's own (`callback.ts` `servedElsewhere`: asked before the connection is read); our test carried over |
| `ads-managers` is `perDeployment` | main's own, with `billing-meter` and `door-clean` |
| TS7E-F1 in `OPENING_WAITS_FOR` | **carried over**; main calls the same thing low (TS7B-F8), the stricter holds |
| tenant pools told by the calling file | main's own: by the pool's options; `madeByTenantPools` is gone |
| role check in `role-check.ts` with `JSON_TYPES` | main's own |
| **Merge 1** | |
| process group with `secretsEnv` in `stack.mjs`, and its test | main's own, and more |
| `export-delete` case in three | main's own split |
| limits, `check:selftest` as an extra | no longer applies: main's list fits its cap by itself |
| **Merge 2** | |
| `queueDatabases` by region before a credential, unfit none, `main` without a row only in the control plane | main's own, same rule |
| `queueDatabasesUnlisted` | main's own: `worker.ts` (`ownMain`), `drain.ts` (`lastLists` per region and role) |
| `namedQueueDatabases`, `queueUrlInEnvironment`, `servesQueueDatabase` | main's own: `namedDatabases`, `localDispatchIds(env, 'admin')`, `servesDatabase` |
| a refused list asks the row (repair R1) | **replaced by main's recorded rule**: `main` alone goes on, every other database is refused. Stricter for all but `main` |
| note `jobs.serves` per region | main's own; the staff note too |
| an unfit process writes no note, and reads none | **carried over** (`worker.ts` `say`, `drain.ts` `servedByWorker`) |
| a schedule of another region's database | main's own, stricter: not even claimed |
| `wakingSchedules` asks the region | **carried over** |
| `other_region` at each look of `mayDelete` | main's own; our row in `line.test.ts` carried over |
| the untold count and `skippedAloud` by region | main's own (`dueSql`); our test carried over |
| `region-sweeps` refuses the test seam | **carried over**: `namedDatabases`, `databaseIds`; its fixture rewritten |
| `dispatchConfigured` in a region | main's own, wider: a key ring is enough |
| TS7ES01 | **carried over whole** |

## Migration 3120 and its surroundings
- The number is free (main has 3100, 3110 to 3114, 3300, 3310). The file is unchanged.
- It has no `create or replace` and drops nothing; no function or trigger of its names is in any of main's migrations. So neither order can bring an old body back.
- Main's 35 platform files since f91b68c12 that this branch lacked redefine none of `resolve_host`, `tenant_runtime`, `billing_state`, `auth_subscription_seats`, `serving_region`, and drop, disable or replace no trigger. `triggers.test.ts` reads those four functions from the merged catalog and finds every table and column they read marked.
- New triggers of main beside ours: `meter_note_*` (0670) on `tenants`, `plans`, `tenant_overrides`, `tenant_billing`; `tenant_billing_clock_written` (5981). Ours run after the row is written and compare named columns; none of main's new columns (`clock_event_at`, the checkout ones) is sent to a region today.
- Applied both ways: to databases that had 3120 before main's files, and to new ones in the order of the numbers (`regionScratch`, `twoRegions`).
- `eu-statements.test.ts`: the same numbers as before (10/13, 10/13, 10/21, 10/22, 10/8).

## Found on the way
- `recording.ts` (tests): since TS6C's time limit the registry's questions go on a reserved connection, where the recorder wrote `reserve` and not the statement. So "no credential of another region was read" could not fail in `role-safety.test.ts` and in ours. The statement now takes the place of `reserve`; no count changes.
- One point of main by itself, repaired here with the archive runs: TS7E-F2, area region isolation, low while North America is closed.

## Tests
| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install`, `db:setup`, `db:migrate` | 0 each | 92 files applied to erp_dev; later 0, twice |
| `pnpm typecheck`, `lint`, `check` on the committed text | 0, 0, 0 | 51 checks, 339 fixtures; the first typecheck and lint were red on one missing import, one argument and three lines of layout |
| `pnpm test:contract` regions of db and server, jobs region tests, other-region, line, tools/regions | 1, then 0 | 1 red of 544: `queue-databases.test.ts`, by the recorder ("Found on the way"); repaired |
| `pnpm test:contract packages/db packages/jobs packages/server-admin tools` | 0 | 777 files, 15,247 passed, 0 failed, 11 skipped; 1,015 s |
| `pnpm test:contract` server isolation, regions, billing, billing-stage, connectors, portal, request-path, feed, health, advertising, background, permissions, signup, and every `test/contract` folder | 0 | 378 files, 16,907 passed, 0 failed; 826 s |
| `frozen.mjs --reviewed`, `blocks-first.mjs`, after the merge commit | 1, then 0; 0 | 54 files; red on the missing path in the copied review (Deviations) |

Three carried guards were taken out once and put back; each time one case went red: `wakingSchedules` (`region-loops.test.ts`), the unfit note (`region-databases.test.ts`), the archive's filter (`other-region.test.ts`). No limit, skip or exception was changed, and no test left. Two of ours say another rule now: `guard-refused-list.test.ts` (main's rule for a refused list) and `queue-databases.test.ts` (the functions that are gone).

## Not verified
- The full `pnpm verify`, `test:e2e`, `test:a11y`, every KPI and acceptance suite.
- Two real workers of two regions side by side.

## For the briefs
Named in autobuild/steps/TS7ES*.md, changed since f91b68c12:
| Brief | Was | Is |
| --- | --- | --- |
| TS7ES07c | `queueDatabases` over `databasesWhere`; the worker keeps `queueDatabasesUnlisted` | one function in `packages/db/src/queue.ts`; each credential read already ends after 10 s (`credentialOpens`) and rejects the list; without a list the callers decide (`worker.ts` `ownMain`, `drain.ts` `databasesToServe`) |
| TS7ES07c | `databases_list`, `database_region`, `database_endpoint`, `dispatch_endpoint` without a limit of their own in the text | `REGISTRY_LIMIT_MS` (35 s) in `platform-api.ts`; no answer is `NoAnswerError` (`NO_ANSWER`), which `connection-failure.ts` counts as a lost connection |
| TS7ES07c | `databaseRegion` asks the row when the list is refused | `main` counts as `eu` in the control plane without a list; nothing else goes on |
| TS7ES04 | `lifecycle/other-region.ts`, `servedHere` | `servedElsewhere`, `servedByStaffSql`, `OTHER_REGION` in `lifecycle/operations.ts`; a restore refuses too |
| TS7ES04 | `archiveRuns` walks `servedHere` | `archivedDatabaseIds` in `archive.ts` |
| TS7ES06b | `OPENING_WAITS_FOR` with TS6C | without it; TS7E-F1 stays |
| TS7ES06a, 06b | `provision.ts` resolves the region inline | `regionAt`; new `signupProvisionState`, which `signup.status` uses |
| TS7ES08a | `networkRefuses({ tenantId, features, request })`, `handoffPolicy(tenantId, auth, features)`, `tenantFeatures` in the policy's dependencies | no `features` any more: a saved policy and network list hold whatever the tenant's features (J-3). `handoffPolicyFor` answers null for every tenant of another region and reads nothing |
| TS7ES08b, 08c | `invitedHere` for the seat of a directory's member | `verifiedEmail` in `auth/handoff.ts`; `requireRoom` takes the address; `sso/identity.ts` asks `emailProven` |
| TS7ES05, 09 | `ROUTE_LIMITS` rows of `route-limiter.ts` | rows may have `except` and `now`; new `SIGNED_ROUTE_LIMITS` (refused signatures); `/api/pay/*` is new |
| TS7ES07a | about 100 callers of `platformApi()` | new functions a request may call in a region and the copy does not hold: `assistant_mode`, `personal_switch`, `door_count`, `door_count_all`, `door_use`, `door_clean`, `tenant_own_plan`, `closed_tenants_of`, `plan_by_offer`, `payment_account_get`, `_find`, `_put`, `_set`, `oauth_client_refusal_note`, `oauth_refresh_outcome_note`, `oauth_refreshed_at`, `automation_state`, `automation_content`, `automation_totals_put`, the `billing_*` and `meter_*` of 0647 to 0670 and 5980 to 5989 |
| TS7ES07a | `me.get` | also answers `shell`, and filters `personal.*` by `personal_switch` (a fourth switch asked of the platform) |
| TS7ES07a, 07c | a closed tenant is walked by nobody | `tenant_settles` and `settling_tenants` (4534) are asked by schedules and by the payments hook: a region without the platform needs an answer for both |
| TS7ES07a | `billing_event_once` | `billing_event_begin`, `_finish`, `_release` (a lease); the webhook's state lies in `billing_subscription_marks` |
| TS7ES08c | `recording.ts`: `reserve` as text | the statement sent on the reservation |
| TS7ES10a, 07b, 07c | cron jobs `perDeployment`: four | six: `billing-meter` and `door-clean` too |
| TS7ES10b | `IGNORE` of `e2e-gate.mjs` | has `second-factor/**` |
| TS7ES12 | core 12,590 of 12,600 s, `check:selftest` an extra | main's list: `check:selftest` is core again; 12,594 of 12,600 s, all 15,849 of 16,200 s: 6 s of room |

Files of another track that main brought and that lie in this track's folders, left as main has them: `autobuild/steps/TUI02*` (27 files), `autobuild/steps/TUI09*` (21), `tui02-checks.mjs`, `tui09-checks.mjs`, and their reports.

Deviations: none left. The merge first named a copy of the second review, with a note, as the review of the older record line of `docs/contracts/tenancy.md`; that copy is deleted, and both lines name the independent review of this merge, autobuild/reports/TS7EmergeMain3.review.md. Skipped: none.

## After the merge (1 January 2027)
- Independent review (Fable, high): PASS, no MUST. Its SHOULD, an assertion missing in `region-databases.test.ts`, is in the brief of TS7ES02a.
- Full `pnpm verify` on a818202e40, 31 December 2026, 22:15 to 23:36 UTC: exit 1; 175,684 passed, 3 failed, 92 skipped; typecheck, lint and check ok. The three are the archive cases of packages/server-admin/test/lifecycle/archive.test.ts, a known fault of plain main between 22:00 and 24:00 UTC on the last day of a month (order 1297).
- The same file on the same commit, 1 January 2027, 00:01 UTC: exit 0, 18 passed.
