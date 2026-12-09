# TSEC1S02 · The attack as a test: definer functions ignore the caller's temporary types

## Outcome

The isolation suite (K1) holds a case that makes the attack of `autobuild/SPEC.md` ("The
finding") and fails today, because the hole is open. TSEC1S04 closes the hole and may not
change the case, so it must be right now: red on the hole, green once the search paths end with
`pg_temp`. No migration or product code changes here, and `pnpm verify` is not run for this
step. Two pieces:

1. **Inputs for definer functions the client cannot call**: a new registry file
   `packages/server/test/isolation-inputs/definer-functions.ts` exporting `definers` (key
   `<schema>.<function>`, value `{ args: PlatformArg[] }`; type `DefinerInputs` in `types.ts`),
   loaded in `packages/server/test/isolation/registry.ts` as `definerInputs` beside
   `platformInputs`. Today: `platform_api.signup_create_staff` (the arguments of
   `signup_create`) and `tenant_fn.purge_tenant` (a fresh `newTenantId()`). Not in `functions`:
   `platform-api.test.ts` requires that export to name client functions only.
2. **The file** `packages/server/test/isolation/definer-temp-types.test.ts` (first import
   `./faults.ts`, as the other files of the folder; its header comment names the finding
   `F-17`, the id it gets in `docs/security/findings.json`). Its cases:
   - `definer functions ignore the caller's temporary types` (exactly this title): the attack;
   - `calls every definer function each role may execute` (exactly this title): over all
     databases the client role reached at least 20 definer functions and the admin role at
     least 22, every one had inputs, and `PUBLIC` may execute none of them;
   - controls with titles of your own. All but the first pass today.

Roles and databases: every role named `erp_…` that does not own the functions, read from
`pg_roles` (`erp_client`, `erp_admin`, `erp_dispatch` today), on the platform database and
every `tenantDatabases()` target; a database is visited once when two targets are the same
database (compare `current_database()`). Per role and database:

- Read from the catalog every `SECURITY DEFINER` function the role may execute (`prosecdef`,
  `has_function_privilege`). Arguments come from `platformInputs` (schema `platform_api`) or
  `definerInputs`; a function without an entry fails the main case by name, so a later definer
  function cannot stay out. Ids come from `createWorld(testApp())`; compute each argument list
  once and use the same values in every session.
- **A baseline session** (`withTempObjects`, no shadow): every call, its outcome kept.
- **Two shadow sessions**, one per form, each a fresh `withTempObjects` session in which the
  shadows and the controls come first and no definer function was called before: plpgsql
  compiles a function once per session, so a function called before the shadows exist keeps
  the built-in types for that session and the attack would be missed. Form (a), the spec's: a
  temporary type of the name with logging casts from `text`, `jsonb`, `uuid`, `numeric`,
  `int4`, `int8`, `date`, `timestamptz` and `boolean`, as T14R's test does. Form (b): a
  temporary domain of the name over `pg_catalog.text` whose `CHECK` calls the logging function;
  a string literal (`'[]'::jsonb`) and a plpgsql declaration (`v_item jsonb;`) reach a domain
  where no cast is involved. Names, at least: `date`, `text`, `uuid`, `jsonb`, `numeric`,
  `int4`, `integer`, `bigint`, `timestamptz`, `boolean`, `interval`, `timestamp`, `int8`, `bool`.
- The log must survive a rollback (a call that raises undoes what the shadow wrote in it, and
  `attempt` rolls back to its savepoint): count with `nextval` of two temporary sequences
  ("ran as the caller", "ran as another role"; `USAGE` to `PUBLIC`), and read the second
  before and after each call to know the function.
- Controls, in each shadow session before the first call: the bare name is the shadow
  (`'x'::pg_catalog.text::date` runs the logging function as the caller); a plpgsql
  declaration reaches it (a temporary plpgsql function with `v date;` in its `declare`); a
  shadow run inside an `attempt` that fails is still counted. `numeric`, `integer`, `bigint`,
  `boolean` and `interval` are grammar keywords in PostgreSQL 16: bare, they are always the
  built-in type, so their shadow is reached only by the quoted name. Plant them; control
  with `date`.
- Calls: the valid one from the registry; then, per argument, `null` and at least three
  malformed or out-of-range values of its type; for `usage_add` also items that pass the shape
  test and fail each conversion (a tenant id that is no UUID, a day that is no date).
- Passing means: no shadow ran as another role than the caller, and each call ended as in the
  baseline: the same SQLSTATE and message, or success both times. Do not compare row counts or
  values (other tests change shared rows between two sessions).
- The harness's own SQL names every type with its schema and by its catalog name
  (`$1::pg_catalog.uuid`, `pg_catalog.int4` for the registry's `int`): a bare name is the shadow.
- On failure the message lists every function in which a shadow ran as another role
  (`platform_api.usage_add ran the caller's type as erp_migrator`, with the database), and
  every call whose outcome changed.

Sessions are short (`autobuild/steps/TSEC1S01.md`, "The cost"): one per role, database and
form, shadows planted once per session; every case has an explicit Vitest timeout; the whole
file runs in under a minute.

## Read

- `autobuild/SPEC.md` ("The finding", QSEC1.4); `autobuild/PLAN_REVIEW.md` ("Deviations");
  `autobuild/steps/TSEC1S01.md` ("Outcome"); `packages/db/src/testing.ts` (`withTempObjects`)
- `packages/server/test/isolation/platform-api.test.ts`, `registry.ts`, `faults.ts` (lines 1
  to 50), `world.ts` (`createWorld`, `World`, `Tenant`)
- `packages/server/test/isolation-inputs/types.ts`, `platform-api.ts`
- `packages/db/migrations/platform/0003_platform_api.sql` (`usage_add`, `tenant_runtime`),
  `packages/db/migrations/tenant/0003_purge_tenant.sql`
- `git show origin/claude/final-build-t14r:packages/db/test/platform/fx-rates.test.ts`, the
  `describe` "the caller's session does not reach into the two functions" (this repository's
  own code; `git fetch origin claude/final-build-t14r` if the ref is missing)

Rule 14 of `autobuild/RULES.md`: reuse what is there (`withTempObjects`, the registry, the
world, T14R's shadow types); add no package; say in the report what you reused.

## Owns

- `packages/server/test/isolation/definer-temp-types.test.ts`, `registry.ts` (the new export)
- `packages/server/test/isolation-inputs/definer-functions.ts`, `types.ts` (the new type)

## Do not change

- `packages/db/src/testing.ts`, `packages/db/test/security/with-temp-objects.test.ts` (reviewed
  in TSEC1S01; if the helper is wrong: `STATUS: BLOCKED`, saying how); migrations; frozen
  files; every other file of `packages/server/test/isolation/` and `isolation-inputs/`.

## Interfaces

- Consumes: `withTempObjects`, `platformInputs`, `createWorld`, `tenantDatabases`. Provides:
  the case TSEC1S04 must turn green without editing it; `definerInputs`; the id `F-17`.

## Done when

`node -e 'for (const c of require("./autobuild/plan.json").steps[1].checks) console.log((c.cmd || c) + "\n")'`
prints the gate's five commands.

- `pg_ctlcluster 16 main start`, then `pnpm typecheck && pnpm lint && pnpm check` exits 0
- `pnpm test:collect packages/server/test/isolation/definer-temp-types.test.ts` exits 0
- Run alone, the file fails in exactly one case, the main one; its message names
  `platform_api.usage_add` and `erp_migrator`; `calls every definer function each role may
  execute` and every control pass (check 3)
- `pnpm test:contract packages/server/test/isolation packages/db/test` fails in that one case
  only (check 4: the helper's test and the case in one run)
- The file passes against a copy of the test database in which `TEMP` is revoked from `PUBLIC`
  and every function that is definer or sets a path got `alter function … set search_path =
  pg_catalog, platform, pg_temp` (check 5; it runs the file with `K1_FAULT=policy
  K1_SCRATCH_DATABASE=erp_tsec1_scratch`, which only moves the database URLs to the copy)
- The report lists, per database, every definer function from the catalog (name, arguments,
  language, `search_path`, who may execute it) and those in which a shadow ran, and says for
  each tenant database that none did and why (`tenant_fn.purge_tenant` already ends its path
  with `pg_temp`: the spec's "one tenant function" cannot be shown open)
- `git status --short` shows only paths under "Owns" and your report

## For the reviewer

You did not see the work. Check that the case cannot pass for a wrong reason: no definer
function is called in a shadow session before the shadows exist, the controls prove a cast, a
literal and a declaration reach the shadow, a failed call is still counted, every role and
database is visited, a function without inputs fails. Run checks 3 and 5: they, not
`pnpm verify`, are this step's checks.

## Out of scope

- Migrations and frozen clauses (TSEC1S04), the catalog check (TSEC1S03), `TEMP` (TSEC1S05).
