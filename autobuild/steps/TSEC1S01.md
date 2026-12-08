# TSEC1S01 · The attack as a test: definer functions ignore the caller's temporary types

## Outcome

The isolation suite (K1) holds a case that makes the attack of `autobuild/SPEC.md` ("The
finding") and fails today, because the hole is open. TSEC1S02 closes the hole and may not
change the case, so it must be right now: red on the hole, green once the search paths end with
`pg_temp`. No migration or product code changes here, and `pnpm verify` is not run for this
step (the new case fails until TSEC1S02). Three pieces:

1. **`withTempObjects(role, target, fn)` in `packages/db/src/testing.ts`** (one new export and
   its types). It runs `fn(conn)` as `erp_<role>` (`client`, `admin`, `dispatch`) in a session
   that may create temporary objects whether or not the database grants `TEMP` (TSEC1S04 may
   revoke it from `PUBLIC`), and leaves nothing behind: one connection as `LOCAL_SUPERUSER` to
   the database of `target` (the migrator's URL of that target with user and password replaced,
   as `unsafeDbEnv` does), then `begin`, `grant temporary on database <current database> to
   erp_<role>` (never committed: no other session sees it, and a second such session on that
   database waits for the first to end), `set local session authorization erp_<role>`, `fn`,
   and always `rollback`. `conn.query` is `SqlRunner`'s; `conn.attempt(text, params)` runs one
   statement in a savepoint and resolves to its rows or to the error's SQLSTATE and message,
   so an error does not end the transaction. Its own test,
   `packages/db/test/security/with-temp-objects.test.ts`: `current_user` and `session_user` are
   the role; a temporary table can be created; a table of `platform` is refused with `42501`
   for `client`; afterwards the role holds no `TEMP` it did not hold before and no object
   remains; `attempt` survives an error.
2. **Inputs for definer functions the client cannot call**: a new registry file
   `packages/server/test/isolation-inputs/definer-functions.ts` exporting `definers` (key
   `<schema>.<function>`, value `{ args: PlatformArg[] }`; type `DefinerInputs` in `types.ts`),
   loaded in `packages/server/test/isolation/registry.ts` as `definerInputs` beside
   `platformInputs`. Today: `platform_api.signup_create_staff` (the arguments of
   `signup_create`) and `tenant_fn.purge_tenant` (a fresh `newTenantId()`). Not in `functions`:
   `platform-api.test.ts` requires that export to name client functions only.
3. **The case**, in `packages/server/test/isolation/definer-temp-types.test.ts` (first import
   `./faults.ts`, as the other files of the folder), titled exactly
   `definer functions ignore the caller's temporary types`. The controls are cases of the same
   file with other titles; they pass today.

What the case does, for the platform database and every `tenantDatabases()` target, and for
each of the roles `client` and `admin`:

- Reads from the catalog every `SECURITY DEFINER` function the role may execute (`prosecdef`,
  `has_function_privilege`). Arguments come from `platformInputs` (schema `platform_api`) or
  `definerInputs`; a function without an entry fails the case by name, so a later definer
  function cannot stay out. Ids come from `createWorld(testApp())`.
- Makes each call twice, with the same values, in `withTempObjects` sessions: plain, and after
  planting the shadows. The outcome (SQLSTATE and message, or the number of rows) must be the
  same, and no shadow may have run as another role than the caller.
- Shadows, in two rounds (two sessions), for at least the names `date`, `text`, `uuid`, `jsonb`,
  `numeric`, `int4`, `integer`, `bigint`, `timestamptz`, `boolean`, `interval`, `timestamp`,
  `int8`, `bool`: (a) the spec's form, a temporary type of that name with logging casts from
  `text`, `jsonb`, `uuid`, `numeric`, `int4`, `int8`, `date`, `timestamptz` and `boolean`, as
  T14R's test does; (b) a temporary domain of that name over `pg_catalog.text` whose `CHECK`
  calls the logging function: a string literal (`'[]'::jsonb`) and a plpgsql declaration
  (`v_item jsonb;`) reach a domain where no cast is involved.
- The log must survive a rollback (a call that raises undoes what the shadow wrote in it):
  count with `nextval` of two temporary sequences ("ran as the caller", "ran as another role";
  `USAGE` to `PUBLIC`), and read the second before and after each call to know the function.
- Controls: the bare name is the shadow in this session (`'x'::pg_catalog.text::date` runs the
  logging function as the caller); a shadow run inside a statement that is then rolled back is
  still counted. `numeric`, `integer`, `bigint`, `boolean` and `interval` are grammar keywords
  in PostgreSQL 16: bare, they are always the built-in type, so their shadow is reached only by
  the quoted name. Plant them; control with `date`.
- Calls: the valid one from the registry; then, per argument, `null` and at least three
  malformed or out-of-range values of its type; for `usage_add` also items that pass the shape
  test and fail each conversion (a tenant id that is no UUID, a day that is no date).
- The harness's own SQL names every type with its schema and by its catalog name
  (`$1::pg_catalog.uuid`, `pg_catalog.int4` for the registry's `int`): in this session a bare
  name is the shadow.
- On failure the message lists every function in which a shadow ran as another role
  (`platform_api.usage_add ran the caller's type as erp_migrator`, with the database), and
  every call whose outcome changed.

## Read

- `autobuild/SPEC.md` ("The finding", QSEC1.4); `packages/db/src/testing.ts` (`urlOf`,
  `withConn`, `LOCAL_SUPERUSER`, `unsafeDbEnv`); `packages/db/src/contract.ts` lines 1 to 20
- `packages/server/test/isolation/platform-api.test.ts`, `registry.ts`, `faults.ts` (lines 1
  to 50), `world.ts` (`createWorld`, `World`, `Tenant`)
- `packages/server/test/isolation-inputs/types.ts`, `platform-api.ts`
- `packages/db/migrations/platform/0003_platform_api.sql` (`usage_add`, `tenant_runtime`),
  `packages/db/migrations/tenant/0003_purge_tenant.sql`
- `git show origin/claude/final-build-t14r:packages/db/test/platform/fx-rates.test.ts`, the
  `describe` "the caller's session does not reach into the two functions" (this repository's
  own code; `git fetch origin claude/final-build-t14r` if the ref is missing)

Rule 14 of `autobuild/RULES.md`: reuse what is there (`withConn`, the registry, the world,
T14R's shadow types) before writing new; add no package; say in the report what you reused.

## Owns

- `packages/db/src/testing.ts` (the new helper and its types only),
  `packages/db/test/security/with-temp-objects.test.ts`
- `packages/server/test/isolation/definer-temp-types.test.ts`, `registry.ts` (the new export)
- `packages/server/test/isolation-inputs/definer-functions.ts`, `types.ts` (the new type)

## Do not change

- `packages/db/migrations/**`, `docs/contracts/**`, `packages/*/test/contract/**`,
  `tools/contract-frozen.json` (TSEC1S02's), and every other file of
  `packages/server/test/isolation/` and `isolation-inputs/`.

## Interfaces

- Consumes: `platformInputs`, `createWorld`, `tenantDatabases`, `LOCAL_SUPERUSER`. Provides:
  the case TSEC1S02 must turn green without editing it; `withTempObjects`, for TSEC1S04's test
  and other tracks' tests once `TEMP` is revoked; `definerInputs`.

## Done when

- `pg_ctlcluster 16 main start`, then `pnpm typecheck && pnpm lint && pnpm check` exits 0
- `pnpm test packages/db/test/security/with-temp-objects.test.ts packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-role.test.ts` passes
- `pnpm test:collect packages/server/test/isolation/definer-temp-types.test.ts` exits 0
- `pnpm test:contract packages/server/test/isolation/definer-temp-types.test.ts` fails in
  exactly one case, the one with the exact title; its message names `platform_api.usage_add`
  and `erp_migrator`; every other case of the file passes
- The same file passes against a copy of the test database whose functions end their search
  path with `pg_temp`. The gate runs this; run it yourself with
  `node -e 'console.log(require("./autobuild/plan.json").steps[0].checks[4].cmd)' | sh`.
  It makes `erp_tsec1_scratch` from `erp_test`, runs `alter function …
  set search_path = pg_catalog, platform, pg_temp` on every function that is definer or sets a
  path, runs the file with `K1_FAULT=policy K1_SCRATCH_DATABASE=erp_tsec1_scratch` (which only
  moves the database URLs to the copy: that is why `./faults.ts` is the first import and why
  the helper builds its URL from the environment at call time), and drops the copy
- The report lists, per database, every definer function from the catalog (name, arguments,
  language, `search_path`, who may execute it) and those in which a shadow ran
  (`tenant_fn.purge_tenant` should be clean already: its path ends with `pg_temp`)
- `git status --short` shows only paths under "Owns" and your report

## For the reviewer

You did not see the work. Check that the case cannot pass for a wrong reason: the shadows are
live, a rolled-back call is still counted, every definer function of both databases is called
for each role that may execute it, a function without inputs fails the case. Run the two
commands (red on the hole, green on the copy); they, not `pnpm verify`, are this step's checks.

## Out of scope

- Any migration, function or frozen clause (TSEC1S02); the catalog check (TSEC1S03); `TEMP`
  (TSEC1S04). Shadowing tables: every table in the bodies is schema-qualified already.
