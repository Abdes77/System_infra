# TINTS01 · Tables: sync rules, the delivery journal, and the call source `integrations`

## Outcome

Integrations have their two tenant tables and `callConnector` may record a call caused by an
integration, so every later step writes against a fixed schema (`autobuild/SPEC.md` Q37.73,
Q37.75; `docs/design/part-37.md` section 3). Three additive tenant migrations:

- `packages/db/migrations/tenant/3750_integration_sync_rules.sql`: `tenant.integration_sync_rules
  (tenant_id uuid, id uuid, name text not null, connection_id uuid not null, object text not
  null, type_id uuid not null, events text[] not null, role_id uuid not null, mapping jsonb not
  null, min_conditions jsonb, active boolean not null default true, version int not null default
  1, created_by uuid, created_at, updated_at timestamptz not null default now(), primary key
  (tenant_id, id))`. Checks: `char_length(name) between 1 and 200`; `object ~
  '^[a-z][a-z0-9_]{0,39}$'`; `events` not empty and `events <@ array['created','updated']`;
  `jsonb_typeof(mapping) = 'array'`; `min_conditions is null or jsonb_typeof(min_conditions) =
  'object'`; `pg_column_size(mapping) <= 32768`. Indexes `(tenant_id, type_id) where active`,
  `(tenant_id, connection_id)`. `role_id` and `created_by` go beyond the design's column list
  (design 3 ends in "…"): the rule reads records as that role (TINTS08), and the save check
  names its saver (TINTS10); write one line in `docs/DECISIONS.md` saying so.
- `3751_integration_events.sql`: the journal `tenant.integration_events (tenant_id, id, rule_id
  uuid not null, record_id uuid not null, type_id uuid not null, event text not null,
  idempotency_key text not null, state text not null default 'pending', attempts int not null
  default 0, external_id text, created boolean, payload_hash text, error_code text,
  next_attempt_at timestamptz not null default now(), locked_until timestamptz,
  first_attempt_at timestamptz, sent_at timestamptz, created_at, updated_at, primary key
  (tenant_id, id))`. Checks: `event in ('created','updated','test')`; `state in
  ('pending','sent','skipped','failed')`; `attempts >= 0`; lengths: idempotency key ≤ 200,
  external id ≤ 200, error code ≤ 100, payload hash ≤ 64. Unique `(tenant_id, rule_id,
  idempotency_key)`; indexes `(tenant_id, rule_id, record_id, created_at desc)` (the last sent
  row of a record, and one row of a record at a time), `(tenant_id, next_attempt_at) where state
  = 'pending'`, `(tenant_id, created_at desc)` (the delivery log).
- `3752_connector_calls_source_integrations.sql`: the check `connector_calls_source_check` of
  `tenant.connector_calls` (`0801_connector_calls.sql`) replaced by one that allows `'test',
  'workflow', 'inbox', 'integrations'`, added `not valid` and then validated (no long lock;
  old rows stay valid). `inbox` is listed for TINB2 (paused, not merged; its planned
  `3612_connector_calls_source_inbox.sql` sorts before this file on a new database, so this file
  must keep `inbox`). Record in `docs/DECISIONS.md`: "TINTS01: the call source check lists every
  value known (test, workflow, inbox, integrations); TINB2's 3612 must list integrations too
  when it merges after TINT" (`autobuild/designs/modules-cs.md`, "Connector call source").
  `ConnectorCallSource` in `packages/server/src/connectors/call.ts` gains `'integrations'` only, and
  the Drizzle `check('connector_calls_source_check', …)` of `connector_calls` in
  `packages/db/src/schema/tenant.ts` (around line 410) lists the same four values. Your report
  carries `For the chain session:` "TINB2S01's `3612_connector_calls_source_inbox.sql` must list
  all four values (test, workflow, inbox, integrations)".

Both tables: no foreign key, `select tenant_fn.protect('tenant.<name>')`, Drizzle description in
`packages/db/src/schema/tenant.ts`, row factory in `packages/db/test/tenant-rows.ts`, `SELECT,
INSERT, UPDATE, DELETE` lines in `packages/db/test/client-role.extras.json`, and an entry in
`TENANT_TABLES` (`packages/db/src/tenant-tables.ts`): `integration_sync_rules` `restore` (tenant
configuration), `integration_events` `keep` (a record of calls made outside and idempotency keys,
like `connector_calls`).

## Rules for this step

- **Reuse before port** (builder rule 15; owner, 15 December 2026): the source's tables
  `integration_connections`, `integration_connection_secrets`, `integration_records` are not
  ported: main has `tenant.integration_connections` with its sealed secret box (T08A) and the
  call record `tenant.connector_calls`; the vendor id lives on the journal row. Write at the end
  of `docs/DECISIONS.md`: `- TINTS01: reuse existing tenant.integration_connections and its secret
  box instead of port of the source's connection, secret and record tables`. A duplicate of
  existing code is a MUST finding for the reviewer.
- Builder rule 14 (existing code first), no own AI harness, rule 16 (no UI); `e2e/**` untouched.
  Quote your `pnpm verify` wall time in the report.

## Read

- `docs/design/part-37.md` section 3 (TINT row); `autobuild/SPEC.md` Q37.73, Q37.75
- `docs/HOWTO.md` "Add a migration", "Add a tenant table"
- `packages/db/migrations/tenant/0801_connector_calls.sql`, `3606_inbox_leads.sql` (shape)
- `packages/db/test/inbox-tables.test.ts`, `packages/db/test/connections-tables.test.ts` (test shapes)
- `packages/db/src/tenant-tables.ts` lines 75–95; `packages/db/src/schema/tenant.ts` (grep `inboxLeadState`)

## Owns

- The three migrations; `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts` (additions)
- `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json` (additions)
- `packages/db/test/integration-tables.test.ts` (new); `packages/db/test/connections-tables.test.ts` (one case: `integrations` is accepted)
- `packages/server/src/connectors/call.ts` (the type only); the Drizzle check of `connector_calls` in `packages/db/src/schema/tenant.ts`; `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file (`packages/*/test/contract/**`, `docs/contracts/**`); applied migrations; `e2e/**`.

## Interfaces

- Provides the two tables to TINTS08 (planning), TINTS09 (delivery), TINTS10 and TINTS11 (procedures), and
  the source `integrations` to TINTS02's adapter connection.

## Done when

- `pnpm verify` exits 0
- `pnpm db:migrate` twice and `pnpm db:migrate --target test` twice succeed; `pnpm check:migrations` passes
- `pnpm test packages/db/test/integration-tables.test.ts` passes: every check refuses a bad value
  (event, state, object, events, mapping not an array, lengths), the unique key refuses a
  repeated `(rule_id, idempotency_key)`, a row of tenant B is invisible to tenant A's handle
- `pnpm test packages/db/test/connections-tables.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/security` passes (a case: after all migrations each of `test`, `workflow`, `inbox`, `integrations` is accepted and `button` refused; the Drizzle check matches), and `pnpm test:contract packages/db/test/contract/client-role.test.ts`
- `pnpm kpi:k1 --gate` passes with both tables among `tenant tables covered n of n` (run it in the background)
- `K4_STEP=TINTS01 pnpm kpi:k4 --gate` passes (run it in the background)

## Out of scope

- Code that reads or writes the tables (TINTS08 to TINTS11); the adapter (TINTS02).

## For the reviewer (independent: you did not see the work)

This changes tenant isolation (two tenant tables, a widened check). Check: primary keys start
with `tenant_id`, both tables protected, no foreign key, the checks as listed, the restore kinds,
the check migration keeps old rows valid and every known source, `client-role.extras.json` lines.
Flag any duplicate of an existing table or helper as a MUST. Always write
`autobuild/reports/TINTS01.review.md`, even with no findings. Do not read
`autobuild/reports/TINTS01.md` before you have formed your own findings. Then append one row to
the table of `autobuild/FABLE_OWED.md`, in its format:
`| TINT | TINTS01 | independent review of tenant.integration_sync_rules, tenant.integration_events and the call source check (tenant isolation) done on Opus at high; Fable second look owed | git log --oneline --grep '^TINTS01' |`.
