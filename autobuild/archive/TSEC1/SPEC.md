# Spec of track TSEC1: definer functions cannot run the caller's temporary types

A repair track of priority 1 (security), part 0, started on 8 December 2026 from a finding of
track T14R's independent review (`autobuild/reports/T14RS01.fable-review.md` on branch
`claude/final-build-t14r`, commit `ec1731d`, section 3). It needs no other track. Step ids are
`TSEC1S01`…; requirement ids `QSEC1.<n>`. Migration numbers: platform and tenant `0090` to
`0099` (part 0's block). This change touches tenant isolation and permissions: every step that
changes a function, a grant or a frozen clause has an independent review by an agent that did
not see the work (`fable` at `high`; `opus` at `high` while Fable is at its limit, with a line in
`autobuild/FABLE_OWED.md`).

## The finding

Every `SECURITY DEFINER` function runs with `set search_path = pg_catalog, platform` (frozen in
`docs/contracts/tenancy.md` §3). PostgreSQL still searches the caller's temporary schema
(`pg_temp`) first for type names when `pg_temp` is not named in the path. The client role may
create temporary objects (`TEMP` on the database is granted to `public`) and may use `plpgsql`.
So `erp_client` can create a temporary type named like a built-in one (`date`, `text`, `uuid`,
`jsonb`, …) with a cast whose function then runs inside the definer function as its owner,
`erp_migrator`, which owns every platform table. Proven for `platform_api.fx_rates_put` (already
repaired on T14R's branch by `1401_money_fx_rates_qualified_types.sql`) and for
`platform_api.usage_add`. Not repaired: the other client- or admin-executable definer functions
in `packages/db/migrations/platform/0003_platform_api.sql`, `0005_billing.sql`,
`0007_custom_domains.sql`, and the definer functions of the tenant database
(`packages/db/migrations/tenant/0003_purge_tenant.sql`, and any other `security definer`
function in either database at the time the track starts: list them from the catalog, not from
this spec).

## Requirements

- **QSEC1.1 Every definer function ends its search path with `pg_temp`.** An additive migration
  (`create or replace`, same signatures, same bodies and rules, grants repeated by name)
  re-creates every `SECURITY DEFINER` function of both databases with
  `set search_path = pg_catalog, platform, pg_temp` (tenant database: the same pattern with its
  own schemas, `pg_temp` last). This is PostgreSQL's documented safe form. It changes the frozen
  clause `docs/contracts/tenancy.md` §3: write the record line in `docs/DECISIONS.md` (file,
  clause, new wording, reason) as `docs/HOWTO.md`, "How to change a frozen contract" says, and
  have it independently reviewed.
- **QSEC1.2 Every type name in a definer body is schema-qualified** (`pg_catalog.<type>`, or the
  owning schema), in declarations, casts, arguments and return types, as T14R's `1401` did.
  Defence in depth beside QSEC1.1.
- **QSEC1.3 A catalog check guards both, for every later migration.** A test that runs against
  both databases after `pnpm db:migrate`: for every function with `prosecdef`, its `proconfig`
  holds a `search_path` whose last entry is `pg_temp`, and its source (`prosrc`) names no type
  without a schema (same rule as T14R's test, extended to all functions). It fails for a new
  definer function that breaks either rule, so later tracks cannot bring the hole back.
- **QSEC1.4 The attack is a test.** As `erp_client` (and as `erp_admin` for admin-only
  functions): create temporary types `date`, `text`, `uuid`, `jsonb`, `numeric`, `int4`,
  `integer`, `bigint`, `timestamptz`, `boolean` with logging casts from the common source types,
  prove the shadow is live with a control, then call every client- or admin-executable definer
  function with valid and invalid arguments; the log holds only the control's row. Add the case
  to the isolation suite (K1) as `definer functions ignore the caller's temporary types`.
- **QSEC1.5 Removing `TEMP` from `public` is decided, not assumed.** Check whether any app role
  needs temporary tables (grep the server code and run `pnpm verify`). If none does, an additive
  migration revokes `TEMP` on the app databases from `public` and grants it to no app role, with
  a test; if one does, keep it and record why in `docs/DECISIONS.md`. QSEC1.1 to QSEC1.4 hold
  either way.
- **QSEC1.6 Merge with T14R.** If T14R (with `1401_money_fx_rates_qualified_types.sql`) is merged
  before this track closes, its two functions are covered by QSEC1.1 and QSEC1.3 like the others;
  if not, the catalog check of QSEC1.3 will catch them when T14R merges main, and T14R adds what
  it asks for (rule 10 of `autobuild/CHAIN.md`).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 | 0 leaks, the new case included | `pnpm kpi:k1 --gate` |
| K2 | 100 % | `pnpm kpi:k2 --gate` |
| Definer functions without `pg_temp` last, or with an unqualified type | 0 | the catalog test of QSEC1.3 |

## What changes for people using the app

Nothing visible. A signed-in user can no longer run code with the database owner's rights.

## Frozen clauses changed

`docs/contracts/tenancy.md` §3: `set search_path = pg_catalog, platform` becomes
`set search_path = pg_catalog, platform, pg_temp` (and the tenant database's definer functions
the same with `pg_temp` last). Record line and independent review required.

## Out of scope

Any other change to the functions' rules, arguments or grants.

## Step outline

1. `TSEC1S01` (opus, high, reviewed independently): list every definer function from the catalog
   of both databases; the attack test of QSEC1.4 (failing first, proving the hole for at least
   `usage_add` and one tenant function).
2. `TSEC1S02` (opus, high, reviewed independently): the migration of QSEC1.1 and QSEC1.2, the
   frozen-clause record line; the attack test passes.
3. `TSEC1S03` (opus, medium, reviewed independently): the catalog check of QSEC1.3; QSEC1.5.
4. `TSEC1S04` (sonnet, medium): acceptance (`pnpm verify`, K1, K2, `frozen.mjs --reviewed`), the
   documents (`docs/ARCHITECTURE.md` security section, `docs/HOWTO.md` "how to add a definer
   function": `pg_temp` last, every type qualified).
