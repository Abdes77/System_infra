# After the merge: check the names in the group 2 briefs

A prompt, not a step. Started by the orchestrator after `main` (with TS6A, TS6B, TS6D and T11F) was merged into
`claude/final-build-ts6e`, while the run is paused and before `ab.mjs resume`. Agent: one, `sonnet` at `medium`, read only
(it changes no file). The orchestrator then has the corrections made (`opus`, `high`) in the briefs and in
`autobuild/steps/ts6e-checks.mjs`, and runs `node autobuild/ab.mjs replan`.

---

You check names, you change nothing. Repository: /home/user/System_infra. Read the briefs `autobuild/steps/TS6ES03.md` to
`TS6ES13.md`, the prompt `autobuild/steps/TS6E-security-review.prompt.md` (its file list), and the lists in `autobuild/steps/ts6e-checks.mjs` (`BRINGS`, `MUST_RUN`, the suite ids). For every file path,
function, type, table, column, SQL function, script, suite id, error code and test helper they expect to exist already (not
what an earlier TS6E step creates), find it in the code and compare name, path, signature and behaviour in one line.

First answer these, each with file and line:

| Question | Expected |
| --- | --- |
| `git grep -nE "\b(restored_copies|restored_copy_backs|restoredCopies|db:restored-copy)\b" -- packages tools apps package.json` | nothing: no name of this track is taken |
| platform migrations `3040` to `3049` | none |
| table `tenant.erasures`, or an entry of `TENANT_TABLES` for erased persons (track T12I merged first?) | absent. **If it is there, say so in the first line**: TS6ES04 and TS6ES06b then need the redoing of erasures in a copy, not only the refusal `replay_missing` |
| did track TS6D or another add a restore guard for a tenant that moved since the moment | no (TS6ES05 adds `hosting.moved_since`) |

Then confirm, and quote file and line of each:

| Name | Expected |
| --- | --- |
| `databaseUrl(id, role, env)`, `environmentUrl`, `tenantDatabaseIds(opts)`, `listDatabases` | packages/db/src/registry.ts; default kinds `shared`, `dedicated` |
| `hosting.enter`, `hosting.set_state(uuid, text, text)`, states with `restored` | tenant `3001` |
| `UnknownDatabaseError`, `TenantNotHostedError`, `TenantMovingError`, `TenantMovedError`, `TenantBusyError` | packages/db/src/contract.ts or where it is |
| `createDatabase(opts, deps)`, its kinds, stages, `already`; `removeDatabase({ id, confirm, env })`, the case `restored` in kind `restore`, `hostRemoved` | packages/db/src/create.ts |
| `HostKind`, `hostFor`, `HostAdapter`, `DATABASE_ID`; the name `erp_db_<id>` of host `local` | packages/db/src/hosts/ |
| `DATABASE_ROLES`; the `connect` privilege it gives | packages/db/src/hosts/roles.ts |
| `neonClient`, `neonPages`, `neonUntil` | packages/db/src/hosts/neon-api.ts, `@erp/db/neon-api` |
| `migrationTargets`, `registryEnv`, `migratorDatabaseIds`; kind `restore` in the targets | packages/db/src/migrate-targets.ts |
| `MOVE_POLICIES`, `catalogTables`, `CopySide`, `readTenant`, `writeTenant`, `copyTable`, `copyTenant`, `CopyProgress`, `verifyTable`, `verifyAndRepair`, `emptyTenant`, `openCopySide`, `scratchMulti`, `tenantSums` | packages/db/src/copy/, packages/db/test/copy/kit.ts; how a table is named to `copyTable` (name or `CatalogTable`), and how the engine finds the columns |
| `platform.tenant_moves` (`from_database_id`, `switched_at`), `hasOpenMove` | platform `3030`, lifecycle/delete.ts |
| `platform.tenant_operations` (`kind`, `state`), the `check` phase, `progress.waiting`, `hasOpenRestoreRun`, `deleteTenant` | platform `1130`, packages/server-admin/src/lifecycle/delete.ts |
| `exportSourceFor`, `exportProjectIdFor`, `NeonSource.closeRun` (and whether `RestoreSource` has it), `RestoreSource.window()`, `RestoreSourceOpenInput.at?` | packages/server-admin/src/lifecycle/branch.ts, restore/{source,neon}.ts |
| `neonSource` options `projectIdFor`, `projectIds`; the source's use of `@erp/db/neon-api` | packages/server-admin/src/restore/neon.ts |
| `tools/neon-mock/server.mjs`: one file from two tracks; its exports, calls and tests | what is left of TS6B's and T11F's version |
| `encodeCursor`, `decodeCursor`; `databases.read`; the staff routers `databases`, `moves` | packages/server-admin/src/procedures/, packages/api-contract-admin/src/ |
| the lists of `platform.databases` that TS6ES09 names, and new ones | `git grep -n "platform.databases" -- packages tools` |
| the entries of packages/permissions/test/contract/system-importers.allow.json, the same list and the number in the title of `system-importers.test.ts` beside it, and the number in permissions §6.2 | all equal; TS6ES08 adds one to each |
| the last paragraph number of section 6 of docs/contracts/records.md; the two paragraphs numbered 6.13 | 6.15 ("Computed values written by the system"), so TS6ES03 adds 6.16; the second 6.13 is "History" |
| suites `copy`, `hosts`, `test:legacy`; both totals of tools/accept/suites.json, and the core entries TS6ES11a names with timeout and last measured seconds | ids as in TS6ES12; the numbers of TS6ES11a brought up to date |
| `meta.online_steps` | in the platform database only; `updated_at` set when a step is `done` (packages/db/src/online.ts) |

Answer with: the first line about `tenant.erasures`; one table of brief, line, name as written, the right name with file and
line, only for what differs; then the count of names checked. No advice, no other findings.
