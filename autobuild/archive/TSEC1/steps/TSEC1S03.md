# TSEC1S03 · Catalog check, written first: the two rules as a test

## Outcome

A test of the database suite reads the catalog of the platform database and of every tenant
database after `pnpm db:migrate` and fails, naming the function and the rule, when a function
breaks one of the two rules below (QSEC1.3 of `autobuild/SPEC.md`). It is written before the
repair: it fails today for the functions TSEC1S04 then re-creates, TSEC1S04 may not edit it,
and from then on `pnpm verify` runs it green, so a later migration of any track that adds or
replaces such a function wrongly turns the gate red (T14R's `fx_rates_put` and `fx_rates_on`
when T14R merges `main`, QSEC1.6). `pnpm verify` is not run for this step.

**Scope**: every function or procedure outside `pg_catalog`, `information_schema` and the
temporary schemas (`pg_temp_<n>`) that is `SECURITY DEFINER` (`prosecdef`) or carries a
`search_path` setting (`proconfig`), whatever its schema and owner. Not a list of schemas or names: the gate plants functions in a schema of its
own (`tsec1_probe`, owned by `postgres`). A function that is neither (the six of `pgboss`) is
out of scope.

**Rule 1, the path.** It has a `search_path` setting; `pg_temp` is its last entry and appears
nowhere else; every other entry is a schema that exists, never `"$user"`, and no role but
that schema's owner (nor `PUBLIC`) holds `CREATE` on it.

**Rule 2, the types**, read from `prosrc` with comments (`--`, `/* */`) removed. Split the body
into string literals and code first. Rules a, b, e and i also read the text inside literals
(dynamic SQL runs with the same path); the others read code only.

- 2a. every `::` is followed by `<schema>.`, the schema being `pg_catalog` or another schema of
  that database that is not a temporary one (`platform.signups`);
- 2b. no `cast(` as a word of its own (any case, with or without a space): a cast is `::`;
- 2c. every plpgsql declaration (each `declare … begin` section; one declaration per line; a
  `#variable_conflict` line may stand before `declare`) names its type with a schema, also with
  `[]`, `%type`, `%rowtype`, `constant`, `not null`, `:=` or `default`; `… alias for …` and a
  cursor without parameters are allowed;
- 2d. no type name directly before the opening quote of a literal (`interval '1 day'`,
  `date '2026-01-01'`). Type names: the non-composite, non-array types of `pg_type` in that
  database plus the SQL spellings (`int`, `integer`, `bigint`, `smallint`, `boolean`,
  `decimal`, `real`, `timestamp`, `time`, `interval`, `character`, `varchar`, `char`, `bit`).
  Table row types are left out (`raise log 'x'` is no breach where a table `log` exists). A
  name after a dot is qualified. A type's name inside a literal (`<> 'boolean'`) is data;
- 2e. no backslash (a caller's `standard_conforming_strings = off` changes what it means);
- 2f. in a column definition list (`as t(id uuid, day date)`, `as (a int4)`) every type carries
  a schema; a plain alias list (`as t(a, b)`) is fine;
- 2g. no `xmltable(` and no `json_table(` (their `columns` clauses name types);
- 2h. no cursor with parameters (`c cursor (p date) for …`);
- 2i. no statement that defines a type-bearing object: `create [temp] table`, `create type`,
  `create domain`, `create function`, `create procedure`, `create cast`, `add column`,
  `alter column … type` (`alter table … enable row level security` and `create policy` of
  `tenant_fn.protect` stay allowed);
- 2j. no `is of (` and no `is not of (`.

A function in scope whose language is neither `sql` nor `plpgsql` fails rule 2 (its body
cannot be read). A body stored parsed (`prosqlbody` is not null) passes rule 2, not rule 1.

**A finding is one line**: `rule <id>: <what> in <function>`, the id being `1` or `2a` to `2j`
and the function as `oid::regprocedure` prints it (`rule 2a: ::text in
platform_api.usage_add(jsonb)`, `rule 1: … in tsec1_probe.f()`).

Files:

- `packages/db/test/security/definer-rules.ts`: the query that lists the functions in scope
  with what the rules need, the schema and type names of the database, and the pure function
  `definerFindings(fn, db): string[]`.
- `packages/db/test/security/definer-rules.test.ts`: the pure function on bad and good bodies.
  It passes today. One case per rule and form (1 with each of its parts; 2a to 2j; a cast
  inside a dynamic SQL string; `text[]`; a nested `declare`), and with no finding: a comment
  that holds `::text`, the literal `'boolean'`, `pg_catalog.length(x)`, `forecast(x)`, a
  qualified row type, `raise log 'x'`, `at time zone 'utc'`, and the two bodies of T14R's `1401`
  (`git show origin/claude/final-build-t14r:packages/db/migrations/platform/1401_money_fx_rates_qualified_types.sql`,
  pasted in as fixture strings; with its path they break rule 1 only).
- `packages/db/test/security/definer-functions.test.ts`: for the platform database and each
  `tenantDatabases()` target, one case whose assertion fails with every finding in its
  message, one per line (`expect(findings, findings.join('\n')).toEqual([])`), and a case that
  at least 23 functions are in scope in the platform database and 2 in a tenant database (a
  floor, not an exact number). It fails today; that is expected.

## Read

- `autobuild/SPEC.md` (QSEC1.3, QSEC1.6); `autobuild/PLAN_REVIEW.md` ("Deviations")
- `packages/db/migrations/platform/0003_platform_api.sql`, `0007_custom_domains.sql`,
  `packages/db/migrations/tenant/0001_schemas_and_protect.sql`, `0003_purge_tenant.sql` (the
  bodies the rules must flag today and pass once their types are qualified)
- `git show origin/claude/final-build-t14r:packages/db/test/platform/fx-rates.test.ts`, the
  last case ("the bodies name every type with its schema and hold no backslash"): the rule this
  test extends to all functions
- `packages/db/test/tenant/base-tables.test.ts` lines 1 to 60 (how a database test reaches each
  database: `withConn`, `tenantDatabases`)

Rule 14 of `autobuild/RULES.md`: the rules are text rules over `prosrc` by design (they must
also read dynamic SQL inside string literals, which a SQL parser does not look into), so no
parser package is needed; add no dependency. If you still take a piece from elsewhere, only
under the allowed licences and with its `THIRD_PARTY.md` row. Write in the report what you
searched and what you used.

## Owns

- `packages/db/test/security/definer-rules.ts`, `definer-rules.test.ts`,
  `definer-functions.test.ts`

## Do not change

- Every migration; `packages/db/src/testing.ts`; the files of TSEC1S02
  (`packages/server/test/isolation/**`, `isolation-inputs/**`); `docs/contracts/**`,
  `packages/*/test/contract/**`.

## Interfaces

- Consumes: `withConn`, `tenantDatabases`.
- Provides: the catalog test TSEC1S04 must turn green without editing it; the rule ids and the
  finding line above, which the gates of this step and of TSEC1S04 read; the test TSEC1S07
  names in `docs/HOWTO.md`.

## Done when

- `pg_ctlcluster 16 main start`, then `pnpm typecheck && pnpm lint && pnpm check` exits 0
- `pnpm test packages/db/test/security/definer-rules.test.ts` passes;
  `pnpm test:collect packages/db/test/security/definer-functions.test.ts` exits 0
- The gate's probe passes (`node -e 'console.log(require("./autobuild/plan.json").steps[2].checks[2].cmd)' | sh`).
  It runs the catalog test on `erp_test` and reads the failure message. With nothing planted
  it must hold findings of rule 1 and 2a for `platform_api.usage_add(jsonb)`, 2d for
  `platform_api.tenant_runtime(uuid)`, 2e for `platform_api.domain_request(uuid,text)`, 2c and
  no rule 1 for `tenant_fn.purge_tenant(uuid)`, and nothing of `pgboss`. With a correct definer
  function `tsec1_probe.ok(text)` planted, no finding names it. With each of thirteen breaches
  planted as `tsec1_probe.f()`, a finding of the expected rule names it: no path; a path
  without `pg_temp`; `pg_temp` first; not definer with a path without `pg_temp`; `"$user"`; a
  schema that does not exist; a schema in which `PUBLIC` may create (all rule 1);
  `select 1::int4` and the same inside `execute` (2a); `cast(1 as text)` (2b); `v_x text;`
  (2c); `date '2026-01-02'` (2d); `… as t(a int4)` (2f)
- The report gives, per database, the functions in scope and the number of findings today
- `git status --short` shows only the three files under "Owns" and your report

## For the reviewer

Look for a body the rules let through although a bare type name is in it (write it as a case,
tighten the rule), and for a correct body they refuse: TSEC1S04 must be able to satisfy every
rule. Check that no schema or owner list narrows the scope and that every database is read.

## Out of scope

- Repairing any function (TSEC1S04); functions of tracks not merged into this branch (T14R).
