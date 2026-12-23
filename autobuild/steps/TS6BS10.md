# TS6BS10 · `createDatabase` and `removeDatabase`

**Needs TS6A in main and main merged into this branch.** If `packages/db/src/registry.ts` is absent, stop:
write `STATUS: BLOCKED` with that one reason and change nothing (`node autobuild/steps/ts6b-checks.mjs ready`
says it). Names below were read on TS6A's branch before it was merged; where the merged code differs, the
code wins and the difference goes under "Deviations".

## Outcome

`packages/db/src/create.ts` takes a database from nothing to `active` in the seven stages of design 2.10, and can be stopped after any stage and started again with the same id: it ends `active` with one set of roles and one set of credentials (Q30.28). It also removes a
retired database that serves nobody. TS6BS11 puts the command line on it.

## Read

- packages/db/src/hosts/roles.ts, index.ts, local.ts, neon.ts (headers and exports); packages/db/src/role-safety.ts (`assertSafeDbRoleAt`)
- autobuild/reports/TS6BS01.md and TS6BS02.md, "For the later steps", and the notes of their reviews
- packages/db/src/registry-write.ts, packages/db/src/registry.ts (`environmentUrl`, `forgetCredential`), packages/db/src/seal.ts; packages/db/src/migrate.ts (`migrate({ databaseId })`, `withAdvisoryLock`, `connect`, `readDatabaseIdentity`)
- packages/db/migrations/tenant/3001_hosting.sql; packages/db/migrations/platform/3000_database_registry.sql and 3002; packages/db/test/registry/scratch.ts; tools/neon-mock/server.mjs (header)

## Owns

- packages/db/src/create.ts, packages/db/test/hosts/create.slow.test.ts, packages/db/test/hosts/remove.slow.test.ts (new); packages/db/test/write-path/exports.test.ts (own line); docs/DECISIONS.md (new lines at the end)

## Interfaces

```ts
export type CreateStage = 'registered' | 'host' | 'roles' | 'credentials' | 'migrated' | 'safe' | 'active';
createDatabase(opts: { id: string; kind: 'shared' | 'dedicated'; region: string; host: HostKind; note?: string; env?: Env; ownerUrl?: string },
  deps?: { hostFor?: typeof hostFor; onStage?(stage: CreateStage): void | Promise<void>; log?(line: string): void;
    /** Tests only: `isLoopback` may be replaced only together with `roles` of scratch names (refused otherwise). */
    roles?: readonly DatabaseRole[]; isLoopback?(host: string): boolean }): Promise<{ id: string; already: boolean; skippedRoles: string[] }>;
removeDatabase(opts: { id: string; confirm: string; env?: Env }, deps?): Promise<{ id: string; hostRemoved: boolean }>;
export class CreateDatabaseError extends Error   // fixed sentences
```

`env` is what `registryEnv` (TS6BS07) answers, so the keys come from the caller's environment also with `--target`. Before stage 1, refuse without a trace: an id outside `DATABASE_ID`, `platform`, an id the environment names (its URL would win over the credential), no `DATABASE_SECRET_KEYS`, a region the host refuses, and for `postgres` with an owner URL: a server already in use (stage 3, the look at host and port), since that URL is known from the start. The whole run holds the advisory lock `erp:db-create:<id>` on the platform database.
1. `registered`: the row in state `preparing`, `accepts_new` false, through `addDatabase`; an existing `preparing` row with the same kind, region and host is taken up, another is refused. `active`: answer `already: true` and change nothing. `draining`, `disabled`, `retired`: refused (ids are never used twice).
2. `host`: `hostFor(host).create(…)`; `saveRef` writes `provider_ref` at once.
3. `roles`: the server is PostgreSQL 16 or later; **one server per database**: before any role or password is touched, a server that is not loopback is refused when an environment URL (platform or tenant, migrator role) or the opened migrator credential of another registry row has the same host and port, or when
   `ensureDatabaseRoles` answers `server_in_use`: roles belong to the server, so new passwords would take the first database offline. A credential of another row that does not open is left to the second check. That late `server_in_use` leaves the `preparing` row and its reference; nothing on the server was changed. For the host `postgres` the first look is made before stage 1. Then `ensureDatabaseRoles` as the owner. Per role: a stored credential that opens keeps its password (role exists: `null`; role gone: that password again); without one, `newRolePassword()`. So a run stopped between stages 3 and 4 sets new passwords and nothing is lost. `password` is called once per role before the transaction, also for a role that ends in `skipped`: a credential is stored only for the names in `created` and `passwordSet` (and, on a loopback server, `kept`).
4. `credentials`: per role a URL with its password, the database name and TLS parameters of the owner URL, on the pooler host for `connection: 'pooled'` where the host has one, else the direct host; stored with `setCredential` in one transaction; `forgetCredential` for this process. An optional role that was skipped gets none and is returned in `skippedRoles`.
5. `migrated`: `migrate({ env, databaseId: id })` (it writes `hosting.settings.database_id` and the versions row). 6. `safe`: `assertSafeDbRoleAt('client', …)` and `('admin', …)` with the stored URLs, and `readDatabaseIdentity` answers this id with nothing pending.
7. `active`: `setDatabase` with state `active`. `accepts_new` stays **false** for both kinds, unlike design 2.10: until track TS6C, the job queue, the feed's expiry and the nightly copy reach only the databases of the environment, so a tenant placed there would get no invitation email and no copy. An operator opens it by hand (TS6BS11 prints the line).
A later run that finds every credential stored needs no owner URL for stages 5 to 7.

**A loopback server is the shared local server.** When the owner URL's host is `localhost`, `127.0.0.1` or `::1` (hosts `local`, and `neon` against the stand-in; also `postgres` in a test), the roles exist already with the passwords of `localDbEnv` and every other test uses them: `ensureDatabaseRoles` gets `null` for all, the
credentials carry the local passwords (read from `localDbEnv('dev')`), and no password is ever set there. A required role that is missing is refused with "run pnpm db:setup".

`removeDatabase` (rows of any kind, `restore` included): `confirm` must equal `id`; the row must be `retired`; no `platform.tenants` row names it. If the row's `provider_ref` holds the mark `removing: 'true'`, the looks at the database below are skipped and it goes on with the drop. Otherwise it proves that it looks at the database it will drop: the database reached as the migrator (`databaseUrl(id, 'migrator', env)`: the environment's URL where it names the id, else the stored credential) must say it is this id (`readDatabaseIdentity(...).databaseId === id`), since an operator
can edit a credential and a `provider_ref`. Every row of `hosting.tenants` there must be `moved`, or one of exactly two cases, which Q30.28 left impossible to remove:
- `active`, when that tenant id has no row in `platform.tenants` any more **and** no row left in any table of schema `tenant` there (a deleted customer: the deletion keeps the hosting row). Count per table, from the catalog, with `app.tenant_id` set to that id;
- `restored`, when the row's kind is `restore` (track TS6E removes its copies with this command).
Any other row refuses, naming the state and the count, never a tenant. That table has forced row-level security, so the migrator **sees no row and would count 0**: read it in one
transaction that runs `alter table hosting.tenants no force row level security`, reads ids and states, and is always rolled back; test that this really sees a row. A database that cannot be reached is refused.

**A creation that broke off** has no such proof, and at Neon it goes on costing money. Two cases, no wider, and both only while `platform.database_versions` has no row for the id and the environment does not name it (a database that was ever migrated is not one of these):
- the row has no migrator credential (stopped before stage 4): nothing of a tenant can be there; `remove` may run for `neon` (with an empty reference it looks the project up by the exact name `erp-<id>`), and for `local` only with a reference: without one its `create` made nothing it kept, or refused
  another owner's `erp_db_<id>` (`mismatch`), which `remove` would drop. Then nothing is dropped and `hostRemoved` is false;
- it has one, the database answers, its own id is null, **and** neither schema `tenant` nor schema `hosting` exists there (stopped before stage 5). With one of them there, removal is refused: the creation is finished first.

Once every look has passed, `removing: 'true'` is written into `provider_ref` and committed **before** the host is called, so a run that stops after the drop, or loses the host's answer, is finished by the next one: the database is gone by then and could not be looked at again (an adapter takes "gone already" as done; the mark is
taken out of the reference it gets). Then `remove` at the host
(`not_removable` for `postgres`: `hostRemoved: false`, the operator removes it there), then its rows in `platform.database_credentials` and `platform.database_versions` are deleted and `provider_ref` is emptied; the registry row stays `retired`. Every part can run twice.

- Roles belong to the local server, not to one database, and every test of the run connects with them: never
  create, alter or drop an `erp_*` role on it. Tests that make roles use scratch names (below).
- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table", as track T11A did), so
  `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a
  fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.

A creation that fails is never cleaned up by a call of `remove`: the host `local` drops `erp_db_<id>` whoever owns it, so after a `mismatch` it would drop another owner's database. The row and what exists stay for the next run or for `removeDatabase`.

## Tests (both files slow; scratch platform database per file; host databases dropped in `afterAll`; ids `ts6b<hex>`)

`create.slow.test.ts`: `local` and `neon` (stand-in) reach `active` with `accepts_new` false; stopped by a throwing `onStage` and started again, `local` after each of the seven stages, `neon` after `registered` and `host` (the later stages do not differ by host): one row, one credential per role, one host database, connects as client and admin; two runs at once with one id; every refusal before stage 1 leaves no row, a late `server_in_use` the `preparing` row; credential URLs per role with an injected host that has a pooler (`dispatch` direct); a second database on one server refused before a password changed, once by host and port and once by `server_in_use` (injected host with `isLoopback` false and a scratch `roles` list, never the `erp_*` list); `isLoopback` without `roles` refused; a `mismatch` of the host leaves the other owner's database alone; the keys taken from the caller's environment with a target; `already`;
the `erp_*` passwords of the local server are unchanged (the test's own logins still work). `remove.slow.test.ts`: each refusal (state, tenant row, `incoming`, `read_only`, `active` with a platform row, `active` of a deleted tenant with one row left in schema `tenant`, `restored` in a database of another kind, wrong confirm, unreachable, a credential that points at another database: nothing dropped), success twice with a `moved` row, with a deleted tenant's `active` row, and with `restored` in kind `restore`; the table is forced again after every way out; a run that stops between the drop and the deletion of the rows is finished by the next; a creation stopped at `registered`, at `host` and at `credentials`, set `disabled` and then `retired`, is removed (host database gone), one stopped in stage 5 with schema `tenant` there is refused, one that ended in a `mismatch` leaves the other owner's database alone, and a row without a credential that the environment names, or that has a versions row, is refused.

## Done when

- `node autobuild/steps/ts6b-checks.mjs ready` prints ok
- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with
  its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/create.slow.test.ts:20 packages/db/test/hosts/remove.slow.test.ts:21 packages/db/test/hosts/roles.slow.test.ts` prints ok
- docs/DECISIONS.md has lines `- TS6BS10: …` for the loopback rule, one server per database, the rolled-back `no force` read, `accepts_new` false for both kinds (deviates from design 2.10; until TS6C), the two removable cases (extends Q30.28), the identity check before a drop, the removal of a creation that broke off (extends Q30.28), the mark `removing`, and the kept `retired` row

## Out of scope

The command line (TS6BS11), the privilege comparison (TS6BS12). No export from `index.ts`. Rule 14: no search.
