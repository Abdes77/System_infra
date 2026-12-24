# TS6AS04a · Registry lookups (registry.ts) and the shared URL scrubbing

## Outcome

The process can find the URL of any registered tenant database for its own role: from the
environment when that names the id, else from the role's own sealed credential in the registry.
`packages/db/src/registry.ts` (design part 30, 2.2, 2.3, 4.1):

- `listDatabases(opts?: { role?, env? }): Promise<DatabaseEntry[]>` from
  `platformApi(role, env).databases_list()`, cached 60 s per platform URL and role;
- `databaseUrl(databaseId, role, env?): Promise<string>`: the URL of `loadDbEnv(role, env)` when it
  names the id (the environment wins), else `database_endpoint` as that role, opened with
  `openSecret(sealed, credentialAad(id, role), loadSecretKeys(env))`, cached 5 min per platform
  URL, id and role; else `UnknownDatabaseError` (in contract.ts; its message names the id only);
  a seam to drop one cached credential (`forgetCredential(id, role, env)`) for TS6AS04b's 28P01
  refetch;
- `tenantDatabaseIds(opts?: { kinds?, states?, region?, role?, env? }): Promise<string[]>`:
  default kinds `shared`, `dedicated`, states `active`, `draining`; the environment's own ids are
  always included; it warms the credential cache of `role` for the listed ids; an id with neither
  an environment URL nor a credential of the role is left out with **one** log line
  `db.registry_skipped {"ids":[…],"role":"…"}` (ids and role only), never a throw;
- the role `dispatch` has no platform connection (tenancy §1.8): for it the registry is the
  environment only and no platform call is made;
- caches have an injected clock or a reset seam for tests (no sleeps).

**Exports** (tenancy §4.1 keeps `getTenantDb` the only export that reaches tenant data):
`@erp/db` (index.ts) exports `listDatabases`, `tenantDatabaseIds`, `UnknownDatabaseError` and the
registry types; `databaseUrl` and the seams stay internal (tools import them by relative path, as
tools/db/storage.mjs does). If track T06A has merged a `tenantDatabaseIds()` of its own, keep its
name and callers and replace its body (design 10.3).

**Scrubbing, once.** Two copies exist: `scrubbed` in packages/db/src/snapshot.ts (removes the URL
and its password from message and stack) and the `URL_CREDENTIALS` pattern of
packages/server/src/adapters/scrub.ts. Put the URL-credential pattern and the error scrubbing in
one module of packages/db (exported from `@erp/db` for the pattern), make snapshot.ts and
registry.ts use it and scrub.ts import the pattern from `@erp/db`; their behaviour and tests stay
as they are. No URL or password ever reaches an error message, a log line or a return value other
than `databaseUrl`'s.

`packages/db/src/tenant-db.ts` is not touched in this step (pools: TS6AS04b). Builder rule 14 of
autobuild/RULES.md: nothing generic here beyond a cache (`Map`); no package, no search.

## Read

- docs/design/part-30.md 2.2 (who reads what), 2.3, 4.1, 10.3
- packages/db/src/env.ts, packages/db/src/platform-api.ts lines 55-75, packages/db/src/seal.ts (TS6AS03), packages/db/src/contract.ts (`DatabaseEntry`, errors), packages/db/src/index.ts
- packages/db/src/snapshot.ts lines 180-200, packages/server/src/adapters/scrub.ts and its test (grep `scrubSecrets` under packages/server/test)
- packages/db/src/testing.ts `createFromScratchTemplate`, packages/server-admin/test/staff-roles/scratch.ts
- docs/HOWTO.md "Write a test that runs beside the whole suite"

## Owns

- packages/db/src/registry.ts (new), the scrubbing module (new), packages/db/src/snapshot.ts (import only), packages/server/src/adapters/scrub.ts (import only)
- packages/db/src/contract.ts (`UnknownDatabaseError`), packages/db/src/index.ts
- packages/db/test/registry/registry.test.ts (new)

## Do not change

- packages/db/src/tenant-db.ts, packages/db/test/contract/**, packages/db/test/registry/seal.test.ts, packages/db/migrations/**

## Tests (registry.test.ts; fast)

Every case that writes registry rows does it in **one platform database of its own** for the file,
copied from the scratch template in `beforeAll` and dropped in `afterAll`, with an `env` whose
platform URLs point at it; never new rows in the shared test platform database (other files place
tenants there, and TS6AS06's checks would refuse ad-hoc ids). Keys and passwords are built at run
time (`randomBytes`); `ts6a-checks nosecret` accepts in a committed URL only the local passwords
(`erp_<role>_local`, `local_superuser_pw`) and placeholders (`<…>`, `${…}`, `***`, `password`,
`pass`, `secret`, `pw`, `x…`, `marker…`). Cases: the environment wins over a sealed row; sealed
only (no `_<ID>` variable) gives the URL for client, admin and migrator; another role's row is never
used; unknown id: `UnknownDatabaseError`; `tenantDatabaseIds` filters by kind, state and region,
always holds the environment's ids, and leaves out an id without URL or credential with one
`db.registry_skipped` line (also on the test target's own platform database, read only); `dispatch`
makes no platform call; caches expire by the injected clock; no message of any failure holds the
URL or the password. Report the file's wall time.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/db/test/registry packages/db/test/snapshot.test.ts` passes, plus the scrub test of packages/server (the narrowest run; the gate runs `pnpm verify`)
- `git diff --quiet HEAD -- packages/db/src/tenant-db.ts` (tenant-db.ts untouched)
- `node autobuild/steps/ts6a-checks.mjs nosecret` exits 0

## Out of scope

Pools, eviction, `openTenantPool` and the 28P01 refetch (TS6AS04b); target `multi` (TS6AS05a); the
hosting call (TS6AS06).

## Review (independent, Opus at high; owed a Fable second look)

Check: a role only ever opens its own credential; the environment wins; caches keyed by platform
URL, id and role; `dispatch` never reaches the platform; no URL or password in any message or log
line; the exports keep `getTenantDb` the only way to tenant data. A duplicate of existing code is
a MUST finding (the URL-credential pattern and the scrubbing must exist once).
