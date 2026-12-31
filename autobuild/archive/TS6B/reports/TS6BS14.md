STATUS: DONE

# TS6BS14 · A database comes into service only through the gate, and stays where it is seen

My findings are F2, F3, F4, F5, F8, F16, F17, F18, F24, F25, F26 and F27; all twelve are repaired. Nothing was committed.

## Findings of the review

F1: TS6BS14b | packages/db/src/create.ts
F2: repaired | packages/db/src/registry-write.ts | packages/db/test/hosts/registry-write.slow.test.ts | asks the gate for draining too, from preparing, disabled and retired
F3: repaired | packages/server-admin/src/procedures/databases.ts | packages/server-admin/test/databases.test.ts | a creation the operator gave up is not opened by staff, although its schema is ok
F4: repaired | packages/db/src/registry-write.ts | packages/db/test/hosts/registry-write.slow.test.ts | refuses to open with a client credential that reaches it
F5: repaired | packages/db/migrations/platform/3013_database_admin_columns.sql | packages/db/test/registry/placement.test.ts | gets 42501 on the reference, the host and the kind, and opens no database with an insert
F6: TS6BS14b | packages/db/src/create.ts
F7: TS6BS14a | packages/db/src/env.ts
F8: repaired | packages/server-admin/src/fleet/databases.ts | packages/server-admin/test/fleet/registry-rows.slow.test.ts | worker_down and jobs_failing still open for main, and what is open for the other one stays open
F9: TS6BS14b | packages/db/src/create.ts
F10: TS6BS14a | packages/db/src/generated/apply.ts
F11: TS6BS14a | .github/workflows/ci.yml
F12: TS6BS14b | tools/db/create.mjs
F13: TS6BS14a | packages/db/src/archive-drop.ts
F14: TS6BS14b | packages/db/src/hosts/postgres.ts
F15: TS6BS14a | packages/db/src/migrate.ts
F16: repaired | packages/db/src/registry-write.ts | packages/db/test/hosts/registry-write.slow.test.ts | refuses to open from a checkout that is not the one of the running release
F17: repaired | packages/db/src/create.ts | packages/db/test/hosts/create.slow.test.ts | ends without opening a database whose state another session changes during its last look
F18: repaired | packages/server-admin/src/procedures/databases.ts | packages/server-admin/test/databases.test.ts | refuses new tenants for an active database whose schema is not ok (DATABASE_BEHIND)
F19: TS6BS14b | packages/db/src/create.ts
F20: TS6BS14b | packages/db/src/create.ts
F21: TS6BS14b | packages/db/src/create.ts
F22: TS6BS14b | packages/db/src/create.ts
F23: TS6BS14b | packages/db/src/hosts/neon.ts
F24: repaired | packages/db/src/registry-write.ts | packages/db/test/hosts/registry-write.slow.test.ts | refuses a client credential whose query makes the driver log in as another role
F25: repaired | packages/db/src/hosts/roles.ts | packages/db/test/hosts/registry-write.slow.test.ts | is asked for both app roles before a database is opened
F26: repaired | packages/db/src/isolation-probe.ts | packages/db/test/isolation-probe.test.ts | compares a role that has a line of its own, as the backup role has, with exactly that line
F27: repaired | packages/db/migrations/platform/3012_database_service_guards.sql | packages/db/test/migrate/versions.slow.test.ts | a database that serves tenants is not set to preparing, and one that is there all the same holds the gate
F28: TS6BS14a | packages/db/src/migrate.ts
F29: TS6BS14b | packages/db/src/create.ts

## Points of this step's row

A3: repaired | packages/db/migrations/platform/3012_database_service_guards.sql | packages/db/test/registry/placement.test.ts | DATABASE_REMOVING for every state but retired once the removal of the database has begun, typed by hand
A5: repaired | packages/db/src/registry-write.ts | packages/db/test/hosts/registry-write.slow.test.ts | refuses to open with a client credential that reaches it
A9: repaired | packages/db/src/registry-write.ts | packages/db/test/hosts/registry-write.slow.test.ts | asks the gate for draining too, from preparing, disabled and retired
C2: repaired | packages/server-admin/src/procedures/databases.ts | packages/server-admin/test/databases.test.ts | a creation the operator gave up is not opened by staff, although its schema is ok
C3: repaired | packages/db/src/registry-write.ts | packages/db/test/hosts/registry-write.slow.test.ts | refuses to open from a checkout that is not the one of the running release
C4: repaired | packages/db/src/create.ts | packages/db/test/hosts/create.slow.test.ts | ends without opening a database whose state another session changes during its last look
C5: repaired | packages/server-admin/src/procedures/databases.ts | packages/server-admin/test/databases.test.ts | refuses new tenants for an active database whose schema is not ok (DATABASE_BEHIND)
C13: repaired | packages/db/src/registry-write.ts | packages/db/test/hosts/registry-write.slow.test.ts | refuses a client credential whose query makes the driver log in as another role
C14: repaired | packages/db/src/hosts/roles.ts | packages/db/test/hosts/registry-write.slow.test.ts | is asked for both app roles before a database is opened
C15: repaired | packages/db/src/isolation-probe.ts | packages/db/test/isolation-probe.test.ts | compares a role that has a line of its own, as the backup role has, with exactly that line
C16: repaired | packages/db/src/migrate-targets.ts | packages/db/test/migrate/versions.slow.test.ts | a database that serves tenants is not set to preparing, and one that is there all the same holds the gate

## The failing lines on the unrepaired code

Logs: `.tmp/before/regwrite.log` (16 failed, 12 passed) and `.tmp/before/others.log` (18 failed, 114 passed).

- F2, A9: `preparing: expected { code: +0, …(2) } to deeply equal { code: 1, out: [], …(1) }`; staff half ("a database in draining that never passed the gate …"): `promise resolved "undefined" instead of rejecting`
- F3, C2: `cli {"state":"active"}: {"ok":true}: expected 200 to be 409`
- F4, A5: client credential of the other database `expected { code: +0, …(2) } to deeply equal { code: 1, out: [], …(1) }`; the same line for `set-credential looks at one that replaces a credential of a database in use`. The gate without `sslmode=verify-full` answered with a failed connection in place of the refusal.
- F5: `provider_ref = '{"removing": "true", "projectId": "other"}': expected 'accepted' to be '42501'`; `preparing: state = 'active': expected 'accepted' to be 'DATABASE_NOT_CHECKED'`. The rows about an insert were added after the repair; before it erp_admin held INSERT on every column (default privileges of 0001).
- A3: `active: expected 'accepted' to be 'DATABASE_REMOVING'`
- F8: three cases, each `expected [ … ] to deeply equal []` on the list of `rule_failed` lines: the whole rule ended. The case "has no admin connection" of the same list was added after the repair and was not run on the old code, where such a database was left out without a line; so was "the hourly isolation check raises an alert of its own …", which shows existing behaviour.
- F16, C3: `active 116 9999_newer.sql: expected { code: +0, …(2) } to deeply equal { code: 1, out: [], …(1) }`; the checksum case: `expected [] to deeply equal [ Array(1) ]`
- F17, C4: `not refused with a fixed sentence: undefined` (the creation ended without an error)
- F18, C5: in the first run this case failed only because the table was missing, so the repair was taken out again by itself: `open {"acceptsNew":true}: {"ok":true}: expected 200 to be 409`
- F24, C13: `expected { code: +0, …(2) } to deeply equal { code: 1, out: [], …(1) }`
- F25, C14: `not refused with a DatabasesError`
- F26, C15: `expected [ [ 'role_attribute', …(2) ], …(1) ] to deeply equal []`
- F27, C16: `expected +0 to be 1`; the guard: `preparing: expected 'accepted' to be 'DATABASE_IN_USE'`

## Design

The gate is `requireMigrated` and `requireSafeRoles` in packages/db/src/registry-write.ts. A passed gate leaves a row in the new table `platform.database_checks` (migration 3011). Files: rws = packages/db/test/hosts/registry-write.slow.test.ts, sdb = packages/server-admin/test/databases.test.ts, pl = packages/db/test/registry/placement.test.ts.

1. Closing is always possible. rws "takes every step out of service without a look: missing, unopened and unreachable credentials, behind, unchecked"; sdb "staff close a database whatever is known of it: no version, no passed gate, a credential that does not open".
2. No login while the row is locked. rws "holds no lock on the row while it logs in, so no sign-up waits for it"; "refuses a state that was changed between the look and the update"; "refuses a credential that was changed between the look and the update". The first of these three passed before the repair too: it guards the new design.
3. No path passes it by. `createDatabase`: create.slow.test.ts "ends without opening a database whose state another session changes during its last look" and `ends before "safe" in a checkout older than the databases of the platform`. `setDatabase`: rws "asks the gate for draining too, …". Staff: sdb "a creation the operator gave up …", "a database in draining that never passed the gate …". An insert and plain SQL as `erp_admin`: pl "gets 42501 on the reference, the host and the kind, and opens no database with an insert" and "DATABASE_NOT_CHECKED: opens no database without a passed gate by SQL of its own, and closes any". **Nothing stops plain SQL as the migrator**, an insert included: that role owns the table and its triggers. Only `DATABASE_IN_USE` and `DATABASE_REMOVING` hold for it.
4. Staff cannot run the gate. erp_admin reads `platform.database_checks` and gets 42501 on each write (pl "gets 42501 …"). `wasGivenUp` is replaced by `passedTheGate`; its cases are green.
5. It ends. rws "ends when another client, admin or migrator credential is stored; the gate brings it back" (reseal leaves it) and "stays while the database is closed, and ends when it is set to preparing or retired".
6. The rows of today. pl "the migration takes the databases in use as checked, and no other".
7. Setups. `addCheck` in sdb writes the row for `all`, `twice` and `bfewer`.

F4 reaches every stored credential but the migrator's, so `dispatch` and `backup` too; the dispatch one is in the case, `backup` runs the same code and has no case of its own. `set-credential` runs the same look on a database in use and asks `sslmode=verify-full` off this machine (tools/db/databases.test.ts "refuses a URL whose user is not erp_<role>, …").

F8: each database is asked on its own; one that does not answer is named in the log and keeps its open alerts. Its own alert is `isolation_defect`, raised by the hourly check ("the hourly isolation check raises an alert of its own for the one that cannot be asked"), so no new rule was made.

## Done when

1. `node autobuild/steps/ts6b-checks.mjs findings TS6BS14`
   -> `ts6b findings: ok, 29 finding(s), each answered, 17 answer(s) handed on; 32 open points judged, 24 to repair`
2. `pnpm verify`, one full run to its end in the background, `NEON_API_KEY` unset, output in `.tmp/ts6bs14-verify.log`
   -> 2408 files and 97532 tests passed, 35 files and 64 tests skipped by the suite. No code, test or document changed after it, except this report and `autobuild/kpi.json`.

Verify: exit 0 in 2816 s

3. The slow and ordinary tests: the gate command of autobuild/plan.json (`ts6b-checks.mjs gate TS6BS14 <28 files>`)
   -> `ts6b gate: ok, TS6BS14 has its full verify; 557 test(s) of 28 file(s) passed, none skipped; typecheck, lint and check passed`
   Beside it, with the slow tests on, packages/db, packages/server-admin, tools/db, tools/regions, packages/server/test/isolation and packages/server/test/regions: 11082 passed, 2 failed, 9 skipped. The two are one case of `stack.slow.test.ts` in two settings ("drops the old month with finishArchiveRuns once C is gone"), red in the last week of each month: FINDINGS TS6B-F9, order 542. I did not run it on the untouched code.
4. `pnpm kpi:k1 --gate`
   -> exit 0, `K1: 0 leaks (3874 cases, 0 failed; tenant tables covered 130 of 130; tenant procedures covered 307 of 307; tenant jobs covered 69 of 69)`
5. `node autobuild/steps/ts6b-checks.mjs frozen`
   -> `ts6b frozen: ok, every frozen contract file is reviewed`

Deviations:
- A `disabled` database that staff closed before this migration is opened again by the operator (`pnpm db:databases set --state active`), as condition 6 asks.
- erp_admin keeps INSERT on (id, region, state, accepts_new) and UPDATE on id and region, although F5 asks for less. The cases of packages/db/test/regions/placement.test.ts (3111 to 3115) need these verbs, and an assertion is never loosened. Triggers hold the id and the region for every role, and an insert that is in service is refused.
- A credential URL may also carry `connect_timeout`, once. F24 names only `sslmode` and `channel_binding`. The cases of no-leak.test.ts store such URLs, and the driver keeps that option for itself.
- `DATABASE_ROLES` moved to packages/db/src/hosts/database-roles.ts, a file without imports, because isolation-probe.ts reads it and is part of the staff bundle; hosts/roles.ts exports it as before.
- Existing tests that were changed, none loosened:
  - pl "hosting: 9. …": it accepted `preparing` for a database with a tenant, which is F27 itself; it now expects the refusal.
  - create.slow.test.ts (loop over later states), tools/db/databases.test.ts "changes limits, host and provider reference …" and generated/registry.slow.test.ts "leaves a preparing one out; …": their setup went a way that is refused now and is written by SQL; the assertions are the same.
  - tools/db/databases.test.ts "refuses a URL whose user …": the URL of the unknown database got `?sslmode=verify-full`, and three refusals were added.
  - packages/server-admin/test/databases.test.ts: only setups changed (`addCheck`, and `park` for a state the operator's command sets).
- The local test databases erp_test, erp_multi_* and erp_moved_* were dropped and made again on this machine, because they held an earlier draft of migration 3012.

To know:
- C3, sequence B (a database opened between the gate and the deploy) stays open: it is P2 and needs a second gate in main's workflow.
- A `main` that was only ever migrated with plain `pnpm db:migrate` has no row in `platform.database_versions`, so staff get `DATABASE_BEHIND` for it. `pnpm db:migrate --all` once writes the row.
- For the runbook (TS6BS16): a refusal to set a serving database to `preparing` names `set-credential` as the way; of a database that moved to another server the migrator's credential is replaced first.
- docs/contracts/tenancy.md 1.7 does not name the narrower rights of erp_admin on `platform.databases`; contracts are not changed in this step.
- When TS6C gives the queue a key ring of its own, the gate must be able to open the dispatch credential.

Skipped: nothing. No live check belongs to this step.

For HUMAN_TODO:
- Before the first hosted `pnpm db:create`: read the attributes and memberships of `erp_owner` on a trial Neon project. If one of them is refused by the strict rule of the isolation check, the first Neon database would carry a standing critical alert that hides its real defects. No exception was built.

For THREAT_MODEL:
- SQL run as `erp_admin` can no longer open a database that never passed the gate, nor write `provider_ref`, `host` or `kind` (3012, 3013). It can still close any database without tenants, and reopen one whose gate has passed.
- SQL run as `erp_migrator` can open any database; nothing stops it.
- A stored credential is used only for the database its migrator credential reaches, proved by an advisory lock when a database is opened or a credential of one in use is replaced; the regional start-up check still reads no stored credential.

For FINDINGS:
- C3 sequence B, as above (main's workflow, with C17).

Rule 14: no search; the step is platform-specific (registry, permissions, alerts).
