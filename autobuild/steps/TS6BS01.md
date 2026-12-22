# TS6BS01 · The login roles of a tenant database, made by SQL

**Built before track TS6A is merged.** This branch is current `main` without TS6A's code. Import nothing
that is not on this branch (no `registry.ts`, `seal.ts`, `url-scrub.ts`), and change none of TS6A's files:
`packages/db/src/{index,contract,env,migrate,tenant-db,snapshot,storage,testing,platform-api}.ts`, the root
`package.json`, `.env.example`, `tools/db/**`, `tools/accept/**`, `packages/i18n/locales/**` and the rest
of the list in `autobuild/steps/ts6b-checks.mjs` (`early` fails otherwise). Reading and importing those
files as they are now is fine. `docs/DECISIONS.md` gets new lines at its end only. One exception, tried and free
of merge conflicts: `packages/db/test/write-path/exports.test.ts` lists the files of `packages/db/src` that open connections
and the package's entry points; add this step's own lines there, each with a comment, and change no other line.

## Outcome

`packages/db/src/hosts/roles.ts` holds `DATABASE_ROLES`, the one list of login roles a tenant database needs,
and `ensureDatabaseRoles`, which brings an empty database's server to that list as the host's **owner role**,
by SQL only, never through a host's API (a role made by Neon's API joins its administrative role). TS6BS10
(`pnpm db:create`) calls it. `role-safety.ts` can check the roles at given URLs, not only at the process's own.
Design 2.10 stage 3: "every role of `DATABASE_ROLES` is created when missing, with a random 32-byte password,
`login nosuperuser nobypassrls nocreaterole nocreatedb noreplication` (except where a role's line says
otherwise, as part 1's backup role); the database is owned by `erp_migrator`."

## Read

- packages/db/src/role-safety.ts, packages/db/src/local-superuser.ts, packages/db/src/migrate.ts (`quoteIdent`, `connect`)
- tools/db/lib.mjs (`roles`, `psql`), tools/db/setup.mjs; docs/contracts/tenancy.md sections 1.1 and 1.8
- docs/RUNBOOK.md around line 732 (the backup role); packages/db/test/role-safety/assert-safe-db-role.test.ts (test style)

## Owns

- packages/db/src/hosts/roles.ts, packages/db/test/hosts/roles.test.ts, packages/db/test/hosts/roles.slow.test.ts (new); docs/DECISIONS.md (new lines at the end)
- packages/db/src/role-safety.ts: one added export, everything else as it is
- packages/db/test/write-path/exports.test.ts: the added line `'hosts/roles.ts'` in the list of files that open a connection

## Interfaces

```ts
export interface DatabaseRole {
  name: string;                     // erp_client
  credential: string;               // client: `role` of platform.database_credentials, ^[a-z]{2,16}$
  connection: 'direct' | 'pooled';  // which host its URL names, where the host has a pooler
  ownsDatabase: boolean;            // erp_migrator only
  bypassRls: boolean;               // erp_backup only
  memberOf: readonly string[];      // [] but erp_backup: ['pg_read_all_data']
  required: boolean;                // false for erp_backup only
}
export const DATABASE_ROLES: readonly DatabaseRole[];
// erp_migrator direct, owns; erp_client, erp_admin pooled; erp_dispatch direct; erp_backup direct, optional
export function newRolePassword(): string;   // randomBytes(32).toString('base64url')
export interface EnsureRolesResult { created: string[]; passwordSet: string[]; kept: string[];
  skipped: { name: string; reason: 'absent' | 'not_permitted' }[] }
export class DatabaseRolesError extends Error { code: 'role_missing' | 'role_unsafe' | 'role_member' | 'server_in_use'
  | 'bad_password' | 'failed'; role?: string; sqlstate?: string }
export function ensureDatabaseRoles(owner: Sql, opts: { database: string; roles?: readonly DatabaseRole[];
  password(role: DatabaseRole): string | null }): Promise<EnsureRolesResult>;
// role-safety.ts: the check of assertSafeDbRole on these URLs; assertSafeDbRole keeps its signature and meaning
export function assertSafeDbRoleAt(kind: 'client' | 'admin', urls: readonly string[]): Promise<void>;
```

Rules of `ensureDatabaseRoles`, all in one transaction, so a run that stops leaves every role or none:
0. Roles belong to the **server**. When the role with `ownsDatabase` exists and owns a database other than `database`
   (`pg_database.datdba`) and `password` answers anything but `null` for any role, it throws `server_in_use` before any
   statement changes something: a new password would lock out the database that is already served there (measured).
1. Missing role, password given: `create role "<n>" login nosuperuser nobypassrls nocreaterole nocreatedb
   noreplication password '<p>'` (`bypassrls` where the line says so), then its `memberOf` grants. Missing,
   `null`: `role_missing`; an optional role is `skipped` (`absent`).
2. Existing role: read `pg_roles` and `pg_auth_members`. A superuser, `createrole`, `createdb`, `replication`, a
   `bypassrls` that differs from its line, or no login: `role_unsafe`. A member of any role beyond `memberOf`:
   `role_member`. Nothing is repaired. Then a given password is set with `alter role "<n>" password '<p>'` and
   nothing else; `null` keeps it.
3. An optional role the owner may not make (SQLSTATE 42501, inside a savepoint) is `skipped` (`not_permitted`).
4. The database is owned by the role with `ownsDatabase` (`alter database`), only if it is not already. When the owner
   role cannot `SET ROLE` to it (`pg_has_role(current_user, <role>, 'SET')` is false), it first runs
   `grant "<role>" to current_user with set true` and revokes that grant again before the commit.

Measured on PostgreSQL 16 with a non-superuser owner (`createrole createdb`), as at Neon and RDS; rely on it: `create role`
with the five `no…` words works; `alter role … nosuperuser`, `… nobypassrls` and `… noreplication` fail with 42501 even
when they change nothing (hence rule 2); `alter database … owner to` fails with "must be able to SET ROLE" without the
grant of rule 4. A role name or password cannot be a bind parameter: names pass `quoteIdent`, a password must match
`^[A-Za-z0-9_-]{8,128}$` (`bad_password`) and is quoted. The password goes as plain text: Neon refuses a hashed one.

- Roles belong to the local server, not to one database, and every test of the run connects with them: never
  create, alter or drop an `erp_*` role on it. Tests that make roles use scratch names (below).
- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table", as track T11A did), so
  `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a
  fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.

`erp_dispatch` gets the direct host, not the pooled one of design 2.10: docs/RUNBOOK.md ("Run the job workers") gives the workers its direct address,
the registry holds one credential per role, and only the workers will read it (track TS6C).

## Tests

`roles.test.ts` (in `pnpm verify`): the list against tools/db/lib.mjs, its flags, a bad password and a bad name, `assertSafeDbRoleAt`.
`roles.slow.test.ts` (the rest): make one scratch owner role `ts6b_<unix seconds>_<hex>_owner` (`login createrole createdb`, not a superuser), a database
of its own, and call `ensureDatabaseRoles` with a `roles` list of scratch names (`ts6b_…_mig`, `…_cli`, `…_bak`): never a
name that starts with `erp_`. Drop all in `afterAll`; drop leftovers of the prefix older than 15 minutes first. Cases:
every role of `roles` in tools/db/lib.mjs is in `DATABASE_ROLES` and its attributes there equal `pg_roles`; the list's
flags; all created from nothing (attributes, no membership, connects with its password, owns the database, the owner is
no longer able to `SET ROLE`); a second run with new passwords sets them and creates nothing; `null` keeps a password; an
unsafe or a member role is refused and nothing changed (transaction); the optional `bypassrls` role is `not_permitted`
for this owner and made by a superuser owner; two databases on one server (the second call is `server_in_use`, and the first database's logins still work; with `null` for all it passes); no error text holds a password. `assertSafeDbRoleAt` passes
for the test client and admin URLs and refuses the superuser and the owner.

## Done when

- `pnpm verify` exits 0: one full run to its end (it can take 12 to 23 minutes: start it in the background with
  its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs early` prints ok
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/roles.test.ts:5 packages/db/test/hosts/roles.slow.test.ts:10 packages/db/test/role-safety/assert-safe-db-role.test.ts` prints ok
- docs/DECISIONS.md has lines `- TS6BS01: …` for: plain-text password (Neon), `erp_backup` in the list and optional, nothing repaired on an existing role, one server per database (`server_in_use`), and the direct
  host for `erp_dispatch` (a deviation from design 2.10 stage 4 and Q30.28, with the reason above)

## Out of scope

Creating a database, storing a credential, migrating (TS6BS02, TS6BS05, TS6BS10). Exporting anything from `packages/db/src/index.ts`
(it stays internal owner code). Rule 14: platform-specific, no search.
