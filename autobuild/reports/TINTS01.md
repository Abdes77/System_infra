STATUS: DONE

TINTS01 "Tables: sync rules, the delivery journal, and the call source integrations" (attempt 2).
The schema work of attempt 1 was kept unchanged. None of the frozen paths that attempt 1 was
flagged for were touched in this attempt: `git status` shows only the files this step owns, plus
`packages/db/test/tenant-tables.test.ts` (see Deviations), `docs/KPI_LOG.md` (written by the K4
tool) and `autobuild/kpi.json` and `autobuild/state.json`.

## Done when

- `pnpm verify` exits 0. I ran it in the background. Log: `verify: pnpm test ok in 793.3 s`,
  `verify: ok in 793.4 s`, exit 0, **wall time 794 s**.
- `pnpm db:migrate` twice and `pnpm db:migrate --target test` twice: each run printed
  `migrate: ok, 0 file(s) applied`, exit 0. 3750 to 3752 were already applied, because attempt 1
  ran them on both databases and the files have not changed since. `pnpm check:migrations`:
  `migrations ok: 96 migration files`.
- `pnpm test packages/db/test/integration-tables.test.ts` passes. It was run together with the
  next item: `Test Files 8 passed (8)`, `Tests 141 passed (141)`. The file covers:
  - each check refusing a bad value: event, state, attempts, object (upper case, leading digit,
    hyphen, 41 characters), events (empty, unknown, `test`), mapping that is not an array or is
    over 32,768 bytes, min_conditions that is not an object, the name length, and the key,
    external id, error code and payload hash lengths
  - every valid value at its limit being accepted
  - the defaults
  - the unique key: a repeated `(rule_id, idempotency_key)` is refused with 23505, while another
    rule or another tenant is accepted
  - row-level security: tenant B's rows are invisible to tenant A's handle, and writing B's row
    as A is refused with 42501.
- `pnpm test packages/db/test/connections-tables.test.ts packages/db/test/tenant-tables.test.ts
  packages/db/test/security`: passes, in the same run as above (8 files, 141 tests).
  `connections-tables.test.ts` has the new case "takes test, workflow, inbox and integrations,
  and refuses button", and a case checking that the database check is validated and that the
  Drizzle check lists the same four values.
  `pnpm test:contract packages/db/test/contract/client-role.test.ts`: `Tests 26 passed (26)`.
- `pnpm kpi:k1 --gate` (background): `K1: 0 leaks (1505 cases, 0 failed; tenant tables covered
  67 of 67; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`, exit 0.
- `K4_STEP=TINTS01 pnpm kpi:k4 --gate` (background): `K4: 0 failed of 5106 requests ... jobs:
  1531 events counted, 0 lost, 0 run twice; ... target met`, exit 0. The tool added its row to
  `docs/KPI_LOG.md`; the row from attempt 1's run is still there too.

## What was built

- Migrations `packages/db/migrations/tenant/3750_integration_sync_rules.sql`,
  `3751_integration_events.sql` and `3752_connector_calls_source_integrations.sql`:
  - Both tables: primary key `(tenant_id, id)`, no foreign key, `tenant_fn.protect`, and the
    checks and indexes the brief lists.
  - 3752 drops the old check and adds the new one with `not valid` in a single `alter table`,
    then validates it. The new check lists `test`, `workflow`, `inbox` and `integrations`.
- `packages/db/src/schema/tenant.ts`: Drizzle descriptions `integrationSyncRules` and
  `integrationEvents`, and the `connector_calls_source_check` widened to the same four values.
- `packages/db/src/tenant-tables.ts`: `integration_sync_rules` is `restore` and
  `integration_events` is `keep`.
- `packages/db/test/tenant-rows.ts`: factories for both tables.
- `packages/db/test/client-role.extras.json`: two new lines.
- `packages/server/src/connectors/call.ts`: `ConnectorCallSource` gains `'integrations'` only.
- `docs/DECISIONS.md`: four lines at the end. They cover reusing the existing
  `integration_connections` instead of a port, `role_id` and `created_by`, the call source check
  with the TINB2 note, and the counts in tenant-tables.test.ts.

## Existing code (rules 14 and 15)

I did not search, because this step is platform-specific schema (tenant tables and checks), which
the owner's rule exempts from the search. Nothing was ported: the source's connection, secret and
record tables are replaced by the existing `tenant.integration_connections` with its secret box
and by `tenant.connector_calls`. This is recorded in `docs/DECISIONS.md`.

Deviations:
- `packages/db/test/tenant-tables.test.ts` is not listed under Owns, but its kind counts had to
  follow the two new tables: restore went from 40 to 41 and keep from 21 to 22. Earlier tracks
  that added tenant tables updated the same counts. This is recorded in `docs/DECISIONS.md`.
- The 3752 swap drops the old check and adds the new one `not valid` in a single `alter table`,
  then validates it in the same file. The migration runner wraps each file in a transaction, so
  there is never a moment without a check. Rows from before the change (`test`, `workflow`) stay
  valid.

Skipped: none (no live check in this step).

UI deferred: none (this step builds no screen).

For the chain session: TINB2S01's `3612_connector_calls_source_inbox.sql` must list all four values (test, workflow, inbox, integrations).
