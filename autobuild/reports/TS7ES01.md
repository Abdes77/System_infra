STATUS: DONE

Everything this step builds is finished and every "Done when" item holds. Run 8, on a new machine with nothing beside it, is the first full `pnpm verify` that ended with exit 0. It was the eighth: four ran to their end, and runs 4, 5 and 6 were red. Run 4 failed on `packages/server/test/inbox/ai/kpi.test.ts` (KINB9), for which this branch holds the keeper's repair. Runs 5 and 6 failed only on time limits, on a machine about half as fast as the keeper's. All of those tests passed in run 8.

Verify: exit 0 (run 8, commit 782f41ec6: 3,582 s; typecheck 126.0 s, lint 26.8 s, check 120.1 s, tests 3,580.8 s; 2,652 test files passed, 0 failed, 34 skipped; 114,571 tests passed, 0 failed, 63 skipped)

The log of run 8 is `.tmp/ts7e-verify-s01-run8.log`, vitest's report `.tmp/ts7e-s01-vitest.json`; both were read again for this report and agree with these figures. Since 782f41ec6 only files under `autobuild/` were committed (`git diff --stat 782f41ec6 HEAD`), and no code, test, migration or other document was changed after the run.

## Every full verify that was run

| Run | Code | How it ended | Failed tests |
| --- | --- | --- | --- |
| 1 | first version of 3120 | no exit code of its own: the container restarted after 346 s | none up to then |
| 2 | first version of 3120 | exit 143: stopped by the builder with SIGTERM after about 28 minutes, because it was already red | 14 files of `packages/server/test/isolation`: schedule, jobs, inbox, platform-api, procedures-2, procedures, print, advertising-transport, part-03, procedures-valid, portal, experiments, cross-cutting, notifications |
| 3 | present code | no exit code: stopped at the builder's own limit of 60 minutes; more than 1,230 files had passed | `packages/server/test/inbox/ai/kpi.test.ts` (KINB9) |
| 4 | this step's code, before main was merged | exit 1, complete, 4,317 s; 97,374 passed, 1 failed | the same one test, KINB9 |
| 5 | df2c69e728: the same with the keeper's repair of KINB9 | exit 1, complete, 5,014 s; 97,372 passed, 3 failed | by time: `packages/intake/test/profile-edge.test.ts` (50 tables of 500 columns), `packages/workflow/test/schedule.test.ts` (Europe/Stockholm hour :30, 5,203 ms), `packages/server-admin/test/export-delete/export-delete.test.ts` (records_v2 for a split tenant, 5,012 ms) |
| 6 | 80e664de5e: main 8a8fd3a7b merged | exit 1, complete, 5,791 s; 114,563 passed, 6 failed | by time: `packages/ads-wire-microsoft/test/report-file.test.ts` (two: 5,861 and 6,386 ms), `packages/server/test/permissions/harden-t12d.test.ts` (5,203 ms), `packages/inbox-widget-client/test/attacks.test.ts` (5,003 ms), `packages/intake/test/profile-edge.test.ts` (10,392 ms of its 10 s), `packages/server-admin/test/export-delete/export-delete.test.ts` (another region's tenant, 5,006 ms) |
| 7 | fb1edec915 | no result: stopped by the coordinator after 494 s | none up to then |
| 8 | 782f41ec6, on a new machine | exit 0, complete, 3,582 s; 114,571 passed, 0 failed, 63 skipped | none |

"Present code" below means the code of run 4: migration 3120 and this step's tests are the same after the merge. The merge and its proof are in `TS7E-merge-main-1.md`. On the merged code `packages/db/test/regions` and `packages/server/test/regions` pass (in a run of 36 files, 505 tests, exit 0), all of `packages/server/test/isolation` (3,996 tests, exit 0) and all of `packages/db` with the contract tests (in a run of 458 files, 10,480 tests, exit 0).

The five files of run 6's six tests ran once by themselves, together in one run: exit 0, 191 tests. By then the slow case of `export-delete.test.ts`, a test of TS7B, was split into three with every assertion kept. The other four files are not touched by this track. No file was run three times alone.

In run 4 typecheck, lint and check were ok; the log is `.tmp/ts7e-verify.log`. In runs 2 and 3 the verify log says the same of the three phases.

Run 2 was a real fault of this step, now repaired. Three of the files, run alone (portal, part-03, print), said `fingerprint: compares nothing of platform.region_marks, ...`: the isolation suites want an entry for each new table that names a tenant. The entries were added. Then all of `packages/server/test/isolation` was run: exit 1, 3,873 of 3,874 passed. The one left was case CF-1 of `client-functions.test.ts` (no security definer function in schema `platform`); see Deviations. After the repair that file passed alone, and runs 3 and 4 showed no failure in the isolation folder.

Flaky: `packages/server/test/inbox/ai/kpi.test.ts`, KINB9.
- Run 3: failed; the log gives p95 8,120 ms, the target is 8,000. Run 4: failed with `expected [] to have a length of 10 but got +0`. Run 2: it passed (7,514 ms). Run 8, with the keeper's repair: it passed (p95 5,989 ms).
- Alone on the present code: exit 0, three times out of three.
- Alone with 6 and with 12 busy processes beside it: exit 1 both times, the message of run 4.
- The same with the marking triggers switched off in `erp_test` (27 of 28; the one on `auth."user"` stayed on by a quoting mistake): alone exit 0; with 6 busy processes exit 1 (p95 9,154 ms); with 12 exit 1 (the message of run 4). So load makes it fail with and without the triggers. They are all on again.
- Likely cause, not proven: the first reply run comes after the 5 seconds of the debounce are over. This machine was about half as fast after the restart (typecheck 131 s against 75 s).

## Done when

- `pnpm verify` exits 0: holds. Run 8 ended with `verify: ok in 3580.9 s` and `EXIT 0 after 3582 s`, one full run. The coordinator started it and states that nothing ran beside it; the log cannot show that. Its log is `.tmp/ts7e-verify-s01-run8.log`, not the `.tmp/ts7e-verify.log` the brief names: that was the log of run 4, on the earlier machine.
- `pnpm db:migrate` twice: exit 0, exit 0. `pnpm check:migrations`: exit 0, `migrations ok: 205 migration files` before main was merged. Run again after run 8: exit 0 twice (0 files applied) and exit 0, `migrations ok: 213 migration files`.
- `eu-statements.test.ts` passes. Its numbers were taken before 3120 existed: the test was written and passed while `ls packages/db/migrations/platform/3120*` found no file (`.tmp/ts7e-eu-before.log`, on the earlier machine; that log is not on this one, so the order was not checked a second time). They are unchanged with 3120. Statements on the platform pool / the tenant pool: list 10/13, get 10/13, create 10/21, update 10/22, `me.get` 10/8.
- `triggers.test.ts` passes (3 cases). It reads the four functions from the catalog, follows functions of `platform_api`, `platform` and `auth` they name, and checks tables for insert, update and delete. It also checks that each column they read through an alias is in a `when`. It is proven to fail for a dropped trigger, a disabled trigger, a new column and a new table read through another function. No table is exempt; three key columns are, with their reasons.
- `marks.test.ts` passes (24 cases), for `na` and `ca`: every row of the table; staff tables also as `erp_admin`; each column of each `when` changed alone, and the list of columns is compared with the catalog; rollback; opposite orders with `lock_timeout` 1 ms; sign-in at the platform address and of an EU tenant (through `auth_session_insert` as `erp_client`); a signup with an offer; a new picture; another active organization; `na` to `ca`; `deleteTenant` over two regions; `42501` for both roles on all six tables.
- No cost in the EU: the same changes for an EU tenant leave 0 rows. `explain` shows `Index Scan using tenants_pkey`. A whole call of `region_mark` for an EU tenant reads `tenants` once by index and no other table.
- `pnpm test packages/db/test/security packages/server-admin/test/restore/outside.test.ts tools/standby/test/tables.test.ts`, run together with the three test files of this step: exit 0, 11 files, 134 tests. `pnpm test:contract packages/db/test/contract`: exit 0, 7 files, 1,547 tests. Both on the present code, after run 4. Run again after run 8, on the merged code (the 11 files with `pnpm vitest run`, which `pnpm test` calls): exit 0, 11 files, 134 tests; and exit 0, 7 files, 1,547 tests.

## Deviations:

- The trigger functions lie in `platform_api`, not `platform`. The brief wants them security definer, and CF-1 allows none of those in `platform`. `erp_admin` loses its default right on them by name; no application role may execute any function of the marks (tested). `region_mark` is in `platform`, as the brief says.
- `region_mark` finds the region through a small helper, `platform.region_of_tenant`, which the trigger for ended sessions needs too.
- `tenant_overrides`: its `when` compares the row without `override_reason`, `override_by` and `override_at`, instead of naming columns. `setting_preset` comes with 3791, which a new database runs after 3120; naming it broke every new database.
- Tables with a `when` have two triggers, `region_mark_<table>` and `region_mark_<table>_update`; `auth."user"` has only one, for updates.
- `auth.session` also compares `host`, `token`, `user_id`, `support_staff_id` and `tenant_id`. Nothing changes them today.
- `erp_admin` may not insert or delete in `platform.databases` and holds nothing on the credentials, so those cases run as the migrator only.
- Files outside "Owns": `packages/db/test/regions/mark-triggers.ts` (new, shared by two tests); `packages/server/test/isolation/world.ts` (five fingerprint entries); `packages/server/test/isolation/client-functions.test.ts` (the eight new names in the exact list of functions the client may not run). Nothing was removed from either.
- The local databases `erp_dev`, `erp_test`, `erp_multi_platform` and `erp_moved_platform` were not rebuilt after edits of 3120: its objects and its ledger row were taken out by a script and the file was applied again. New databases (`regionScratch`, `twoRegions`) run the whole file.

Existing code (rule 14): not searched; this is platform-specific code. Existing test helpers were used.

For the reviewer, known limits:
- `marks.test.ts` has no case for the insert or the delete of a plan or of a trial offer. No tenant can be concerned: the foreign keys of `tenants` and `tenant_billing` want the plan or offer first and refuse its delete while it is in use. `triggers.test.ts` checks that the triggers for both are there.
- A session begun in a transaction that is still open while its tenant moves to another region is marked for the old region; the hourly round repairs it.
- `truncate` and `session_replication_role = replica` leave no mark; the head of the migration says so for `truncate` and the standby.

Skipped: none.

For docs: `docs/HOWTO.md`: who makes `tenant_runtime`, `resolve_host`, `billing_state` or `auth_subscription_seats` read a new table or column adds its trigger or its column to a `when`; `triggers.test.ts` names what is missing. `docs/ARCHITECTURE.md`: the six tables and the triggers of 3120.

For HUMAN_TODO: none

For THREAT_MODEL: `erp.region_quiet` is a plain setting, so SQL run as `erp_client` or `erp_admin` can set it and make a change without a mark, including the end of a session (no revocation is noted). The hourly round of a later step is the repair; TS7ES11 should judge whether that is enough for ended sessions.
