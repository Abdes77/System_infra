# TSEC1S02 · Every function with a fixed search path ends it with pg_temp and names its types with their schema

## Outcome

A signed-in user can no longer run code with the database owner's rights. Two additive
migrations re-create every function that is `SECURITY DEFINER` or sets a `search_path`, in both
databases, with the same signature, body, rules and grants, changed in two ways only (QSEC1.1
and QSEC1.2 of `autobuild/SPEC.md`):

1. **The search path ends with `pg_temp`.** Platform: `set search_path = pg_catalog, platform,
   pg_temp`. Tenant: `set search_path = pg_catalog, pg_temp`. Without `pg_temp` in the path
   PostgreSQL searches the caller's temporary schema first for a type or table name.
2. **Every type name carries its schema**, in arguments, return types and the body. In a body
   (text inside string literals counts: dynamic SQL runs with the same path):
   - a. every `::` is followed by `<schema>.`: `pg_catalog.` or the schema that owns the type
     (`platform.signups`);
   - b. no `cast(`: a cast is written `::`;
   - c. every plpgsql declaration, one per line, names its type with the schema
     (`v_day pg_catalog.date;`, `v_row platform.signups;`, `pending pg_catalog.text[];`);
   - d. no type name directly before a string literal: `interval '1 day'` becomes
     `'1 day'::pg_catalog.interval`;
   - e. no backslash (a caller's `standard_conforming_strings = off` changes what it means):
     `[0-9]` for `\d`, `[.]` for `\.`; the patterns accept the same text as before.
   - With a schema the name is the catalog's own: `pg_catalog.int4`, `.int8`, `.bool` (`.int`,
     `.bigint`, `.boolean` do not exist). Replace type names only: the JSON word in
     `jsonb_typeof(…) <> 'boolean'` of `usage_add` is data and stays.

Files: `0090_functions_search_path_pg_temp.sql` under `packages/db/migrations/platform/` and
under `packages/db/migrations/tenant/`, holding only `create or replace function` and the
`grant execute` lines of the creating files, repeated by name: no `drop`, `alter` or `revoke`,
no new grant. Argument names, order, defaults (`p_remove boolean default false`) and the
column names of `returns table` stay, or PostgreSQL refuses the replacement;
`#variable_conflict use_variable` stays. A header comment says why, as T14R's `1401` does.

**Which functions.** List them from the catalog of each database, not from this brief:
```
select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid), p.prosecdef, p.proconfig
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname not in ('pg_catalog', 'information_schema')
   and (p.prosecdef or array_to_string(p.proconfig, ';') like '%search_path=%') order by 1, 2;
```

When the plan was written: 23 in the platform database (the 21 of `platform_api` from `0003`,
`0005`, `0007`; `platform.signup_insert`, which runs inside `signup_create`; the trigger function
`platform.template_versions_guard` of `0002`) and 2 in a tenant database (`tenant_fn.protect` of
`0001`; `tenant_fn.purge_tenant` of `0003`, whose path is right already, its types are not).
The six functions of `pgboss` set no path and are not definer: leave them. A function created
by a file numbered above `0099` (another part's block; only there if `main` was merged
meanwhile) cannot be repaired by `0090`, as a new database applies files in name order: give
it one more file in that part's block, with the highest number of the block that is free on
every remote branch, and say so under "For the chain session" and in `docs/DECISIONS.md`.

**The frozen clause** (the owner's standing consent, `CLAUDE.md`). Two frozen files change:
- `docs/contracts/tenancy.md` §3. The sentence "Every function is `SECURITY DEFINER` with
  `set search_path = pg_catalog, platform`, owned by `erp_migrator`, …" becomes "Every function
  is `SECURITY DEFINER` with `set search_path = pg_catalog, platform, pg_temp` (`pg_temp` last:
  without it PostgreSQL searches the caller's temporary schema first for a type or table name)
  and names every type in its body with its schema (`pg_catalog.text`), owned by
  `erp_migrator`, …" (the rest unchanged), followed by one new sentence: "The same two rules
  hold for every other function that is `SECURITY DEFINER` or sets a `search_path`, in either
  database (`tenant_fn.purge_tenant` and `tenant_fn.protect`: `pg_catalog, pg_temp`)."
- `packages/db/test/contract/platform-api.test.ts`: the constant
  `'search_path=pg_catalog,platform'` becomes `'search_path=pg_catalog,platform,pg_temp'`.

Then run `pnpm contract:record`, fill `clause` (`tenancy.md §3`), `reason` and `review`
(`autobuild/reports/TSEC1S02.review.md`) in each printed line, and append the two lines at the
very end of `docs/DECISIONS.md` under a new heading `## Final build, track TSEC1`. Also, not
frozen: `packages/db/test/tenant/base-tables.test.ts` expects `'search_path=pg_catalog,
pg_temp'` for `protect`.

## Read

- `autobuild/SPEC.md`; `docs/HOWTO.md`, "How to change a frozen contract";
  `docs/contracts/tenancy.md` §3 (line 51)
- `packages/db/migrations/platform/0003_platform_api.sql`, `0005_billing.sql` (the function),
  `0007_custom_domains.sql`, `0002_platform_tables.sql` lines 148 to 166; under `tenant/`:
  `0001_schemas_and_protect.sql`, `0003_purge_tenant.sql`
- `git show origin/claude/final-build-t14r:packages/db/migrations/platform/1401_money_fx_rates_qualified_types.sql`
- `packages/db/test/contract/platform-api.test.ts` lines 28 to 40 and 150 to 158;
  `packages/db/test/tenant/base-tables.test.ts` lines 96 to 112

Rule 14 of `autobuild/RULES.md`: no outside code is needed; copy the bodies from the
repository's own migration files, follow T14R's `1401`, add no package.

## Owns

- The two `0090_functions_search_path_pg_temp.sql` files; `docs/contracts/tenancy.md` (§3 as
  above), `packages/db/test/contract/platform-api.test.ts` (the constant),
  `tools/contract-frozen.json` (written by `pnpm contract:record`)
- `packages/db/test/tenant/base-tables.test.ts` (the one expectation); `docs/DECISIONS.md`
  (new lines at the very end)

## Do not change

- `packages/server/test/isolation/definer-temp-types.test.ts`: TSEC1S01's case specifies this
  step (if it is wrong: `STATUS: BLOCKED`, saying why); existing migrations; other frozen files.

## Interfaces

- Consumes: the case of TSEC1S01. Provides: rules 1 and 2 (a to e) as TSEC1S03's catalog test
  will read them; `0091` to `0094` stay free for a repair by TSEC1S03, `0095` is TSEC1S04's.

## Done when

`pg_ctlcluster 16 main start` first. If you change a `0090` file after it was applied locally,
the migrator refuses it; it only replaces functions, so clear its bookkeeping and migrate again:
`node --input-type=module -e 'import { psql } from "./tools/db/lib.mjs"; for (const db of psql("select datname from pg_database where datname ~ $q$^erp_$q$").split("\n")) psql("do $do$ begin if to_regclass($q$meta.schema_migrations$q$) is not null then delete from meta.schema_migrations where name ~ $q$^009[0-9]_$q$; end if; end $do$", { db });'`

- `pnpm verify` exits 0; `pnpm db:migrate && pnpm db:migrate --target test && pnpm db:migrate
  --target split` exits 0, and a second run applies 0 files
- The query above with `and not exists (select 1 from unnest(p.proconfig) c where c like
  'search_path=%pg_temp')` added returns no row in `erp_dev`, `erp_test`, `erp_test_platform`,
  `erp_test_tenant` and `erp_test_tenant_b`
- `pnpm test:contract packages/db/test/contract packages/db/test/tenant/base-tables.test.ts packages/server/test/isolation/definer-temp-types.test.ts packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-role.test.ts`
  passes, and so does
  `pnpm test:split packages/db/test/contract/platform-api.test.ts packages/db/test/tenant/base-tables.test.ts`
- Same bodies: for each function take the old body from its creating file and the new one from
  `0090`; in the old one replace `interval '<x>'` by `'<x>'::interval`, `\d` by `[0-9]`, `\.`
  by `[.]` and, where it names a type, `boolean` by `bool`, `bigint` by `int8`, `int` by
  `int4`; delete every `pg_catalog.` in both; the two are equal apart from white space. The
  report shows the result per function (use a throwaway script outside the repository)
- `docs/DECISIONS.md` ends with two `- CONTRACT` lines, one per frozen file, each with clause,
  reason and `review: autobuild/reports/TSEC1S02.review.md`; `node tools/checks/frozen.mjs`
  exits 0; `git status --short` shows only paths under "Owns" and your report

## For the reviewer

You did not see the work. Redo the same-bodies comparison for every function; compare each
`grant execute` with the creating file (`signup_create_staff` is not granted to `erp_client`);
look for a type name the rules miss. Your report lists each changed frozen file by its full
path: `docs/contracts/tenancy.md` and `packages/db/test/contract/platform-api.test.ts`. After
changing a frozen file run `pnpm contract:record` again and append the line it prints; after
changing a `0090` file run the command above before `pnpm verify`.

## Out of scope

- Any other change to a function's rules, arguments or grants: a weakness you see beside this
  one goes into the report under "For the chain session", not into the migration. The catalog
  test (TSEC1S03), `TEMP` (TSEC1S04), the other documents (TSEC1S05).
