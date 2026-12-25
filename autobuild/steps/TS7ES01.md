# TS7ES01 · Marks: the platform notes what a region must be told

## Outcome
Every change in the platform database that a regional deployment must know leaves a mark in `platform.region_marks`, in the same transaction, whoever made it. EU tenants leave none and pay one indexed read (Q31.60; design 2.23, 3.4). Nothing reads the marks yet. First of all the step pins what an EU request costs today.

## Read
- autobuild/SPEC.md "Corrections" C1 to C4, C9, C20, C21; docs/design/part-31.md 2.23, 3.4
- docs/HOWTO.md "Add a migration", "How to add a definer function"
- packages/db/migrations/platform/0641_billing_state.sql, 3110_regions.sql, 3111_provision_tenant_region.sql; the last body of `tenant_runtime` and `resolve_host` (0090; 0121 only alters them); `auth_subscription_seats` (0107); `signin_session_touch` (0501)
- who writes these tables as `erp_admin` without a function: packages/server-admin/src/procedures/{tenants,overrides,plans}.ts, lifecycle/delete.ts (`deleteTenant`)
- packages/db/test/regions/{scratch,two-regions,recording}.ts; packages/server-admin/src/restore/outside.ts

## Owns
- packages/db/migrations/platform/3120_region_sync.sql; packages/db/src/schema/platform.ts (added tables)
- packages/db/test/regions/{triggers,marks}.test.ts, packages/server/test/regions/eu-statements.test.ts (new); packages/server-admin/src/restore/outside.ts (five entries, `keep`)

## Do not change
- any existing migration or function body; packages/*/test/contract/**

## Interfaces
**Before the migration is written**, `eu-statements.test.ts`: an EU deployment, one signed-in member, the statements on the platform pool and on the tenant pool of records list, get, create, update and `me.get`, each after a first request, counted with `recording.ts` and written into the test as fixed numbers. No later step of this track may raise one (KRG11).

`3120_region_sync.sql`, additive, one transaction. Every new table takes its rights away from `erp_admin` and `erp_client` by name (`revoke all`): the default rights of schema `platform` (0001) give staff code each new table. Kinds everywhere: `tenant`, `members`, `sessions`, `revocations`, `removed`, `databases` (its `tenant_id` is the nil uuid: it is about a region, not a tenant).
- `region_marks (id bigint generated always as identity primary key, tenant_id uuid not null, region text not null, kind text not null, marked_at timestamptz not null default clock_timestamp())`: what the triggers write.
- `region_pending`, `region_revocations`, `region_inbound` as design 3.4, with these differences: `region_pending` also has `first_marked_at timestamptz not null` and `round boolean not null default false` (a row of the hourly round) and is written only by the functions of TS7ES02a, which fold the marks into it; `region_revocations` has the key `(tenant_id, session_id)`, an index on `(region, revoked_at)`, and `revoked_at default clock_timestamp()`.
- `region_setups (tenant_id uuid primary key, region text not null, setup jsonb not null, requested_at timestamptz not null default now(), done_at timestamptz)`: a workspace whose tenant part the region still has to make (TS7ES06b). An insert marks `tenant`.
- `region_usage_seen (tenant_id uuid, day date, metric text, value bigint not null, primary key (tenant_id, day, metric))`: the last total a region reported of a metric that adds up (TS7ES02c).
- `platform.region_mark(p_tenant_id uuid, p_kind text, p_region text default null)`, no grant. `p_region` is used as given; without it the serving region is found by the tenant's key. A null or unknown tenant without `p_region`, the region `eu`, and a transaction with the setting `erp.region_quiet` = `1` (what a region itself reported is not sent back: TS7ES02c) return at once. Otherwise one plain insert into `region_marks`: no upsert, no row lock, so two transactions that mark one tenant in opposite orders, or a long one, never make a sign-in wait or fail.
- triggers `region_mark_<table>`, `after … for each row`; their functions are `security definer` with the fixed search path, because staff code writes some of these tables with its own rights:

| Table | Marks |
| --- | --- |
| platform.tenants | insert, update: `tenant`; **serving** region changed (`na` to `ca` does not change it): `removed` with the old serving region, `tenant`, `members`, `sessions` with the new; delete: `removed` with the region of `old`, and the tenant's rows of `region_setups`, `region_usage_seen` and `region_revocations` go |
| platform.tenant_domains, tenant_overrides, tenant_billing | insert, update, delete: `tenant` |
| platform.plans, plan_features, billing_policy, trial_offers | insert, update, delete: `tenant` for every regional tenant it concerns (one insert … select) |
| auth.subscription | insert, update, delete: `tenant` of `reference_id` |
| auth.member | insert, update, delete: `members` |
| auth."user" update of name, email, two_factor_enabled | `members` and `sessions` of each regional tenant of the person |
| auth.session insert, and update of expires_at, methods, pending, idle_seconds, absolute_expires_at, authenticated_at, remember | `sessions` |
| auth.session delete | a row of `region_revocations` and `revocations`; under `erp.region_quiet` neither |
| platform.databases, database_credentials (role client) | insert, update, delete: `databases` with the database's serving region |

An update marks only when a column a region gets is distinct from before (a `when` on the trigger, naming each column the functions read; `trial_offers`: `features_off`, `limits`, since every signup with an offer, also in the EU, counts up `uses`). Naming columns after `update of` is not enough: `auth_user_update` and `auth_session_update` write every column, changed or not.

A session without a tenant (the platform address) marks nothing. A trigger never raises for a missing tenant: a deletion run removes rows in any order.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES01: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- A migration committed by an earlier step is never edited: a repair is a new file. Your own may be edited inside this step only; then rebuild the local databases (docs/HOWTO.md "Add a migration").
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- `pnpm verify` exits 0: one full run by the builder, in the background with its output in `.tmp/ts7e-verify.log` and nothing beside it, and the report has a line that starts `Verify: exit 0`. A failing test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify once more; when another such test fails then, stop and report both
- `pnpm db:migrate` exits 0 twice; `pnpm check:migrations` exits 0
- eu-statements.test.ts passes, and the report says that its numbers were taken before 3120 existed
- triggers.test.ts reads from the catalog the source of `resolve_host`, `tenant_runtime`, `billing_state` (`billing_stage` only calls it) and `auth_subscription_seats`, follows a `platform_api.` function named in a body, finds every `platform.` and `auth.` table they name, and fails when one has no marking trigger for insert, update or delete, unless the test names the pair with its reason; a second case proves that it does fail (a scratch database where one trigger is dropped)
- marks.test.ts: every row of the table above, for `na` and for `ca` (served by `na`), those of staff also as `erp_admin`; a rolled-back change leaves no mark; two transactions that mark one tenant in opposite orders both commit without waiting; a sign-in at the platform address and one of an EU tenant succeed; each column in a `when`, changed alone, leaves its mark; a signup with an offer other regional tenants came with, a new picture of a person, and another active organization of a session leave 0; `na` to `ca` leaves `tenant` and no `removed`; the deletion of a regional tenant by `deleteTenant` leaves `removed` for its region and no setup, seen value or revocation; both application roles get `42501` on all six tables
- no cost in the EU: the same changes for an EU tenant leave 0 rows, and `explain` shows `region_mark` finding the tenant by its primary key
- `pnpm test packages/db/test/security packages/server-admin/test/restore/outside.test.ts tools/standby/test/tables.test.ts` and `pnpm test:contract packages/db/test/contract` exit 0

## Out of scope
Functions that read or send the marks (TS7ES02a to 02c). The K4 run for all migrations of the track is in TS7ES03b.

## For the reviewer
- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:` command (the gate runs what it needs); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- For each function named above, list yourself the tables it reads and look for the trigger. Can a mark be lost (a truncate, `session_replication_role`, a later function)? Can a trigger make a sign-in fail or wait on another transaction?
