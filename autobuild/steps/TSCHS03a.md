# TSCHS03a · Schedule tenant tables

## Outcome

The schedule has its tenant tables and the connector call record accepts the schedule's calls,
so every later step writes against a fixed schema. This covers design `docs/design/part-37.md`
M3 and 3 and `autobuild/SPEC.md` Q37.32, as changed by the plan review (`docs/DECISIONS.md`,
lines "TSCH (plan, review round 1)…"). The migrations are additive and apply on an empty and on a
filled database. **No extension, no exclusion constraint**: on this platform `btree_gist`'s
functions would stay executable by PUBLIC and fail the frozen client-role test. Overlaps are
refused in code under a row lock (TSCHS05). Do not add `create extension` anywhere.

- tenant `3720_schedule_settings.sql`: `tenant.schedule_settings (tenant_id uuid primary key,
  bindings jsonb not null default '{}', rules jsonb not null default '{}', version int not null
  default 1, updated_at timestamptz not null default now(), updated_by uuid)`. Checks:
  `bindings` and `rules` are objects of at most 8,192 and 16,384 bytes. `version` is bumped only
  by an administrator's bind and settings save. The booking lock (`for update`, TSCHS05) never
  writes the row.
- tenant `3721_schedule_holds.sql`: `tenant.schedule_holds (tenant_id uuid, booking_id uuid,
  type_id uuid, starts_at timestamptz, ends_at timestamptz, state text, source text, external_id
  text, calendar_event_id text, command_id uuid, created_by uuid, created_at timestamptz default
  now(), updated_at timestamptz default now(), primary key (tenant_id, booking_id))`. Every column
  is `not null` except `external_id`, `calendar_event_id`, `command_id` and `created_by`.
  - Checks: `ends_at > starts_at`; `state in ('held', 'confirmed', 'cancelled')`; `source in
    ('manual', 'ai', 'calendly')`; text lengths at most 500.
  - Unique `(tenant_id, external_id) where external_id is not null`.
  - `create unique index … on tenant.schedule_holds (tenant_id, created_by, command_id) nulls not
    distinct where command_id is not null`, so a system write (`created_by` null) with the same
    `commandId` is also found once.
  - Indexes `(tenant_id, starts_at, ends_at) where state <> 'cancelled'` (the overlap query) and
    `(tenant_id, state, created_at)` (the sweep).
- tenant `3723_schedule_connector_calls_source.sql`: re-creates `connector_calls_source_check` of
  `tenant.connector_calls` (`0801_connector_calls.sql`) with the full union `test`, `workflow`,
  `datasource`, `import`, `script`, `inbox`, `integrations`, `schedule` (`docs/DECISIONS.md`,
  "…`tenant.connector_calls.source` gains `schedule`…"): `drop constraint`, then `add constraint
  … not valid`, then `validate constraint`.
- tenant `3724_schedule_calendly.sql`: `tenant.schedule_calendly (tenant_id uuid primary key,
  connection_id uuid not null, route_key text not null, subscription_uri text, signing_box jsonb
  not null, synced_at timestamptz, error_code text, created_at, updated_at)`. Checks: `route_key`
  is 43 characters of `[A-Za-z0-9_-]`; the URI is at most 500 characters; the error code at most
  64.

A check keeps the union from being lost when other tracks merge. Add
`tools/checks/connector-call-sources.mjs` (`docs/HOWTO.md` "Add a check": an entry in
`tools/checks/index.json` and fixtures under `tools/checks/fixtures/connector-call-sources/`).
- It fails when any migration under `packages/db/migrations/tenant/` other than
  `0801_connector_calls.sql` names `connector_calls_source_check` but lacks one of the eight
  values in that file's last `check (source in (…))`.
- It passes on this branch.
- It fails on a fixture copying a `3612` with `test`, `workflow` and `inbox` only (its
  `expect.txt` names the missing values).

Wire them in:

- Drizzle descriptions in `packages/db/src/schema/tenant.ts` (as `inbox_settings`).
- Row factories in `packages/db/test/tenant-rows.ts`.
- `SELECT, INSERT, UPDATE, DELETE on tenant.schedule_*` lines in
  `packages/db/test/client-role.extras.json`.
- `TENANT_TABLES` in `packages/db/src/tenant-tables.ts` (`docs/HOWTO.md` "Add a tenant table"):
  - `schedule_settings` `restore` (configuration, as `inbox_settings`);
  - `schedule_holds` `restore` (machinery of the booking records, restored with them);
  - `schedule_calendly` `keep` (a sealed key and the live route, which a rewind must not undo).
- Tests: `packages/db/test/schedule-tables.test.ts` (new, shaped as `inbox-tables.test.ts`).

Reuse before port (builder rule 15): follow the inbox tables' shapes; anything you drop because
main has it gets a line `TSCHS03a: reuse existing <thing> instead of port` in `docs/DECISIONS.md`.

## Read

- `docs/DECISIONS.md` lines starting `- TSCH (plan`; `autobuild/SPEC.md` Q37.32
- `docs/HOWTO.md` "Add a migration", "Add a tenant table", "Add a check"
- `packages/db/migrations/tenant/3600_inbox_settings.sql`, `0801_connector_calls.sql`
- `packages/db/test/inbox-tables.test.ts` lines 1–120; `packages/db/src/schema/tenant.ts` around `inbox_settings` (lines 1055–1080); `packages/db/src/tenant-tables.ts`

## Owns

- `packages/db/migrations/tenant/3720_*.sql`, `3721_*.sql`, `3723_*.sql`, `3724_*.sql`
- `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts` (additions)
- `packages/db/test/tenant-rows.ts`, `client-role.extras.json` (additions), `packages/db/test/schedule-tables.test.ts` (new)
- `tools/checks/connector-call-sources.mjs`, `tools/checks/index.json` (one entry), `tools/checks/fixtures/connector-call-sources/**` (new)
- Measurement output as the tools write it: `autobuild/kpi.json`, `docs/acceptance/suites.json`, `docs/KPI_LOG.md`

## Do not change

- Every frozen file; applied migrations; `e2e/**`.

## Interfaces

- Provides the three tenant tables to TSCHS04a–TSCHS09 and the `schedule` call source to TSCHS06.

## Done when

- `pnpm verify` exits 0
- `pnpm db:migrate` twice and `pnpm db:migrate --target test` twice succeed; `pnpm check:migrations` passes; no `372*` file creates an extension
- `pnpm test packages/db/test/schedule-tables.test.ts` passes. It checks that:
  - each check refuses a bad value and each unique index refuses a duplicate per tenant, with
    the same key accepted in another tenant;
  - the `commandId` index refuses a repeat with `created_by` null;
  - `connector_calls` accepts each of the eight source values and refuses another.
- `pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/security` passes, and `pnpm test:contract packages/db/test/contract/client-role.test.ts`
- `node tools/checks/connector-call-sources.mjs` and `pnpm check:selftest` pass
- `pnpm kpi:k1 --gate` passes with the three schedule tables covered, and `K4_STEP=TSCHS03a pnpm kpi:k4 --gate` passes (run both in the background)

## Out of scope

- The platform route table (TSCHS03b); code that reads or writes these tables; the TypeScript `ConnectorCallSource` (TSCHS06).

## For the reviewer (independent: you did not see the work)

This changes tenant isolation. Check that:

- every primary key starts with `tenant_id`, each table is protected, and there is no foreign
  key and no extension;
- the unique indexes are per tenant;
- the source check holds the full union of the eight values;
- the restore kinds hold.

A duplicate of existing code is a MUST finding. Do not read `autobuild/reports/TSCHS03a.md` before
you have formed your own findings. Then append one row to the table of `autobuild/FABLE_OWED.md`,
in its format:
`| TSCH | TSCHS03a | independent review of the schedule tenant tables (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |`.
