# TS6B: candidates from four independent readings

One list for all of them. First reading: 484b13803 (C1 to C8). Three second readings at 3c9b4882b, with TS7B and main merged: deletion, roles, migrations (C9 to C22, and what is marked "second reading" in C1 to C6).
Nothing was run: no test, server or database. These are **candidates**, traced through the code only; each point of the second readings was compared with the code of 3c9b4882b once more before it was written here.
Severity as the readers gave it: C3, C9 and C16 high (C9 with a narrow way in), the rest medium or low. C9 can destroy another platform's live data; no point is a path by which one tenant reads another's rows today, and none leaks a credential.
Line numbers of C1 to C8 are of 484b13803 where nothing else is said, those of C9 to C23 and of a "second reading" of 3c9b4882b. Paths are relative to the repository.
**Cause** says whose code it is, by `git diff b069e2035` (main before this track): the track's own, or another track's or main's. The points of the hardening list (A1 to A9) keep their ids there.

| Second reading | Here | | Second reading | Here |
| --- | --- | --- | --- | --- |
| deletion 1 | C9 | | migrations 1 | C3 (double, sharper) |
| deletion 2 | C10 (same family as C6) | | migrations 2 | C16 |
| deletion 3 | C11 | | migrations 3 | C17 |
| deletion 4 | A4 (double; its sharper sequence is below, "A4") | | migrations 4 | C1, the gate's half (double); its related limit is A5 |
| deletion 5 | C12 | | migrations 5 | C18 |
| roles F1 | C2 (double, sharper; its `draining` variant is the staff half of A9) | | migrations 6 | C19 |
| roles F2 | C4 (double) | | migrations 7 | C20 |
| roles F3 | C13 | | migrations 8 | C21 |
| roles F4 | C14 | | migrations 9 | C22 (its HOWTO half is TS6BS16's already) |
| roles F5 | C15 | | | |

C23 comes from orders 606 and 615 (track TS6C, pull request 220), compared with this branch.

Dropped after the comparison: none; every new point stands in the code as described. Two hold with a reservation, said there: C11 (what Neon answers a foreign key is not known) and C22 (true only when `main` gets a database of its own).

**One cause, several points.** C2, C3 and C16, and beside them A9, C4, C5 and C14, are ways in which a row becomes or stays in service without the full gate (`requireMigrated` and `requireSafeRoles`). The gate stands in `setDatabase` and only for two of its changes; the staff procedure has another, smaller one; the trigger in the database knows neither.

## C1 (medium, first to look at): a wrong, empty database is stamped with a served database's id, and the release gate goes green

- **Where:** `packages/db/src/migrate.ts:531-548` (`writeDatabaseIdentity`: insert if absent), `:640-671` (all files first, the id afterwards), `:827-843`; `packages/db/src/versions.ts:44-72, 117-123` (the gate reads `meta.schema_migrations` only, never the own id).
- **Sequence:**
  1. `x` is `active` with tenants on database A, served through its `client` and `admin` credentials.
  2. The operator replaces the `migrator` credential by one that names an empty database B on which `erp_migrator` may create schemas. `set-credential` checks the URL's user, not the database.
  3. The next release runs `--all`: B has no own id, which is not refused. B gets every tenant file, then `database_id = x`, and `platform.database_versions` of `x` is recorded from B.
  4. `pnpm db:versions --gate` reads B through the same credential: `ok`. `deploy` runs. A never got the new files, and new code serves it.
  5. Two databases now say they are `x`, so `hosting.enter` cannot tell them apart if a `client` credential is later pointed at B too.
- **Why it matters:** docs/DECISIONS.md TS6BS08 says new code is "never served to a database without its migrations". The TS6BS09b review repaired this same case for generated tables only (`generated/apply.ts:1300-1305` refuses a null id); the main run and the gate were left.
- **Severity:** needs an operator mistake, hence medium; the result is a green release over an unmigrated database with customers.
- **Test:** `packages/db/test/migrate/all.slow.test.ts`. Setup: `register` `x` active with database A, `run({ all: true })`; add one more tenant file (`extraFiles`); `setCredential` of `x`/`migrator` to a `createEmpty()` B; `run({ all: true, extraFiles })`. Expected: `failed` names `x`, B has no schema `hosting`. Actual by reading: `failed` is `[]`, B holds `database_id = x`, A lacks the file. For the gate, put the extra file in a `migrationsDir` copy and call `databaseVersions(env, { migrationsDir })`: actual `x` is `ok`.
- **Repair idea:** for a registry row in `active`/`draining`, refuse a database without an own id before the first file, and let the gate compare the own id. A copy of A that already holds the id `x` (a Neon branch) would still pass; only a comparison with what the `client` credential reaches shows that.
- **Second reading (migrations 4), the gate alone:** a migrator credential of `x` that names another registered database is `ok` too, since the answer is given under the registry's id. By hand there is no later run that notices: docs/RUNBOOK.md tells the operator to use `pnpm db:versions --gate` alone as the check of a new database. Test: `versions.slow.test.ts`, `right` migrated under its own id, `wrong` registered `active` with the sealed migrator URL of `right`'s database; `command(['--gate'])`. Expected: exit 1, `wrong` not `ok`. Actual by reading: `wrong … status=ok`, exit 0.
- **Cause:** this track's (`--all`, the gate).

## C2 (medium): staff can open a database that never passed the gate, when the operator's command parked it

- **Where (3c9b4882b):** `packages/server-admin/src/procedures/databases.ts:153-161` (`wasGivenUp` reads only `platform.staff_audit`), `:187-205`; `packages/db/src/registry-write.ts:249-252, 276-279` (`setDatabase` runs the gate only for `active` and `accepts_new`, and writes no staff row).
- **Sequence:**
  1. `pnpm db:create` stops at its look at the login roles (`create.ts:539-540`), for example because `client` is not a safe role; or the row was registered by hand and never opened. The versions row is written already, so the schema is `ok`.
  2. The operator runs `pnpm db:databases set --id x --state disabled`, which is allowed from `preparing` without a check.
  3. Staff call `databases.update { id: x, state: 'active' }`. `schemaIsOk` is true, and `wasGivenUp` finds no staff row. The database is `active` without `requireSafeRoles`; `acceptsNew: true` then passes too, and `tenants_place` asks for `active` only.
- **Variant without any check (second reading, roles F1; the staff half of A9):** step 2 with `--state draining`. Then neither look of step 3 applies, because both ask for a `disabled` row: the database opens even without a versions row.
- **Why it matters:** the gate is the only check of superuser, BYPASSRLS, table ownership and schema before a database serves, and a role that fails it reads every tenant's rows of that database. The TS6BS13 review closed this hole only for the case where staff themselves gave the creation up. It takes two ordinary acts of two trusted people, no attacker.
- **Test:** `packages/server-admin/test/databases.test.ts`, beside "a creation given up is not opened in two steps". (a) `addDatabase('cli', { state: 'preparing' })`, `addVersion('cli', MOST, …)`, as the migrator `update platform.databases set state = 'disabled'`; `update('cli', { state: 'active' })`. (b) the same with `state = 'draining'` and no versions row. Expected: 409 `DATABASE_NOT_READY`, row unchanged. Actual by reading: 200 `{ ok: true }` in both.
- **Repair ideas:** remember in the row that the gate passed, written only where the gate ran, and let staff open only such a row; or let `setDatabase` take a `preparing` row nowhere but to `active`, unless the caller gives the creation up, and record that.
- **Cause:** this track's.

## C3 (high in the second reading, medium in the first): a checkout older than the running release opens a database that is behind it, and says ok

- **Where (3c9b4882b):** `packages/db/src/registry-write.ts:146-180` and `packages/db/src/migrate.ts:562-583` ("pending" means the files of the local checkout, by name); `packages/db/src/create.ts:526-548`; `tools/db/databases.mjs:321`.
- **Sequence A, no race needed:**
  1. Release N+1 is live: `main` has its files.
  2. The operator runs `pnpm db:create --id d1` from a checkout of N, or `pnpm db:databases set --state active` on a `disabled` database, which `--all` leaves out by design.
  3. The database has the files of N, `requireMigrated` finds nothing pending, and it becomes `active`. Exit 0.
  4. The release gate for N+1 has already run. A dedicated database takes the tenant whose row names it as soon as it is active, and code N+1 serves it on schema N until the next release.
- **Sequence B, across a release that waits:** `d1` is `preparing` without a credential while N+1's job runs, so `--all` and the gate leave it out. The creation from checkout N goes on and opens it. `deploy` starts later (it waits for `e2e` too, or is run again days later) and nothing in it looks at the databases again.
- **The smaller part:** the gate compares names, not checksums, so a database whose file has another checksum (`changed` for `pnpm db:versions`) can be opened.
- **What has the right idea already:** the staff page compares with the versions row that has the most files (`packages/server-admin/src/procedures/databases.ts:22-29, 138-145`).
- **Tests:** `packages/db/test/hosts/registry-write.slow.test.ts`: the file's database with safe credentials; a second registered database with a row in `platform.database_versions` of one file more than this checkout has (`latest = '9999_newer.sql'`, another digest); `set('--state', 'active')`. Expected: code 1, a sentence that this checkout is older than the platform's databases, row unchanged. Actual by reading: code 0, `active`. `packages/db/test/hosts/create.slow.test.ts`: the same with `s.create({ id, host: 'local' })`. Expected: refused before `active`. Actual by reading: `{ already: false }`, `active`.
- **Repair ideas:** `requireMigrated` refuses when a registered database has tenant files this checkout does not know; a second look right before the deploy commands closes sequence B from the other side.
- **Cause:** this track's (`requireMigrated`, `createDatabase`).

## C4 (low): the end of a creation overwrites a state set meanwhile

- **Where:** `packages/db/src/create.ts:545-548`; `packages/db/src/registry-write.ts:249-279` (the update has no condition on the state it was judged on).
- **Sequence:**
  1. `db:create` is at its last stage and reads `preparing`.
  2. `setDatabase` then runs the whole gate again (logins and reads on the new database), which takes seconds on a remote host.
  3. In that time staff give the creation up (`preparing` to `disabled`, allowed and audited), or the operator sets `retired`.
  4. The update `where id = $1` sets `active`. The staff log says `disabled`; the row is `active`.
- **Limit:** `accepts_new` is false, so only a dedicated database could get a tenant.
- **Test:** `packages/db/test/hosts/create.slow.test.ts`. Setup: in `onStage('safe')` open a second connection, `begin`, `update platform.databases set state = 'disabled' where id = ...`, and return without a commit; poll `pg_blocking_pids` until the creation's update waits (as in `remove.slow.test.ts:402`), then commit. Expected: refused with "the state of database … was changed during the run", state `disabled`. Actual by reading: the run succeeds, state `active`.
- **Repair idea:** pass the expected state into the update.
- **Second reading (roles F2), the same point:** the staff audit then says `preparing` to `disabled` for a database that serves, and `wasGivenUp` is true for it from then on. Beside it: the gate and the update of `setDatabase` are not one transaction, so a credential replaced between the two is not looked at.
- **Cause:** this track's.

## C5 (low): `acceptsNew: true` by staff is not checked against the schema of an active database

- **Where:** `packages/server-admin/src/procedures/databases.ts:190-192` (`schemaIsOk` is asked only for `disabled` with a new state), against `registry-write.ts:249-252`, where the command demands `requireMigrated` and `requireSafeRoles` for `--accepts-new true`.
- **Sequence:** an `active` row with `accepts_new` false (what `db:create` leaves) shows `behind` or `changed` in `databases.list`, for example after C3. Staff send `{ acceptsNew: true }`; it is stored, and new tenants can be placed there.
- **Note:** brief TS6BS13 asks for `DATABASE_BEHIND` only when leaving `disabled`, so this is a gap of the rule, not a departure from it.
- **Test:** `packages/server-admin/test/databases.test.ts`. Setup: `addDatabase('open', { state: 'active', accepts_new: false })`, `addVersion('open', MOST - 1, ...)`; `update('open', { acceptsNew: true })`. Expected: 409 `DATABASE_BEHIND`. Actual by reading: 200.
- **Cause:** this track's.

## C6 (low): the id of a removed database can be used again

- **Where:** `packages/db/src/create.ts:910-917` (empties `provider_ref`, and with it the mark `removing`), `registry-write.ts:268-273` (only the mark blocks a change), `create.ts:410-413` (refuses every state but `preparing`).
- **Sequence:** `db:create --remove` of `x` finishes, so the row is `retired` without a mark. `pnpm db:databases set --id x --state preparing` passes. `pnpm db:create --id x` with the same kind, region and host then makes a second database under `x`.
- **Why it matters:** docs/DECISIONS.md TS6BS10a says an id is never used for a second database. `platform.archive_runs` rows of the old `x` are not deleted, so a `copied` one is judged against the new database (`archive-drop.ts:203-221`).
- **Test:** `packages/db/test/hosts/remove.slow.test.ts`. Setup: create, retire and remove `id`; `setDatabase(s.sql, { id, state: 'preparing' })`. Expected: `DatabasesError`. Actual by reading: stored, and `s.create({ id })` ends `active`.
- **Same family:** C10. A finished removal is remembered nowhere; one lasting mark can close both.
- **Cause:** this track's.

## C7 (low): a key rotation beside a running creation leaves credentials under the old key

- **Where:** `packages/db/src/registry-write.ts:361-368` (`for update` locks only rows that exist), `:300-319`; `packages/db/src/create.ts:459` (keys read once at the start), `:513-521`.
- **Sequence:** `db:create` starts with the ring `k1`. The operator sets `k2,k1` and runs `reseal`, which reports success. The creation then stores four credentials under `k1`. When `k1` is dropped from the ring, that database opens for no role and the next release fails on it (`credential_not_opened`).
- **Test:** `packages/db/test/hosts/create.slow.test.ts`. Setup: in `onStage('roles')` call `resealCredentials(s.sql, [k2, k1])`; let the run end; `openCredential(s.sql, { id, role: 'client' }, [k2])`. Expected: the creation refuses or the reseal says a creation is under way. Actual by reading: "the client credential of … does not open with the keys".
- **Repair idea:** `reseal` run a second time repairs it, so a line in the runbook ("run it again before dropping the old key, until 0 changed") may be enough.
- **Cause:** this track's (`createDatabase` beside `reseal`).

## C8 (low): two creations with different ids on one hand-made server, at the same moment

- **Where:** `packages/db/src/create.ts:206-234` (looks only at stored credentials of other rows), `:449` (the lock is per id), `:506-521`.
- **Sequence:** two `db:create --host postgres` runs with ids `a` and `b` and the same owner URL. Both pass `refuseUsedServer` before either has stored a credential. `a` sets passwords; `b` sets new ones on the same roles; `a` stores passwords that no longer work and stops at its migration. `a` stays `preparing` with a credential that fails, and turns releases red until it is disabled or removed.
- **Limit:** one after the other is refused correctly; only the time between the look and the stored credentials is open.
- **Test:** `packages/db/test/hosts/create.slow.test.ts`, with the scratch roles and `isLoopback` of the case "sets new passwords until they are stored". Setup: in `onStage('roles')` of run `a`, start and await run `b` with the same owner URL, stopped after `credentials`. Expected: `b` is refused before a password changed. Actual by reading: `b` passes its look and changes the passwords of `a`.
- **Cause:** this track's.

## C9 (high impact, narrow way in): a removal that stopped after its mark deletes the Neon project without looking again

- **Where:** `packages/db/src/create.ts:884-906` (a marked row skips `lookBeforeDrop`), `packages/db/src/hosts/neon.ts:298-302, 345-354, 405-410` (`remove`: by id, only the name is checked), `packages/db/src/hosts/local.ts:129-134` (drops without the owner check that `find` makes).
- **Sequence** (two platforms with a database of the same id in one Neon organization, staging beside production):
  1. Platform B has a `retired` row `x` whose creation broke off (no migrator credential, no versions row). `--remove x` finds the project `erp-x`: it is platform A's, whose creation is under way and has no schema yet, so it counts as unused.
  2. B commits the mark `{ projectId, …, removing: 'true' }` and stops before the delete: the lock is lost, the process is killed, Neon answers 423 or 5xx for 120 s, the key is missing in that shell. No command takes the mark back, so the way on is to run the removal again.
  3. A finishes: migrated, `active`, tenants placed.
  4. B runs the removal again. The mark is there, so nothing is looked at; the name is still `erp-x`; the project is deleted with A's live tenants and its restore history. The command prints that the database is removed.
- **What the records say:** docs/DECISIONS.md (TS6BS10a) accepts the unmigrated foreign project because "no tenant can be in it", and skips the looks "since a database that is gone cannot be looked at again". The code skips them also when it is still there.
- **Test:** `packages/db/test/hosts/remove.slow.test.ts`, the Neon block: `stopped(id, 'registered', 'neon')`; `foreign('erp-' + id)`; a first run with `hostFor: removing(async () => { throw … })`, so the mark stays; `inside(project.database, 'create schema tenant')`; `s.remove({ id })`. Expected: refused as another platform's in use, no `DELETE`, the project is there. Actual by reading: `{ id, hostRemoved: true }`, one `DELETE`.
- **Repair idea:** a marked run looks again whenever the host still holds something; the mark is needed only for "the host holds nothing any more". The credentials are still stored at that moment, so the look of a migrated database can be repeated too.
- **Cause:** this track's.

## C10 (medium): a finished removal is not remembered, and a later run deletes an unused project of the same name

- **Where:** `packages/db/src/create.ts:910-917` (the last transaction deletes the credentials and the versions row and empties `provider_ref`), `:788-798` (from then on the row looks like a creation that broke off), `packages/db/src/hosts/neon.ts:351` (by name).
- **Sequence:** `x` served, was retired and removed. Someone repeats `pnpm db:create --remove x --confirm x`. Without a versions row and a credential, `requireUnused` looks for `erp-x` by name; a project of another platform whose creation is under way is found, marked and deleted.
- **What the records say:** the case "a creation that broke off" was accepted only for a database that was never migrated; docs/DECISIONS.md says a second run answers `hostRemoved: false`, as nothing was left to drop.
- **Test:** `packages/db/test/hosts/remove.slow.test.ts`, the Neon block: create, migrate, retire and remove `id`; then `foreign('erp-' + id)` and `s.remove({ id })`. Expected: `{ id, hostRemoved: false }`, no `DELETE`, the later project is there. Actual by reading: `hostRemoved: true`, it is gone. The case "removes a creation stopped at "registered", with and without a project" repeats a removal on purpose after one that found nothing: it must still pass, so what is remembered is a removal of something that was there or was migrated.
- **Cause:** this track's.

## C11 (medium): a 404 by project id counts as "gone": a false "removed", the credentials deleted, the project's id lost

- **Where:** `packages/db/src/hosts/neon.ts:159-160` (404 is `null`), `packages/db/src/create.ts:760, 836-839, 890-896, 910-917`.
- **Sequence a** (a creation that broke off, reference stored; the key in the shell belongs to another account): `find` answers nothing, the mark overwrites `provider_ref` and the `projectId` with it, the rows are deleted, the command says Neon holds no database of it, exit 0. The project still exists and costs money, and the registry no longer knows its id.
- **Sequence b** (a migrated database, a first run stopped at its mark, the second run with a foreign key): `remove` returns without a `DELETE`, `dropAtHost` answers true, credentials and versions row go, the command says "removed". The project with whatever it holds is still there.
- **Reservation:** that Neon answers 404 for a project the key cannot see was not checked. The path from a 404 on is certain.
- **Test:** `packages/db/test/hosts/remove.slow.test.ts`, the Neon block, with the helper `answering`: a 404 for `/projects/<id>` while the stand-in still lists the project. Expected, a and b: a refusal, the `projectId`, the mark and the credentials kept. Actual by reading: `hostRemoved: false` with an empty `provider_ref` (a), `hostRemoved: true` without a `DELETE` (b).
- **Repair idea:** never overwrite a stored `projectId`; take "gone" from the key's own list of projects, or from the first run having sent the delete, not from one 404.
- **Cause:** this track's.

## C12 (low): the archive drop does not see that it lost its lease, and another run's mark can be erased

- **Where:** `packages/db/src/archive-drop.ts:54, 95-111, 142-144, 158-164` (`write` ignores the row count; `release()` empties the cursor).
- **Sequence:** run A marks `dropping`, and its count outlasts the lease of 15 minutes. Run B claims, meets A's lock, and gives up with `cursor = '{}'`: A's mark is gone. A drops the part; its `done` matches no row, and it answers `dropped` all the same. Run C finds no part and no mark: `failed`, and every `--retry-archive` ends so again. The month was dropped correctly; the run can be closed only by SQL typed by hand.
- **Test:** `packages/db/test/lifecycle/archive-drop.slow.test.ts`: a copied run with an expired lease and `cursor = '{"dropping": true}'`; a helper session holds a share lock on the part; `finishArchiveRuns` answers `waits`; the helper detaches and drops the part; `finishArchiveRuns` again. Expected: `dropped`, `done`. Actual by reading: `refused` (`not_archive_part`), `failed`.
- **Cause:** track T11F's code in main (ef6349238); this track only made it visit registry databases too.

## C13 (low): "logs in as erp_<role>" is read from the URL, and the driver can log in as another role

- **Where:** `packages/db/src/registry-write.ts:186-192, 203-228` (`logsInAs`), `tools/db/databases.mjs:242-265` (`checkCredentialUrl`). The driver (postgres 4.2.0, `src/index.js:567`, `src/startup.js:139`) sends every query parameter it does not know as a start-up parameter after `user`; `tools/standby/hosting.mjs:74-80` already reads a `user` of the query for that reason.
- **Sequence:** the operator stores `postgres://erp_client:<password of erp_admin>@host/db?user=erp_admin` for role `client`. Both looks see `erp_client`. `requireSafeRoles` connects as `erp_admin` and finds nothing, since a tenant database has no platform schema. The app's client connects as `erp_admin`, which holds `purge_tenant` and more.
- **Limit:** only a URL the operator types gets there; row security still binds `erp_admin`. `?host=` and `?port=` in the same way make `serverOf` and `assertDirectUrl` look at another server than the one that is reached.
- **Test:** `packages/db/test/hosts/registry-write.slow.test.ts` (or like-main.slow): such a URL stored for `client` on a `disabled` database; `setDatabase(sql, { id, state: 'active' }, ctx)`. Expected: `DatabasesError` "… (not erp_client)". Actual by reading: it resolves.
- **Repair idea:** ask the connection (`select current_user, session_user`), and refuse `user`, `host`, `port`, `options` and `database` in the query of a credential URL.
- **Cause:** this track's gate; the form check of the URL came with TS6A.

## C14 (low): outside the stage that makes the roles, nothing checks their attributes and memberships

- **Where:** `packages/db/src/role-check.ts:10-37` (superuser, BYPASSRLS, ownership of a tenant table, platform privileges); `packages/db/src/hosts/roles.ts:134-154` (`checkExisting`, the only look at CREATEROLE, CREATEDB, REPLICATION and memberships); `packages/db/src/create.ts:474-490` (without the owner URL the stages `host` and `roles` count as done, and with them the PostgreSQL 16 check, the emptiness check and "one server per database"); `pnpm db:databases set --state active` for a database made by hand.
- **Sequence:** `erp_client` was made in a host's console and is a member of a group role with BYPASSRLS that owns no tenant table. The gate finds nothing, the database becomes `active`, and `set role <group>` on that connection reads every tenant's rows. The product never sends `set role`; the hourly isolation check reports such a role after the database serves.
- **Test:** `packages/db/test/hosts/roles.slow.test.ts`: a scratch login role, member of a scratch group with `bypassrls`, a scratch database with the tenant schema; `assertSafeDbRoleAt('client', [url])`. Expected: rejects. Actual by reading: resolves.
- **Limit:** docs/contracts/tenancy.md 4.3 names the four reasons, so the look conforms to its brief; 1.1 says "a member of no role".
- **Repair idea:** let `requireSafeRoles` use the role facts of the isolation probe (`packages/db/src/isolation-probe.ts:98-119`).
- **Cause:** this track's (`requireSafeRoles`, the run without the owner URL).

## C15 (low): the hourly isolation check calls the backup role this track creates a defect

- **Where:** `packages/db/src/isolation-probe.ts:95-97, 244-266, 386` (every `erp_*` role but the migrator is an app role), `packages/db/src/hosts/roles.ts:50-58, 156-164` (`erp_backup`: BYPASSRLS and member of `pg_read_all_data`), `packages/server-admin/src/fleet/isolation.ts:86-117`.
- **Sequence:** a database created where the owner may grant BYPASSRLS has `erp_backup`. Each hourly run reports two `role_attribute` defects for it, a standing critical alert `isolation_defect` that docs/RUNBOOK.md calls a security incident. With one alert per database, a real defect of that database is hidden behind it. The owner of a Neon project made here is `erp_owner` (`packages/db/src/hosts/neon.ts:32`) and matches the same pattern; which attributes Neon gives it was not checked.
- **Test:** `packages/db/test/isolation-probe.test.ts`: a scratch database and a role made from the line of `erp_backup`, under a scratch name that matches `^erp_`; `probeIsolation({ role: 'admin', databaseIds: [id] })`. Expected: `ok: true`. Actual by reading: `ok: false`, two defects.
- **Repair idea:** the probe takes the app roles from `DATABASE_ROLES` and checks the backup role against its own line (nothing beyond it); an unknown `erp_*` role stays a defect. The check must not become weaker.
- **Cause:** the rule is main's, the role on served databases is this track's.

## C16 (high): `set --state preparing` hides a database that serves tenants from the migration and from the gate

- **Where:** `tools/db/databases.mjs:45, 158` (`preparing` is accepted), `packages/db/src/registry-write.ts:249-279`, `packages/db/migrations/platform/3002_database_placement.sql:118-121` (the guard refuses only `disabled` and `retired` for a database with tenants), `packages/db/src/registry.ts:348-356` (a URL is found without a look at the state), `packages/db/src/migrate-targets.ts:134-162`.
- **Sequence:**
  1. A serving database turns releases red (its migrator credential is missing). The operator "parks" it: `pnpm db:databases set --id x --state preparing`. Nothing refuses.
  2. Its tenants are served as before.
  3. Without a migrator credential the row now counts as "not a database yet": one line `db.migrate_skipped`, and it is out of the list. `--all` has no failed id, the gate has no line for it, both exit 0, and new code serves it without its migrations. This turns TS6A-F2 off again.
- **With a credential** both still see it, but owner work leaves it out (`migrate-targets.ts:137, 186, 200-216`): no dated parts are made there, and an online step counts as done without it and without a name in the log.
- **Test:** `packages/db/test/migrate/versions.slow.test.ts`, beside the TS6A-F2 case: `second` `active` without a credential, with a tenant row on it; `databases.mjs` `main(['set', '--id', 'second', '--state', 'preparing'])`; `command(['--gate'])`. Expected: `set` exits 1 ("still serves tenants"), the gate exits 1 with `second (unreachable)`. Actual by reading: both exit 0.
- **Repair idea:** a new platform migration adds `preparing` to the guard's list; and a `preparing` row with a tenant stays in `migrationTargets`.
- **Cause:** this track's (`migrationTargets` leaves `preparing` rows out); the guard came with TS6A.

## C17 (medium to high): an older push can go live after a newer one, and a waiting release can be dropped

- **Where:** `.github/workflows/ci.yml:259-261, 312-314` (the group `release-<ref>` is per job), `:308-330, 341, 362-387`.
- **Sequence A:** push A: `migrate` is done, `deploy` waits for `e2e`. Push B goes through all three and is live. `e2e` of A ends, or someone runs A's failed jobs again: `deploy` A starts, checks out A and deploys it over B. No step asks whether A is still the head of `main`. A repair in B is undone until the next push, without a sign.
- **Sequence B:** GitHub keeps one waiting job per group. `migrate` B waits, `deploy` of an older push arrives, `migrate` B is cancelled and `deploy` B is skipped: B never goes live. Nothing old is served without its migration.
- **Test:** `tools/checks/test/ci-workflow/ci-workflow.test.ts`, a new rule: job `deploy` has a step before its first deploy command that ends the job unless `github.sha` is the head of `main`, and every deploy step needs its result. Expected: found. Actual: there is none.
- **To weigh:** a rollback on purpose by running an old run again would then need its own switch.
- **Cause:** main's (d728a74d5, T01AS14), not this track's; this track put its gate into that job.

## C18 (medium): after a switch-over, a forgotten secret makes a release migrate and check the fenced old primary

- **Where:** `packages/db/src/migrate.ts:928-931` (`standbyRefusal` reads the variables only), `packages/db/src/versions.ts`, `migrate-targets.ts`, `tools/standby/migrate.mjs:91-95`: none of them reads `standby.state`; `tools/standby/fence.mjs:10, 41-44` (the old primary keeps CONNECT for the migrator).
- **Sequence:** `standby:switch` makes the standby the primary. Of the two changes to GitHub's secrets (docs/RUNBOOK.md:2666) only the removal of the three `STANDBY_*` is made. `standby:migrate --all` is then the plain run, on the old primary; the gate reads the same old database. Both exit 0; the database that serves was never looked at.
- **What still stands in the way:** the RUNBOOK pauses the deployment first; with the `STANDBY_*` secrets left in place the run stops.
- **Test:** `packages/db/test/migrate/versions.slow.test.ts`: a scratch platform database with all files, `update standby.state set role = 'standby', pair = 'main' where id = 1`; `migrate({ all: true })` and `command(['--gate'])` without `STANDBY_URLS`. Expected: both refuse. Actual by reading: both exit 0. The run of `standby:migrate` on the standbys themselves (`migrate.mjs:132`) must go on.
- **Cause:** track TS7A's switch-over beside this track's gate; neither knows the other.

## C19 (medium, a false red): the file migrator goes on after it has lost the advisory lock

- **Where:** `packages/db/src/migrate.ts:196-226` (`withTryLock` hands the lock holder's backend to its callback), `:635, 680` (`migrateDatabase` passes a callback that takes no argument), `:245-247, 650-664` (a lost connection counts as transient, and the file is applied again on a new connection without the lock).
- **Sequence:** the connection breaks in a statement; the run sleeps and goes on without the lock; a second run gets the lock and starts the same file. The primary key of `schema_migrations` lets one of the two commit; the other, perhaps the one that holds the lock, ends with "already exists", and a healthy release is red. No path to a file recorded but not applied was found.
- **Test:** `packages/db/test/migrate/migrate.test.ts`: file `0002` alters a table another session locks, `lockTimeoutMs: 150`, `retryPauseMs: 2000`; while the run sleeps, end the backend that holds `erp:migrate:<meta>`, then free the table. Expected: rejects with `LockLostError`, `0002` not recorded. Actual by reading: resolves.
- **Repair idea:** what `generated/apply.ts:262, 735` does: compare the holder in every transaction.
- **Cause:** main's (the runner of ad16127c7 and 211785d3b); this track runs it over many databases.

## C20 (medium): one held lock or silent database can hold every release for six hours

- **Where:** `packages/db/src/migrate.ts:154-157, 220, 680` (no limit for the wait, no statement timeout), `:849, 984-987` (the failed list is printed after every lane has ended); `.github/workflows/ci.yml:252-304, 308-387` (`migrate` and `deploy` have no `timeout-minutes`; GitHub's own limit is 360).
- **Sequence:** a runner disappears without closing its socket and PostgreSQL keeps its session and lock until the keepalive ends it. The next release waits in that lane; the other databases are done, but nothing is printed, and later releases queue behind it.
- **Test:** `packages/db/test/migrate/all.slow.test.ts`: three databases, another session holds `erp:migrate:meta` in one; `migrate({ all: true })` with a short limit for the wait. Expected: two done, the third in `failed`. Actual by reading: the promise never settles, and there is no such option. A rule in `ci-workflow.test.ts` that both jobs have `timeout-minutes`. `migrate.test.ts:109` ("waits … as long as another session holds it") stays true for the plain run.
- **Cause:** both; the unlimited wait is main's, that one lane holds the answer of all is this track's `--all`.

## C21 (low to medium): two runs of `pnpm db:online` can work on one step

- **Where:** `packages/db/src/online.ts:100-142` (`withAdvisoryLock` does not tell the holder; `saveState` uses the same connection, which can have been replaced).
- **Sequence:** during a step of hours the connection is replaced; the lock is gone; a second run takes it, sees `running` and works on the same step with the same cursor. Double work, and each run overwrites the other's state. The steps are repeatable, and no lost tenant was found.
- **Test:** `packages/db/test/migrate/online.test.ts`: a step that saves, waits for a signal and saves again; end the lock's backend during the wait; start a second `runOnline`; give the signal. Expected: the first rejects at its second save. Actual by reading: both are in the step at once.
- **Cause:** main's (ad16127c7).

## C22 (low, true only later): the release takes the platform's address for `main`, always

- **Where:** `.github/workflows/ci.yml:264` (`MIGRATOR_TENANT_DATABASE_URL` is `secrets.MIGRATOR_PLATFORM_DATABASE_URL`), `packages/db/src/migrate-targets.ts:102, 120-129` (the environment wins over a stored credential).
- **Sequence:** should `main` ever get a database of its own, both commands look at the platform database and exit 0. Today it is one database.
- **Test:** a rule in `ci-workflow.test.ts` that the variable has a secret of its own; today it has not.
- **Cause:** main's workflow. The sentence of docs/HOWTO.md on the sealed credential is TS6BS16's already.

## C23 (low today, medium once track TS6C is in main): `pnpm db:create` stores a `dispatch` credential every client process will be able to open

- **Where:** `packages/db/src/hosts/roles.ts:48` (`erp_dispatch` is one of `DATABASE_ROLES`), `packages/db/src/create.ts:513-521` (one credential per role, all sealed under `DATABASE_SECRET_KEYS`); on track TS6C's branch (pull request 220) `packages/db/migrations/platform/3023_dispatch_endpoint.sql` (`erp_client` and `erp_admin` may read the sealed `dispatch` row) and `credentialOf` in `packages/db/src/registry.ts`.
- **Sequence:** 220 lands. The client, portal and staff processes hold `DATABASE_SECRET_KEYS` for their own role's credential, so code inside any of them can open that of `erp_dispatch` for every database that has the row: every tenant's job pointers, and jobs that run as the admin role. The build's rule until a key ring of its own exists is that nobody stores that credential for a hosted database (order 615), and this command does it by itself for every database it creates.
- **Limit:** without 220 no function answers that row to the client. A database made before is not affected as long as it has no such row.
- **Test:** `packages/db/test/hosts/create.slow.test.ts`: the credentials stored for a server that is not a loopback one. Expected, while there is one key ring only: no `dispatch` row, and the command says what to do. Actual by reading: `admin`, `client`, `dispatch`, `migrator`.
- **To weigh:** the whole repair is the key ring (autobuild/steps/TS6B-dispatch-keys.md, which waits for 220). Until then a line in the runbook may be enough, or the command leaves the row out for a hosted server.
- **Cause:** this track's command together with TS6C's function.

## A4 of the hardening list: the sharper sequence of the second reading

1. A copied run of `x`, a registry-only database. `finishArchiveRuns` writes `dropping` before it connects; the connection fails, and the mark stays.
2. The migrator credential of `x` is replaced by one of another database that does not have the month.
3. The next run finds no such part, reads the mark as "dropped, then stopped", and ends `done`; `pnpm db:parts` prints that the rows were dropped, exit 0. The month is still attached in the real database, and no later run comes back to it.

Test: `packages/db/test/migrate/owner-lists.slow.test.ts`: the migrator credential at a closed port, `finishArchiveRuns({ env })` (`error`, the cursor holds `dropping`); then the credential of a second migrated database; `finishArchiveRuns({ env })`. Expected: `refused` or `error`, the run not `done`. Actual by reading: `dropped`, state `done`, `to_regclass` of the part in the real database still answers. The mark is T11F's, the replaced sealed credential this track's.

## Looked at and left out

- For tracks TS6D and TS6E (second reading, deletion): nothing looks at `hosting.tenants` again between the look of a removal and the drop. Today nothing can write such a row for a `retired` database. A move or a restore that fills a database must test `state = 'active'` and the mark in its own statement, or hold `erp:db-create:<id>`: a line for autobuild/FINDINGS.md.
- Already recorded: passwords in a server's statement log (TS6BS01); another platform's unmigrated Neon project (DECISIONS TS6BS10a); the mark `removing` written by hand SQL (TS6BS10a review); an archive run `done` without a drop and `archive_refused` staying open (TS6B-F5); an online step not returning to a `disabled` database (`db.owner_step_skipped`).
- Deliberate by its comment: `requireSafeRoles` passes over a role without a stored credential, so `db:databases set --state active` needs none; `createDatabase` checks for them itself.

## Read and found sound

- **Credentials:** AES-256-GCM sealing bound to database and role; the four credentials stored in one transaction and before the migrations; errors are fixed sentences without a cause; `databases.*` answers no `provider_ref` and no credential; owner URL needs `verify-full` off this machine.
- **Creation:** one lock per id, compared again before each changing stage and each Neon request; the reference is stored before the wait; no project is asked for twice.
- **Removal:** the own id, the random advisory lock seen as the owner of the database to be dropped, the count of `hosting.tenants` in a rolled-back transaction, the mark set before the drop and checked inside the update.
- **Lists:** `migrationTargets`, `ownerTargets` and `migratorDatabaseIds` name what they cannot reach; a `preparing` row without a credential is left out with a log line. Without C1's wrong credential, the gate after `--all` misses no database in use.
- **Staff procedures:** both only for `owner`; the row is locked, its state repeated in the update, and the audit row written in the same transaction.
- **Placement:** `tenants_route_guard` and `databases_state_guard` refuse a tenant on a database that is not active, and disabling one in use.
- **Not read in full:** `packages/db/src/tenant-db.ts` after line 420, `packages/server-admin/src/lifecycle/{archive,branch}.ts` (branch to line 260), the export procedures, most of autobuild/SPEC.md. The purge and export paths are therefore judged only in part.
