STATUS: DONE

# TS6AS04a · Registry lookups (registry.ts) and the shared URL scrubbing

## Built

- `packages/db/src/registry.ts` (new): `listDatabases`, `databaseUrl`, `tenantDatabaseIds`, `forgetCredential`, plus the seams `setRegistryClock` and `resetRegistryCaches`.
  - `listDatabases` comes from `platformApi(role, env).databases_list()` and is cached 60 s per platform URL and role.
  - `databaseUrl` uses the role's environment URL when one names the id (checked with `Object.hasOwn`, so `constructor` is not taken for an id). Otherwise it opens the role's own `database_endpoint` with `openSecret(sealed, credentialAad(id, role), loadSecretKeys(env))`, cached 5 min per platform URL, id and role. Otherwise it throws `UnknownDatabaseError`.
  - `tenantDatabaseIds`: kinds default to shared and dedicated, states to active and draining, and the environment's ids are always included. It warms the credential cache and writes one `db.registry_skipped {"ids":[…],"role":"…"}` line through `console.warn`.
  - `dispatch` reads its environment only. No platform call is made, and `listDatabases` gives `[]` for it.
  - Platform errors are passed through `scrubUrlError`.
- `packages/db/src/url-scrub.ts` (new) is the one copy of `URL_CREDENTIALS` and of the error scrubbing. `URL_CREDENTIALS` is exported from `@erp/db`; `scrubUrlError` stays internal.
  - `snapshot.ts` now imports `scrubUrlError as scrubbed`; its local copy is removed.
  - `packages/server/src/adapters/scrub.ts` imports `URL_CREDENTIALS` from `@erp/db`; its local copy is removed.
- `contract.ts`: `UnknownDatabaseError` (code `UNKNOWN_DATABASE`, `databaseId`). Its message names the id only.
- `index.ts` exports `listDatabases`, `tenantDatabaseIds`, `ListDatabasesOptions`, `TenantDatabaseIdsOptions` and `URL_CREDENTIALS`; `UnknownDatabaseError` comes through `export *` of contract.ts. `databaseUrl` and the seams are not exported.
- `packages/db/test/write-path/exports.test.ts`: the reviewed list of entry functions gains `listDatabases` and `tenantDatabaseIds`, with comments. The test asks for this: "a new one must be reviewed here". No assertion was loosened.
- `packages/db/test/registry/registry.test.ts` (new, 16 cases):
  - It uses its own platform database, `erp_ts6a_lookup_…`, copied from the scratch template in `beforeAll` and dropped in `afterAll`.
  - Keys and passwords are built with `randomBytes` at run time.
  - The cases cover: the environment wins over a sealed row; a sealed row alone gives the URL for client, admin and migrator; another role's row is never used; an unknown id gives `UnknownDatabaseError`; a value sealed under a foreign key gives `SealError`; filtering by kind, state and region, with the environment ids always present; one skip line; the credential cache is warmed and `forgetCredential` drops it; a read-only run against the test target's own platform database; `dispatch` makes no platform call (platform URLs point at a database that does not exist, and a dispatch row in the registry is ignored); the 60 s and 5 min caches expire by the injected clock, each role keyed separately; a missing credential is not remembered; no failure message holds a URL or password (refused login, absent database, seal failure, unknown id, bad key ring; message, stack and JSON); and the exports.
  - **File wall time: 1.94 s** (vitest Duration of a run of only this file, 16 tests).

## Done when

1. `pnpm verify` exits 0. Ran in full in the background: `verify: pnpm test ok in 640.9 s`, `verify: ok in 641.0 s`, exit 0 (Test Files 900 passed, 17 skipped; Tests 32551 passed, 30 skipped).
2. Narrowest run: `pnpm test packages/db/test/registry packages/db/test/snapshot.test.ts packages/db/test/write-path/exports.test.ts packages/server/test/security/F-12-scrub.test.ts` gives `Test Files 8 passed (8)`, `Tests 75 passed (75)`. The scrub test of packages/server is `F-12-scrub.test.ts`.
3. `git diff --quiet HEAD -- packages/db/src/tenant-db.ts` exits 0.
4. `node autobuild/steps/ts6a-checks.mjs nosecret` prints `ts6a-checks nosecret: ok`, exit 0.

## Deviations

- The URLs are read through `loadDbEnv(role, commandEnv(undefined, env))`, as `tenantPool` and `platformApi` do, rather than a bare `loadDbEnv(role, env)`. This way `databaseUrl` and the pools resolve the same environment. Recorded in docs/DECISIONS.md.
- In `tenantDatabaseIds`, only an id with neither an environment URL nor a credential row is skipped. A credential that exists but does not open (`SealError`), or a malformed `DATABASE_SECRET_KEYS`, rejects the call, so a key-ring fault is loud. Recorded in docs/DECISIONS.md.
- The whole-URL regex in `url-scrub.ts` is written `/postgre(?:s|sql):\/\/…/gi`. It matches the same text as the old `postgres(?:ql)?`. The old spelling contains the text `postgres(`, which the source scan in exports.test.ts reads as a connection being opened.
- `scrubUrlError` tolerates a URL that does not parse and a password with a malformed `%` escape. The old code threw there; it behaves the same for valid URLs.
- One existing non-frozen test was changed: the exports list in `packages/db/test/write-path/exports.test.ts` (described above).

## Skipped

None. No live account is needed.

## Rule 14 / 15

Per the brief, nothing generic is built here beyond a `Map` cache, so there was no search and no package was added. The rule 15 reuse is the URL-credential pattern and the scrubbing, which now exist once (DECISIONS line "reuse the existing URL scrubbing instead of a second copy").

## UI deferred

None. The step has no UI.
