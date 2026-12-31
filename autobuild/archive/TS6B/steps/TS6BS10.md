# TS6BS10 · `createDatabase`

**Where this step stands.** `main` (b97228fce, with TS6A, TS7A, TS10A and T12G) and track T11F are merged into this branch, and TS6BS01, 02, 06, 07 and 08 are built; files, names and signatures below were checked in this checkout at a909c34c5 (23 December 2026). Where the code differs all the same, the code wins and the difference goes under "Deviations".

## Outcome

`packages/db/src/create.ts` takes a database from nothing to `active` in the seven stages of design 2.10, and can be stopped after any stage and started again with the same id: it ends `active` with one set of roles and one set of credentials (Q30.28). All three hosts, `local`, `postgres` and `neon` (against the stand-in), go through it. TS6BS10a removes a database again; TS6BS11 puts the command line on both.

## Read

- packages/db/src/hosts/roles.ts, index.ts, local.ts, postgres.ts, neon.ts (headers and exports); packages/db/src/role-safety.ts (`assertSafeDbRoleAt`)
- autobuild/reports/TS6BS01.md and TS6BS02.md, "For the later steps", and the notes of their reviews; the same part of TS6BS06.md and TS6BS07.md; tools/neon-mock/server.mjs (its header)
- packages/db/src/registry-write.ts, packages/db/src/registry.ts (`environmentUrl`, `forgetCredential`), packages/db/src/seal.ts (`loadSecretKeys`); packages/db/src/migrate.ts (`migrate({ databaseId })`, `withAdvisoryLock`, `connect`, `readDatabaseIdentity`); packages/db/src/env.ts (`localDbEnv`)
- packages/db/src/migrate.ts (`standbyRefusal`), tools/standby/migrate.mjs lines 1 to 60; packages/db/migrations/platform/3100_standby.sql
- packages/db/migrations/tenant/3001_hosting.sql; packages/db/migrations/platform/3000_database_registry.sql and 3002_database_placement.sql (the guards); packages/db/test/registry/scratch.ts; packages/db/test/migrate/databases.ts (helpers)

## Owns

- packages/db/src/create.ts, packages/db/test/hosts/create.slow.test.ts, packages/db/test/hosts/support.ts (new: the shared helpers, see "Tests"); packages/db/test/write-path/exports.test.ts (own line); docs/DECISIONS.md (new lines at the end)

## Interfaces

```ts
export type CreateStage = 'registered' | 'host' | 'roles' | 'credentials' | 'migrated' | 'safe' | 'active';
createDatabase(opts: { id: string; kind: 'shared' | 'dedicated'; region: string; host: HostKind; note?: string; env?: Env; ownerUrl?: string },
  deps?: { hostFor?: typeof hostFor; onStage?(stage: CreateStage): void | Promise<void>; log?(line: string): void;
    /** Tests only: `isLoopback` may be replaced only together with `roles` of scratch names (refused otherwise). */
    roles?: readonly DatabaseRole[]; isLoopback?(host: string): boolean }): Promise<{ id: string; already: boolean; skippedRoles: string[] }>;
export class CreateDatabaseError extends Error   // fixed sentences
```

`env` is what `registryEnv` (TS6BS07) answers, so the keys come from the caller's environment also with `--target`. Before stage 1, refuse without a trace: an id outside `DATABASE_ID`, `platform`, an id the environment names (its URL would win over the credential), no `DATABASE_SECRET_KEYS`, a region the host refuses (`checkRegion`; at Neon every one but `eu`), for `neon` no `NEON_API_KEY`, for `postgres` with an owner URL: a server already in use (stage 3, the look at host and port), since that URL is known from the start; and a configured standby (below). The whole run holds the advisory lock `erp:db-create:<id>` on the platform database.
1. `registered`: the row in state `preparing`, `accepts_new` false, through `addDatabase`; an existing `preparing` row with the same kind, region and host is taken up, another is refused. `active`: answer `already: true` and change nothing. `draining`, `disabled`, `retired`: refused (ids are never used twice).
2. `host`: `hostFor(host).create(…)`; `saveRef` writes `provider_ref` at once.
3. `roles`: the server is PostgreSQL 16 or later; **one server per database**: before any role or password is touched, a server that is not loopback is refused when an environment URL (platform or tenant, migrator role) or the opened migrator credential of another registry row has the same host and port, or when
   `ensureDatabaseRoles` answers `server_in_use`: roles belong to the server, so new passwords would take the first database offline. A credential of another row that does not open is left to the second check. That late `server_in_use` leaves the `preparing` row and its reference; nothing on the server was changed. For the host `postgres` the first look is made before stage 1. Then `ensureDatabaseRoles` as the owner. Per role: a stored credential that opens keeps its password (role exists: `null`; role gone: that password again); without one, `newRolePassword()`. So a run stopped between stages 3 and 4 sets new passwords and nothing is lost. `password` is called once per role before the transaction, also for a role that ends in `skipped`: a credential is stored only for the names in `created` and `passwordSet` (and, on a loopback server, `kept`).
4. `credentials`: per role a URL with its password, the database name and TLS parameters of the owner URL, on the pooler host for `connection: 'pooled'` where the host has one, else the direct host; stored with `setCredential` in one transaction; `forgetCredential(id, role, env)` for this process. An optional role that was skipped gets none and is returned in `skippedRoles`.
5. `migrated`: `migrate({ env, databaseId: id })` (it writes `hosting.settings.database_id` and the versions row). **It resolves also when the database failed**: look at `result.failed` and stop there with its fixed sentence (TS6BS07). It does not migrate the platform: a platform database without migration 3010 is refused before stage 1 ("run pnpm db:migrate first"). 6. `safe`: `assertSafeDbRoleAt('client', …)` and `('admin', …)` with the stored URLs, and `readDatabaseIdentity` answers this id with nothing pending.
7. `active`: `setDatabase` with state `active` (its gate looks at the migrations, the own id and the two roles once more: TS6BS06, finding TS6A-F1; it also asks that the credential of `client` logs in as `erp_client` and that of `admin` as `erp_admin`, so a run with scratch roles never gets past it). `accepts_new` stays **false** for both kinds, unlike design 2.10: until track TS6C, the job queue, the feed's expiry and the nightly copy reach only the databases of the environment, so a tenant placed there would get no invitation email and no copy. An operator opens it by hand (TS6BS11 prints the line).
A later run that finds every credential stored needs no owner URL for stages 5 to 7.

**A loopback server is the shared local server.** When the owner URL's host is in `LOOPBACK_HOSTS` (host `local`; `neon` against the stand-in; `postgres` in a test; never a `.neon.tech` host), the roles exist already with the passwords of `localDbEnv` and every other test uses them: `ensureDatabaseRoles` gets `null` for all, the
credentials carry the local passwords (read from `localDbEnv('dev')`), and no password is ever set there. A required role that is missing is refused with "run pnpm db:setup".

**A standby (track TS7A).** `pnpm standby:migrate --all`, which job `migrate` of the CI runs, refuses every release while `STANDBY_URLS` is set and the registry holds a database the environment does not name, and a created database is one from stage 4 on. Until track TS7C gives it a standby of its own, creation does not lead there without a word:
- `env.STANDBY_URLS` not empty (`standbyRefusal` of migrate.ts tells it): refused before stage 1, a run that would resume too, with the fixed sentence "a standby is configured (STANDBY_URLS): a database without a standby of its own would stop every release until track TS7C; docs/RUNBOOK.md, \"Create a dedicated database\"". An id that is `active` already still answers `already`.
- That list is a secret of GitHub and is often not set on the operator's machine. So before stage 1 the platform database is asked too: `standby.state.role` is `primary` (guarded by `to_regclass('standby.state')`, as tools/standby/seeds.mjs does). Then the run goes on and `deps.log` first gets one line: "the platform database is the primary of a standby: if the GitHub secret STANDBY_URLS is set, every release stops once this database exists, until track TS7C; docs/RUNBOOK.md, …". It is no refusal, because after a switch-over the mark stays `primary` although no standby is left, and nothing takes it away.

**Neon.** `client` and `admin` get `HostDatabase.poolerHost`, `migrator`, `dispatch` and `backup` the direct host, each with the TLS parameters of the owner URL (`sslmode=verify-full` at Neon). Against the stand-in both hosts are the loopback host, so the difference is proven with an injected `hostFor` that answers Neon-shaped hosts.
A failure at Neon after the project was made (a 5xx, a timeout) leaves the `preparing` row with its reference, and the next run goes on with the same project: at no point are there two. The key and the API's address reach the adapter through `env` only.

- Roles belong to the local server, not to one database, and every test of the run connects with them: never create, alter or drop an `erp_*` role on it. Tests that make roles use scratch names (`ts6b_…`, as packages/db/test/hosts/roles.slow.test.ts).
- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"), so `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- No test of this step calls `migrate()` on a shared test database (`erp_test`, the databases of `split`) or runs the dated parts there: migrate.test.ts and extra.test.ts already collide on `erp_test` now and then (autobuild/FINDINGS.md, TS6B-F2). packages/db/test/migrate/databases.ts (TS6BS07) makes, registers and drops databases of your own.
- `createScratch(prefix)` of packages/db/test/registry/scratch.ts gives a file a platform database of its own that is also its tenant database `main`; `envFor(name)` gives its variables, `dropScratch(name)` drops it. It accepts only prefixes `erp_ts6a_<letters>_`: take one of your own (such as `erp_ts6a_create_`) and do not change the helper.

A creation that fails is never cleaned up by a call of `remove`: the host `local` drops `erp_db_<id>` whoever owns it, so after a `mismatch` it would drop another owner's database. The row and what exists stay for the next run or for `removeDatabase` (TS6BS10a).

## Tests

`support.ts` holds what TS6BS10a, TS6BS11 and TS6BS12 use too: ids `ts6b_<unix seconds>_<hex>`, a scratch platform database per file with its variables and a key ring, one stand-in per file (`startNeonMock({ port: 0, apiKey: … })`), dropping the host databases `erp_db_ts6b_…` of the file in `afterAll` and those older than an hour when it starts, an injected host with a pooler.
`create.slow.test.ts`: `local` reaches `active` with `accepts_new` false; stopped by a throwing `onStage` after each of the seven stages and started again: one row, one credential per role, one host database, connects as client and admin; `neon` as `shared` and as `dedicated`; stopped after `registered` and after `host` and started again (the later stages do not differ by host): one project; a reference lost between Neon's
answer and the row: the project is adopted, not made twice; a 5xx at the wait, then resumed; `postgres` with the owner URL of a scratch database; two runs at once with one id; every refusal before stage 1 leaves no row (region `ca` and a missing key at Neon without a request made; `STANDBY_URLS` set, on a new id and on one stopped after stage 3); a platform database marked `primary` in `standby.state`: the line is logged before stage 1 and the run ends `active`, a late `server_in_use` the `preparing` row; a migration that fails ends the run at stage 5 with the row still `preparing`; credential
URLs per role with an injected host that has a pooler (`dispatch` direct); a second database on one server refused before a password changed, once by host and port and once by `server_in_use` (injected host with `isLoopback` false and a scratch `roles` list, never the `erp_*` list; both end before stage 4); `isLoopback` without `roles` refused; a `mismatch` of the host leaves the other owner's database alone; the keys
taken from the caller's environment with a target; `already`; the `erp_*` passwords of the local server are unchanged (the test's own logins still work). Afterwards no database `erp_neon_…` of the run is left.

## Done when

- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/create.slow.test.ts:26 packages/db/test/hosts/neon.slow.test.ts packages/db/test/hosts/roles.slow.test.ts packages/db/test/hosts/registry-write.slow.test.ts` prints ok
- docs/DECISIONS.md has lines `- TS6BS10: …` for the loopback rule, one server per database, a configured standby (refused by `STANDBY_URLS`, said by the mark; until TS7C, which brings `--with-standby`), and `accepts_new` false for both kinds (deviates from design 2.10; until TS6C)

## Out of scope

Removal (TS6BS10a), the command line (TS6BS11), the privilege comparison (TS6BS12), new calls to Neon (a defect in the adapter is repaired only if a case shows it, and named in the report). A standby for the new database (track TS7C). No export from `index.ts`. Rule 14: no search.

## For the reviewer

Can a run, stopped anywhere or run twice at once, end with two projects, with a project nobody knows, or with a password set on a server that is not this database's?
