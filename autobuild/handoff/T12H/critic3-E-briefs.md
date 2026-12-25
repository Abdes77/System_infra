Read-only: no test, server, migration or build was run and no repository file was changed; the only database work was catalog SELECTs on `erp_test` and `erp_test_tenant` as `erp_migrator`. `autobuild/PLAN_REVIEW.md` was not opened. I did read `autobuild/INVENTORY_T12H.md` because the briefs name it; it holds a table of answers to an earlier security reading, so this reading is not fully blind to that one. I also opened parts of S04a, S04b, S05 and S12 to check whether a point was already answered there. Paths below are under `/home/user/System_infra/`.

**1. MUST — the flip leaves `erp_admin` every right it holds through a membership. Change S02 point 4 and S16a points 1 and 3.**
- Evidence (query on `erp_test_tenant`): `select has_schema_privilege('pg_read_all_data','tenant','USAGE'), has_table_privilege('pg_read_all_data','tenant.records','SELECT'), has_table_privilege('pg_write_all_data','tenant.records','INSERT,UPDATE,DELETE'), <tables of schema tenant whose ACL names pg_read_all_data>` → `t|t|t|0`. No ACL entry exists, so "revoke everything of `erp_admin` in the eight schemas" removes nothing of it.
- Evidence (code): the check of `packages/db/src/role-safety.ts:13-25` reads superuser, `BYPASSRLS`, ownership and platform privilege, and no membership. S01 point 4 adds the plain-role test for `erp_ops` only; S02's flip refuses "unless the role is plain and complete", which is again `erp_ops`.
- Where it bites: an `erp_admin` that is a member of `pg_read_all_data`, `pg_write_all_data`, `erp_client`, `erp_ops` or a host's console group (`docs/RUNBOOK.md:3159` says a console-made role often is one) keeps reading tenant tables in state B.
- Change to:
  - S02 point 4: `flipToOps` also refuses unless `plainRoleProblem(sql, 'erp_admin')` is null and no role is a member of `erp_ops` except the migrator.
  - S16a point 3: `tenant-privilege` is measured as effective rights (`has_schema_privilege`, `has_table_privilege`, `has_any_column_privilege`, `has_function_privilege` for the role, plus any row of `pg_auth_members` with `member = erp_admin`), never by reading ACL entries.
  - S16a `revoke.test.ts`: a case with `erp_admin` made a member of `pg_read_all_data` (flip refused) and one where the membership is planted after the flip (503).

**2. MUST — `tenantReach` cannot use `assertSafeDbRole('ops')`: it never looks at a database reached by a registry credential. Change S03 point 1 and S01 point 4.**
- Evidence: `assertSafeDbRole` takes its URLs only from the environment (`role-safety.ts:103-104`, `loadDbEnv(kind, commandEnv(undefined))`). S16a point 3 widens this to the registry for `'admin'` only.
- S03 point 1 accepts `ops` for a database with "`OPS_*` configured for it (or a registry credential)". For such a database, a dedicated one on another server with its own role catalog, nothing checks that its `erp_ops` is plain; a console-made role with `BYPASSRLS` or a membership is used as it is.
- With S01's strict addresses the same call throws `DbEnvError` when only a registry credential exists.
- It also cannot be carried out at the stated rate: each call opens a new connection to every environment URL (`role-safety.ts:67-77`, `:83-88`), so "at most 60 s per database" means (N+1) connections per database per minute, and one unreachable environment database fails the answer for all.
- Change to: `tenantReach` checks the role on the pool it is about to use, with `unsafeRoleReason(sql, 'erp_ops', 'ops')` (`role-safety.ts:55-61` already takes a connection), once per database per 60 s. S01 point 4 says the `ops` rules live in that per-connection function, and `assertSafeDbRole('ops')` is only the start-up form of it.

**3. MUST — the flip, the give-back and the passes are not under one lock, and the lock's name depends on a test option. Change S02 points 3 to 5 and S16a points 1 and 2.**
- Evidence:
  - The pass runs "under its lock", which is `erp:migrate:${s.schema}` (`packages/db/src/migrate.ts:566`).
  - `packages/db/test/migrate/support.ts:23` with `migrate.test.ts:16-19` runs `migrate({ target: 'test', schema: 'meta_t_<hex>' })` on the shared `erp_test`, so those runs hold a different lock than the real one.
  - `runOnline` calls `ensureMetaTables` under `erp:online:${schema}` (`packages/db/src/online.ts:102-103`).
  - Neither S02 point 4 nor S16a gives `flipToOps` or `giveBack` any lock.
- Races under READ COMMITTED (the hourly `--generated` run makes them likely on a hosted database):
  - `--give-back` commits while a state-B pass that already read B is moving "stray" rights of `erp_admin`: the pass takes away what was just given. The database is then in A with `erp_admin` stripped, and by the brief's own guard ("lacks usage on `tenant`… the run exits 1") every later migrate fails.
  - `--revoke` commits while a state-A pass is copying: the pass reads `erp_admin`'s now empty rights and makes `erp_ops` "equal", so `erp_ops` is stripped in B.
  - An online run reads A, the flip commits, then `ensureMetaTables` grants `meta` to `erp_admin` in B: S16a point 4 answers 503 on every staff call.
- Change to:
  - One fixed advisory lock name for the reach (not built from `schema`), taken by both passes, `flipToOps`, `giveBack` and the grant of `ensureMetaTables`.
  - Each of them reads the state with `select … from staff_reach.record for update` as the first statement of the transaction that writes.
  - The flip also compares the database's own id (`hosting.settings`, `migrate.ts:423-428`) with the id whose evidence it read, so a wrong address cannot flip another database.
  - `killed.test.ts` gets the three interleavings.

**4. MUST — in state B the list is written only after the last file, so a run that fails undoes a narrowing and can leave the staff API refused. Change S02 point 3.**
- Evidence:
  - Each file commits alone (`migrate.ts:409-413`).
  - After a file the run can still end with an error: a later file (`:549`), `writeDatabaseIdentity` (`:447`), or `maintainParts` (`:509-513`, "the files stay recorded").
  - The brief writes the list anew only "after the last file and `maintainParts`", and before the first pending file gives again whatever "of the list" is lacking.
- Consequences:
  - A file that narrowed `erp_ops` through `staff_role()`, followed by any such error: the next run sees a right of the old list lacking and grants it back. The file is recorded and never narrows again. `order.test.ts` only covers the run that succeeds.
  - A file that names `erp_admin`: the right stays with `erp_admin` until the end of the run, or after a failure until a run succeeds. S16a point 4 answers 503 for all of that time, and hosted databases are migrated before the code is deployed.
- Change to:
  - In state B the move of stray rights and the rewrite of `rights` happen inside each file's own transaction (the `sql.begin` of `applyFile`); a `-- erp:no-transaction` file may name neither role nor `staff_role()`.
  - The step before the first file gives rights again only when the role was made anew (keep `erp_ops`'s oid in the record and compare), otherwise it reports the difference.
  - `killed.test.ts`: a narrowing file followed by a failing file, then a second run; the narrowing holds.

**5. MUST — `tenant_fn.staff_role()` made in `1230` cannot be used by a later file with a lower number on a fresh database. Change S02 point 2 (S05's message follows).**
- Evidence:
  - Files are applied in name order, and an unrecorded lower number is applied late on a migrated database (`migrate.ts:536-543`).
  - 64 of the 115 tenant files are below 1230.
  - Numbers follow the part, not the date: `git log --diff-filter=A` shows `0500_signin_policy`, `0600_change_feed` and `0621_imports` added on 17 December, after `0700` to `0742` (9 to 11 December).
  - S05 point 2 tells every new tenant file to use `format('… %I', tenant_fn.staff_role())`.
- Consequence: a new file `0xxx` from another chain fails on every fresh database (CI, scratch templates, a new dedicated database) with "function does not exist". Its only way out is to name `erp_admin` and join S05's allowed list. In state B a `revoke … from erp_admin` then does nothing while `erp_ops` keeps the default `arwd` (`tenant/0001_schemas_and_protect.sql:14-15`, copied to `erp_ops`): staff rights wider than the file meant, with no error.
- Change to:
  - The schema `staff_reach`, its record and the role function go into a file that sorts before every tenant file, for example `tenant/0000_staff_reach.sql` with `staff_reach.staff_role()`. `tenant_fn` only exists from 0001, and the default "revoke execute from public" of 0001 has not run yet, so the file revokes by name.
  - `order.test.ts` adds a new file numbered below 1230 on a fresh and on a migrated database, in A and in B.
  - In state B a pending file that names `erp_admin` is named in the run's last lines and in `--check`, since its revokes cannot be moved.

**6. SHOULD — the probe and the parts status take their database list from one role's credentials, so a database drops out silently and the answer stays "ok". Change S03 point 3.**
- Evidence:
  - `probeIsolation` lists by `tenantDatabaseIds({ role })` (`packages/db/src/isolation-probe.ts:418`), and `datedPartsDatabaseIds` does the same (`packages/db/src/dated-parts.ts:499-501`).
  - That function leaves out every registry database without a credential of that one role, with a log line only (`packages/db/src/registry.ts:267-274`).
  - For `ops` it throws when `OPS_*` is missing (`registry.ts:249` with S01's strict addresses), which contradicts "state A and missing `OPS_*` never refuse anything".
  - `ok` is `databases.every(…)` (`isolation-probe.ts:425`): a database that was never opened counts as clean.
- The brief says "(which databases, too)" for the parts and nothing for the probe's list. S04a owns call sites only; these functions are S03's.
- Change to:
  - Both lists are the environment's ids plus the platform's list read as the process role; each id is opened by its own `tenantReach`.
  - A database that is `off`, or has no credential for its reach, is an entry of the answer: in the probe a defect that makes `ok` false, in the status a named row. It is never left out.
  - A case with one database that has only an `admin` credential and one that has only an `ops` credential.

**7. SHOULD — "called by `migrateDatabase` … `--generated` included" cannot be done, and the stored list goes stale after every generated table. Change S02 points 3 and 4.**
- Evidence:
  - With `--generated`, `migrateDatabase` is not called at all (`migrate.ts:633-637`).
  - In the default mode the generated phase runs after it returned, so after "the list is written anew".
  - That phase holds the same lock in `applyDatabase` (`packages/db/src/generated/apply.ts:1213-1215`).
- Consequence in state B: a generated table gets `erp_ops` from the default privileges but is not in `rights`.
  - `--check` then reports "any other difference" and exits 1 after each hourly run that made a table.
  - `giveBack` ("`erp_admin` gets exactly the list") leaves `erp_admin` without those tables. `tableDifference` compares each generated table's ACL with `tenant.record_type_placements` (`apply.ts:468-471`, `:492`) and answers `grants` for every one of them.
- Change to: point 3 names a second call at the end of `applyDatabase`, in both modes; point 4's `giveBack` gives what `erp_ops` holds in the catalog at that moment, read in its own transaction, not the stored list. `order.test.ts` gets a generated table between flip and give-back.

**8. SHOULD — eight schemas and three policies are a list kept by hand; a ninth schema is neither copied, revoked nor checked. Change S02 points 3 and 4 and S16a point 3.**
- Evidence (queries):
  - Today the hand list is complete. `erp_admin` has usage on exactly `feed`, `hosting`, `jobs`, `lifecycle`, `meta`, `storage`, `tenant`, `tenant_fn` (and `public`); `tenant_part`, `tenant_time` and `feed_part` hold 64, 73 and 20 relations with no usage for it.
  - The only policies that name it are `jobs.due.due_insert_admin` and `feed.ticks.ticks_read` / `ticks_insert`.
- What goes wrong later: S05's rule looks at role names in files, not at schemas. A schema another chain adds with `grant usage … to staff_role()` is not copied to `erp_ops` in state A (ticks get `42501` there while `erp_admin` works), is not revoked by the flip, and is not seen by `tenant-privilege`.
- For a policy the failure is silent: a role with the table right but outside the policy's roles reads zero rows (`ticks_read` is `using (true)` for the named roles only).
- Change to:
  - The pass, the flip, `--check` and `tenant-privilege` read from the catalog every schema of the database except `pg_*`, `information_schema`, `public`, `auth`, `staff`, `platform`, `platform_api`, and every policy whose `polroles` holds `erp_admin`.
  - `--check` also reports a table on which the staff role holds a right while no policy of that table names it or `public`.

**9. SHOULD — three instructions of S03 points 1 and 2 do not fit the code. Change S03.**
- `tenantReach(databaseId)` has no `env`, yet every opener it must serve takes one: `packages/db/src/purge.ts:20`, `:39-43`; `packages/db/src/tenant-db.ts:1175`; `dated-parts.ts:505-515`; `isolation-probe.ts:47-48`, `:421`. Every local target has a database `main` (`packages/db/src/env.ts:204-222`), so a cache "per database" by id answers one target's `main` for another's (a `scratchInState('B')` database against `test`). Change to: `tenantReach(databaseId, env?)`, kept per platform URL and database id, as `databaseIds` is (`tenant-db.ts:453-462`).
- A handle has one fixed role (`tenant-db.ts:1134`), and `routedTransaction` uses it both to find the database and to open it, also for the second attempt after a move (`tenant-db.ts:807`, `:812`, `:820-823`). Under reach the role depends on the database found. Change to: the brief says the database id is looked up as the process role, the reach is asked per attempt (again after `TenantMovedError`), and a `42501` from the prologue (`set_config` / `hosting.enter`, before `fn` ran) asks again and runs once more.
- "With only the plain and `ADMIN_*` names in state B it is `off` and nothing connects" contradicts point 1: telling A from B needs `staff_reach.state()`, a connection as `erp_admin`. Change to: "no connection as `erp_ops`, and no statement but `staff_reach.state()`".

**10. SHOULD — `tenant_config_report` "the client must have that tenant set" has nothing to stand on. Change S02 point 1.**
- Evidence: no platform migration reads `app.tenant_id` (`grep -rn "app.tenant_id" packages/db/migrations/platform` → no match), and `packages/db/src/platform-api.ts` never sets it. The design (`docs/design/part-12.md:562-563`) has no such condition.
- If the builder checks a setting the caller sets in the same call, any SQL as `erp_client` on the platform reports for any tenant. With "a lower version never replaces a higher", one forged high version stays for good in the table that `tenants.get` and `upgrades.candidates` will read. A K1 case would pass while proving nothing.
- Change to:
  - The brief says the function trusts `p_tenant_id` as the other client functions do.
  - The row keeps who reported (`session_user`); a report of the rollout tick or the online step always replaces; a client report only replaces a client row or a lower version.
  - `reach.test.ts` states the accepted case (a client reports for another tenant) and the bound (it cannot outlive the next tick report).