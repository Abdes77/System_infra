# TS6BS14 · Review

Four problems found, all repaired: one medium, three low. One claim corrected. No critical or high finding is open in this step's column. No frozen contract file and no protected path was changed, by the step or by me.

Verify: exit 0 in 2632 s

That is the third full run, on the final code (2408 files and 97533 tests passed, 35 files and 64 tests skipped by the suite; `NEON_API_KEY` unset). The two runs before it were red:

- Run 1: `packages/server/test/isolation/client-functions.test.ts`, CF-1, refused my first form of migration 3014, a definer function in schema `platform`. The test is right, so 3014 was written anew without one.
- Run 2: `packages/records/test/rollup/store-answer.test.ts`, `fresh-pending-live:`, timed out at 5 s. It is the known unstable case of autobuild/FINDINGS.md, TS9B-16-1; the file passed three times out of three alone. Nothing was changed between runs 2 and 3.

## Found and repaired

1. **Medium, F5 and condition 3: SQL run as `erp_admin` could open a database past the gate.** `platform.databases_state_guard` (3012) deletes the row of `platform.database_checks` only for a role that may delete there. As `erp_admin`, `retired`, then `disabled`, then `active` was accepted, because the row was still there; also when the operator had removed the database at its host in between. The comment in 3012 said this could not happen.
   Repair: migration `packages/db/migrations/platform/3014_database_checks_end.sql` (additive, in this step's block) replaces `databases_service_guard`: a role that does not own the table takes a database out of `preparing` or `retired` only when no such row is left. The staff procedure never sets those two states, and giving a creation up works as before.
   Test: `packages/db/test/registry/placement.test.ts`, "DATABASE_NOT_CHECKED also after erp_admin itself set the database to preparing or retired and to disabled". Its first form, which asked that the row be gone, failed on the step's code; its final form was not run without 3014.
2. **Low, conditions 4 and 5: a passed gate was remembered for credentials nobody looked at.** With `set --state draining` on a `disabled` database, which another session opened and gave another credential during the look, the change only closes by then and goes through, rightly; but it also wrote the row that lets staff open the database.
   Repair: `setDatabase` in `packages/db/src/registry-write.ts` writes the row only when the credentials are the ones it looked at.
   Test: `packages/db/test/hosts/registry-write.slow.test.ts`, "remembers no passed gate for credentials it did not look at, when the change only closes by then"; it failed before.
3. **Low, F24: a stored credential that is no URL for the check passed it.** The driver takes `host:port,host:port`, which `new URL` does not, and then neither the parameters nor `verify-full` were asked. `set-credential` refuses such a text, so only code that stores one directly reaches this.
   Repair: `checkLogin` refuses it before it connects. Test: same file, "refuses a stored credential that is no URL for the check but one of two servers for the driver"; it failed before.
4. **Low, F17: half of the repair had no test.** Without the argument `'preparing'` that `createDatabase` gives `setDatabase`, the case the step names stayed green, because it changes the state only after `setDatabase` has read it. A creation given up just before that would be opened. The code was right.
   Test added: `packages/db/test/hosts/create.slow.test.ts`, "ends without opening a database that was given up just before it is opened"; it fails when the argument is taken out.

**Corrected claim, F8.** The step says `isolation_defect` covers every database that could not be asked. It covers one that does not answer `erp_admin`. One whose dispatch URL alone fails has the log line only, as before this step. The harm of the finding, `main` silenced by another database, is repaired. The comment in `packages/server-admin/src/fleet/databases.ts` says it now, with a line in docs/DECISIONS.md.

## Checked

- **Repairs taken out one at a time**, each with the case that should see it: F2, F3, F4, F8, F16, F18, F24 (the login and the parameters), F25, F26, F27 (the row that stays in the list of a release) and C4 in `setDatabase` (state, credentials). Each case went red. F17 did not: problem 4. The SQL halves (F5, A3 and the guard of F27) were not taken out; I read them, and their failing lines before the repair are in the step's report.
- **The seven conditions.** 1: every step out of service reads the registry only. 2: the logins run before the short transaction, and the update holds for the same state and credentials. 3: the commands, staff, an insert and SQL as `erp_admin` are closed, the last one since problem 1; SQL as the migrator is stopped by nothing, as the step's report says. 4 and 5: problems 1 and 2. 6 and 7: as asked.
- **Answers.** No finding is called wrong, not reproduced or left. The seventeen handed on are of the column of the step they went to; F1, the high one, is TS6BS14b's.
- **Existing tests the step changed:** none loosened. The case that accepted `preparing` for a database with a tenant was F27 itself.
- **Staff side:** no answer carries a credential or `provider_ref`, the audit row stays in the transaction, and the role map is unchanged.
- **Rules 14 and 15:** nothing was copied, so no row in `THIRD_PARTY.md` is due.

## Commands

- `node autobuild/steps/ts6b-checks.mjs findings TS6BS14`: ok, 29 findings, each answered.
- The gate command of autobuild/plan.json: ok, 561 tests of 28 files. This ran before 3014 got its final form. After it, on the final code: 35 files with the slow tests on (packages/db/test/hosts, versions, owner-lists, generated/registry, no-leak-commands, the fleet's registry-rows, tools/db), 539 tests passed; and 112 files around the registry, the regions, the isolation, the staff procedures and the contracts, 5885 passed.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 3874 cases.
- `node autobuild/steps/ts6b-checks.mjs frozen`: ok.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: ok.

My first form of 3014 was taken out of four local databases by hand (erp_test, erp_multi_platform, erp_moved_platform, erp_reg_platform: its function, its trigger and its row in `meta.schema_migrations`), so that the final file could be applied.

## To know

For FINDINGS:
- A database whose dispatch URL alone fails raises no alert, only `worker_down.database_not_reached` and `jobs_failing.database_not_reached` in the log (F8). It goes with the jobs of registry databases (TS6C).
- `set-credential` for the migrator's credential of a database in use tells the database by its own id only. The database of the same id of another platform (staging beside production) would pass, and the difference shows at the next gate. TS6BS14a should know it for F15.
