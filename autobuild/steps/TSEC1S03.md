# TSEC1S03 · Catalog check: no later function brings the hole back

## Outcome

A test of the database suite reads the catalog of the platform database and of every tenant
database after `pnpm db:migrate` and fails, naming the function and the rule, when a function
breaks one of the two rules of TSEC1S02 (QSEC1.3 of `autobuild/SPEC.md`). `pnpm verify` runs it
(it is under `packages/db/test`), so a later migration of any track that adds or replaces such a
function wrongly turns the gate red: T14R's `fx_rates_put` and `fx_rates_on` will be caught this
way when T14R merges `main` (QSEC1.6).

**Scope**: every function or procedure outside `pg_catalog` and `information_schema` that is
`SECURITY DEFINER` (`prosecdef`) or carries a `search_path` setting (`proconfig`), whatever its
schema and owner. Not a list of schemas or names: the gate plants functions in a schema of its
own (`tsec1_probe`, owned by `postgres`) and they must be judged like any other. A function that
is neither (the six of `pgboss`) is out of scope.

**Rule 1, the path.** It has a `search_path` setting; `pg_temp` is its last entry and appears
nowhere else in it.

**Rule 2, the types**, read from `prosrc` with comments (`--` and `/* */`) removed; text inside
string literals counts, because dynamic SQL runs with the same path:

- a. every `::` is followed by `<schema>.`, where the schema is `pg_catalog` or another schema
  of that database that is not a temporary one (`platform.signups`);
- b. no `cast(` as a word of its own (any case, with or without a space): a cast is `::`;
- c. every plpgsql declaration (each `declare … begin` section; one declaration per line; a
  `#variable_conflict` line is allowed before `declare`) names its type with a schema, also with
  `[]`, `%type`, `%rowtype`, `constant`, `not null`, `:=` or `default`; the forms that name no
  type (`… cursor for …`, `… alias for …`) are allowed;
- d. no type name directly before the opening quote of a string literal (`interval '1 day'`,
  `date '2026-01-01'`); the type names are those of `pg_type` in that database plus the SQL
  spellings (`int`, `integer`, `bigint`, `smallint`, `boolean`, `decimal`, `real`, `timestamp`,
  `time`, `interval`, `character`, `varchar`, `char`, `bit`); a name after a dot is qualified
  and fine. Split the body into literals and code first: a type's name as the last word
  inside a literal (`<> 'boolean'` in `usage_add`, `in ('date', 'text')`) is data, no breach;
- e. no backslash.

A function in scope whose language is neither `sql` nor `plpgsql` fails (its body cannot be
read). A body stored parsed (`prosqlbody` is not null) passes rule 2, not rule 1.

Shape:

- `packages/db/test/security/definer-rules.ts`: the query that lists the functions in scope
  (schema, name, identity arguments, language, `prosecdef`, `proconfig`, `prosrc`, whether
  `prosqlbody` is null), the schema names and the type names of the database, and a pure
  function that returns the findings of one function as texts (`rule 2a: ::text in
  platform_api.usage_add(jsonb)`).
- `packages/db/test/security/definer-functions.test.ts`:
  - for the platform database and each `tenantDatabases()` target: no finding, and at least the
    functions of TSEC1S02 are in scope (23 and 2 when the plan was written; assert a floor, not
    the exact number, so a later function does not break the test by existing);
  - the pure function on bad and good bodies, one case per rule and form: each of 1 and 2a to
    2e, a cast inside a dynamic SQL string, `text[]`, a nested `declare`, and with no finding:
    a comment that contains `::text`, the literal `'boolean'`, a call `pg_catalog.length(x)`,
    `forecast(x)`, a qualified row type, and the real bodies of T14R's `1401` (rule 2;
    `git show origin/claude/final-build-t14r:packages/db/migrations/platform/1401_money_fx_rates_qualified_types.sql`,
    pasted into the test as a fixture string);
  - end to end: as the migrator, inside one transaction that is rolled back, create a definer
    function that breaks rule 1 and one that breaks rule 2, run the query and the rules in that
    transaction, expect both findings.

If the test finds a function TSEC1S02 left wrong, repair it with one more additive file
`0091_…sql` of the kind concerned (`create or replace`, same signature, body and grants, as
TSEC1S02's brief says), never by editing `0090` and never by loosening a rule; say so in the
report.

## Read

- `autobuild/SPEC.md` (QSEC1.3, QSEC1.6); `autobuild/steps/TSEC1S02.md` ("Outcome")
- `packages/db/migrations/platform/0090_functions_search_path_pg_temp.sql` and the tenant file
- `git show origin/claude/final-build-t14r:packages/db/test/platform/fx-rates.test.ts`, the
  last case ("the bodies name every type with its schema and hold no backslash"): the rule
  this test extends to all functions
- `packages/db/test/tenant/base-tables.test.ts` lines 1 to 60 (how a database test reaches
  each database: `withConn`, `tenantDatabases`)
- `packages/db/src/testing.ts` (`withConn`)

Rule 14 of `autobuild/RULES.md`: the rules are text rules over `prosrc` by design (they must
also see dynamic SQL inside string literals, which a SQL parser does not look into), so no
parser package is needed; add no dependency. If you still take a piece from elsewhere, only
under the allowed licences and with its `THIRD_PARTY.md` row. Write in the report what you
searched and what you used.

## Owns

- `packages/db/test/security/definer-rules.ts`, `packages/db/test/security/definer-functions.test.ts`
- Only if a function is still wrong: `packages/db/migrations/platform/0091_*.sql`,
  `packages/db/migrations/tenant/0091_*.sql`

## Do not change

- The `0090` files and every older migration (applied files never change).
- `packages/server/test/isolation/definer-temp-types.test.ts` (reviewed in TSEC1S01).
- `docs/contracts/**`, `packages/*/test/contract/**`, `tools/contract-frozen.json`.

## Interfaces

- Consumes: the functions as TSEC1S02 left them; `withConn`, `tenantDatabases`.
- Provides: the test `packages/db/test/security/definer-functions.test.ts`, which TSEC1S05
  names in `docs/HOWTO.md` ("How to add a definer function") and TSEC1S06 reports as the
  track's third KPI (0 functions in breach).

## Done when

`pg_ctlcluster 16 main start` first.

- `pnpm verify` exits 0
- `pnpm test packages/db/test/security/definer-functions.test.ts` passes, and so does
  `pnpm test:split packages/db/test/security/definer-functions.test.ts` (platform and tenant in
  separate databases)
- The gate's probe passes. It works on `erp_test` as the local superuser: with nothing planted
  the test passes; with a definer function in schema `tsec1_probe` that follows both rules it
  still passes; with each of these planted in turn it fails: a definer function without a
  `search_path`; one whose path has no `pg_temp`; one with `pg_temp` first; a function that is
  not definer and sets a path without `pg_temp`; `select 1::int4`; `cast(1 as text)`; a plpgsql
  declaration `v_x text;`; `date '2026-01-02'`; `execute` of a string holding `1::int4`. Try
  two of them by hand (`runuser -u postgres -- psql -d erp_test`), and drop the schema again
- The report gives, per database, the number of functions in scope and of findings (0)
- `git status --short` shows only paths under "Owns" and your report

## For the reviewer

You did not see the work. Look for a body the rules let through although a bare type name is
in it (write it, see the test stay green, then tighten the rule with a case), and for a
correct body they refuse. Check that the scope cannot be narrowed by a schema or owner list
and that the test runs on every tenant database.

## Out of scope

- Functions of other tracks that are not in the catalog of this branch (T14R's): the test will
  ask their track for the repair when it merges `main` (`autobuild/CHAIN.md`, rule 10).
- `TEMP` (TSEC1S04); the documents (TSEC1S05).
