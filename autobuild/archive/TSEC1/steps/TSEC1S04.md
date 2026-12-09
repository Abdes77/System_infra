# TSEC1S04 · Every function with a fixed search path ends it with pg_temp and names its types with their schema

## Previous attempt

This step was built once. Its builder stopped at gate check 7, and the check was wrong, not the
work: it gave `usage_add` only its old search path back, which reopens nothing once every type
carries its schema, so the case rightly passed. Check 7 is corrected (see "Done when"); every
requirement of this brief is unchanged. Start from that work, not from nothing:

1. Apply it first: `git apply autobuild/failed/TSEC1S04.patch`. The patch is the attempt's
   complete work except `docs/DECISIONS.md`: the two `0090` files, `docs/contracts/tenancy.md`,
   the two test files, `tools/contract-frozen.json`, `autobuild/kpi.json`, `docs/KPI_LOG.md`.
   Then read its report, `autobuild/failed/TSEC1S04.report.md`. If the patch is missing or does
   not apply, build the step from this brief.
2. `docs/DECISIONS.md` was not parked. It already holds, at its end, the heading
   `## Final build, track TSEC1`, the attempt's decision line and the two `- CONTRACT` lines
   this brief asks for: do not write them a second time. They describe the patched files, so
   `node tools/checks/frozen.mjs` can fail until the patch is applied. Only if you change a
   frozen file after that, run `pnpm contract:record` and append its line.
3. The local databases already have both `0090` files applied. If you change one, use the
   command under "Done when".
4. Check the work against this brief, requirement by requirement (trust the brief and the
   checks, not the report), repair what does not hold, then run every check of the gate and
   `pnpm verify`.
5. `docs/DECISIONS.md` must hold this line exactly once, under `## Final build, track TSEC1`
   and above the two `- CONTRACT` lines (the plan correction wrote it there; add it if it is
   missing):
   `- TSEC1 rescue: gate check 7 of TSEC1S04 (and check 5 of TSEC1S08) corrected — resetting only the search path cannot reopen the hole once types are qualified; the check now restores the whole old usage_add.`

## Outcome

A signed-in user can no longer run code with the database owner's rights. Two additive
migrations re-create every function that is `SECURITY DEFINER` or sets a `search_path`, in both
databases, with the same signature, body, rules and grants, changed in two ways only (QSEC1.1,
QSEC1.2). The case of TSEC1S02 and the catalog test of TSEC1S03 turn green, unedited.

1. **The search path ends with `pg_temp`.** Platform: `set search_path = pg_catalog, platform,
   pg_temp`. Tenant: `set search_path = pg_catalog, pg_temp`. Without `pg_temp` in the path
   PostgreSQL searches the caller's temporary schema first for a type or table name.
2. **Every type name carries its schema**, in arguments, return types and the body. The body
   rules are 2a to 2j of `packages/db/test/security/definer-rules.ts`. For these bodies:
   - after every `::` and in every plpgsql declaration, `pg_catalog.<type>` or the owning
     schema (`v_day pg_catalog.date;`, `v_row platform.signups;`, `pending pg_catalog.text[];`),
     also inside dynamic SQL strings (the policy text of `tenant_fn.protect`);
   - `interval '1 day'` becomes `'1 day'::pg_catalog.interval` (this form, no other);
   - no backslash: `\d` becomes `[[:digit:]]` (PostgreSQL defines `\d` as exactly that class)
     and `\.` becomes `[.]`, so each pattern accepts exactly the text it accepted before;
   - with a schema the name is the catalog's own: `pg_catalog.int4`, `.int8`, `.bool` (`.int`,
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

**The frozen clauses** (the owner's standing consent, `CLAUDE.md`). Two frozen files change:
- `docs/contracts/tenancy.md` §3. The sentence "Every function is `SECURITY DEFINER` with
  `set search_path = pg_catalog, platform`, owned by `erp_migrator`, …" becomes "Every function
  is `SECURITY DEFINER` with `set search_path = pg_catalog, platform, pg_temp` (`pg_temp` last:
  without it PostgreSQL searches the caller's temporary schema first for a type or table name)
  and names every type in its body with its schema (`pg_catalog.text`), owned by
  `erp_migrator`, …" (the rest unchanged), followed by one new sentence: "The same two rules
  hold for every other function that is `SECURITY DEFINER` or sets a `search_path`, in either
  database (`tenant_fn.purge_tenant` and `tenant_fn.protect`: `pg_catalog, pg_temp`)."
- The same file, §9: one row at the end of the table of `@erp/db/testing`, starting
  ``| `withTempObjects(role, target, fn)` | TSEC1S01 |`` and saying what the helper does (read
  its comment in `packages/db/src/testing.ts`).
- `packages/db/test/contract/platform-api.test.ts`: the constant
  `'search_path=pg_catalog,platform'` becomes `'search_path=pg_catalog,platform,pg_temp'`.

Then run `pnpm contract:record`, fill `clause` (`tenancy.md §3, §9`; for the test `§3`),
`reason` and `review` (`autobuild/reports/TSEC1S04.review.md`) in each printed line, and append
the two lines at the very end of `docs/DECISIONS.md` under a new heading `## Final build, track
TSEC1`. Not frozen: `packages/db/test/tenant/base-tables.test.ts` expects
`'search_path=pg_catalog, pg_temp'` for `protect`.

## Read

- `autobuild/SPEC.md`; `autobuild/PLAN_REVIEW.md` ("Deviations"); `docs/HOWTO.md`, "How to
  change a frozen contract"; `docs/contracts/tenancy.md` §3 (line 51) and the table of §9
- `packages/db/test/security/definer-rules.ts` (the rules as written)
- `packages/db/migrations/platform/0003_platform_api.sql`, `0005_billing.sql` (the function),
  `0007_custom_domains.sql`, `0002_platform_tables.sql` lines 148 to 166; under `tenant/`:
  `0001_schemas_and_protect.sql`, `0003_purge_tenant.sql`
- `git show origin/claude/final-build-t14r:packages/db/migrations/platform/1401_money_fx_rates_qualified_types.sql`
- `packages/db/test/contract/platform-api.test.ts` lines 28 to 40 and 150 to 158;
  `packages/db/test/tenant/base-tables.test.ts` lines 96 to 112

Rule 14 of `autobuild/RULES.md`: no outside code is needed; copy the bodies from the
repository's own migrations, follow T14R's `1401`, add no package.

## Owns

- The two `0090_functions_search_path_pg_temp.sql` files; `docs/contracts/tenancy.md` (§3 and
  the §9 row), `packages/db/test/contract/platform-api.test.ts` (the constant),
  `tools/contract-frozen.json` (written by `pnpm contract:record`)
- `packages/db/test/tenant/base-tables.test.ts` (the one expectation); `docs/DECISIONS.md`
  (new lines at the very end)

## Do not change

- The tests that specify this step (`packages/server/test/isolation/definer-temp-types.test.ts`
  with its registry files, `packages/db/test/security/definer-*`), `packages/db/src/testing.ts`:
  if one refuses a correct function, report `STATUS: BLOCKED`, saying which rule and why.
  Existing migrations; every other frozen file.

## Done when

`pg_ctlcluster 16 main start` first. If you change a `0090` file after it was applied locally,
the migrator refuses it; it only replaces functions, so clear its bookkeeping and migrate again:
`node --input-type=module -e 'import { psql } from "./tools/db/lib.mjs"; for (const db of psql("select datname from pg_database where datname ~ $q$^erp_$q$").split("\n")) psql("do $do$ begin if to_regclass($q$meta.schema_migrations$q$) is not null then delete from meta.schema_migrations where name ~ $q$^009[0-9]_$q$; end if; end $do$", { db });'`
The gate's commands: `node -e 'for (const c of require("./autobuild/plan.json").steps[3].checks) console.log((c.cmd || c) + "\n")'`.

- `pnpm verify` and `pnpm db:migrate` (also `--target test`, `--target split`) exit 0
- Check 3 passes. It builds one database from the files without `009x` and one from all files
  in name order, and requires for every function in scope: the path of the new database ends
  with `pg_temp`; the new database equals `erp_test` (the same result whether `0090` ran in its
  place or last; so no file numbered above `0090` may replace one of these functions);
  arguments, result, language, owner and grants are those of before; and the body is the old
  body once, in the old one, `interval '<x>'` is `'<x>'::interval`, `\d` is `[[:digit:]]`, `\.`
  is `[.]`, `::boolean`, `::bigint` and `::int` and the same words as a declaration's type are
  `bool`, `int8` and `int4`, and, in both, `pg_catalog.`, comments and white space are removed
- `pnpm test:contract packages/db/test/contract packages/db/test/tenant/base-tables.test.ts packages/db/test/security packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-role.test.ts`
  passes; the case passes alone (check 5) and under `pnpm test:split` (check 6)
- Check 7: on a copy of `erp_test` in which the whole old `platform_api.usage_add` of
  `0003_platform_api.sql` was put back (old path and bare types; the old path alone reopens
  nothing once the types carry their schema), the case fails and names it.
  Check 8: the catalog test names each of thirteen planted breaches and passes without them
- `docs/DECISIONS.md` ends with two `- CONTRACT` lines, one per frozen file, each with clause,
  reason and `review: autobuild/reports/TSEC1S04.review.md`; `node tools/checks/frozen.mjs`
  exits 0; `K4_STEP=TSEC1S04 pnpm kpi:k4 --gate` exits 0 (in the background; several minutes)
- `git status --short` shows only paths under "Owns", `autobuild/kpi.json`, `docs/KPI_LOG.md`
  and your report

## For the reviewer

You did not see the work. Read every function of `0090` beside its creating file (check 3
compares by rule, you by eye), with each `grant execute` (`signup_create_staff` is not granted
to `erp_client`). Look for a type name the rules miss. Your report lists each changed frozen
file by its full path: `docs/contracts/tenancy.md`,
`packages/db/test/contract/platform-api.test.ts`. After changing a frozen file run
`pnpm contract:record` and append its line; after changing a `0090` file, the command above.

## Out of scope

- Any other change to a function's rules, arguments or grants: a weakness you see beside this
  one goes into the report under "For the chain session". `TEMP` (TSEC1S05), the register
  (TSEC1S06), the other documents (TSEC1S07).
