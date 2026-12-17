# TINTS01 review (independent, Opus at high)

No changes needed.

I formed these findings before reading `autobuild/reports/TINTS01.md`.

## What I checked

- **Tenant isolation, 3750 and 3751.** Both primary keys are `(tenant_id, id)`. Neither table has a foreign key. Both migrations end in `select tenant_fn.protect('tenant.<name>')`. The RLS test reads B's rows as A and gets 0. Inserting B's row as A is refused with 42501.
- **Checks match the brief, in SQL and in Drizzle.**
  - Sync rules: the name length is 1 to 200. The object pattern is `^[a-z][a-z0-9_]{0,39}$`. `events` must be non-empty (`cardinality > 0`) and `<@ array['created','updated']`. `mapping` must be an array. `min_conditions` must be null or an object. `pg_column_size(mapping) <= 32768`.
  - Journal: `event` is one of `created`, `updated`, `test`. `state` is one of `pending`, `sent`, `skipped`, `failed`. `attempts >= 0`. Length limits are 200 for the key, 200 for the external id, 100 for the error code and 64 for the payload hash.
  - Index and defaults: the unique index is `(tenant_id, rule_id, idempotency_key)`. The three journal indexes and the two rule indexes (`where active`) are as listed. The column types and defaults are as listed.
- **Tests.** `packages/db/test/integration-tables.test.ts` has a refusal case for every check, plus a NOT NULL case for `role_id`. It also checks valid values at each limit, the defaults, the unique key (a repeat is refused; another rule or another tenant is taken) and RLS. The tests assert real SQLSTATEs against both databases. Nothing is mocked or loosened.
- **3752.** In one `alter table` it drops `connector_calls_source_check` and adds a new one listing `('test','workflow','inbox','integrations')`, added `not valid`. A second statement then validates it. Old rows (`test`, `workflow`) stay valid, and `inbox` is kept for TINB2. A test confirms the constraint is validated in both databases, that its definition lists the four values, and that the Drizzle check lists the same values. Another test confirms each of the four sources is accepted and `button` is refused. `ConnectorCallSource` gains `'integrations'` only. Every reader of `connector_calls.source` treats it as a plain string (`store.ts` list and `z.string()` in the contract), so no reader breaks on the new value.
- **Wiring.**
  - Restore kinds in `TENANT_TABLES`: `integration_sync_rules` is `restore`, `integration_events` is `keep`.
  - `tenant-tables.test.ts` counts went from 40/21 to 41/22. That is a necessary update, not a loosening.
  - Row factories added.
  - Two `SELECT, INSERT, UPDATE, DELETE` lines added to `client-role.extras.json`.
- **DECISIONS.** The three required lines are present: reuse instead of port, `role_id`/`created_by`, and the call source values.
- **Duplicates.** Nothing like a sync-rules or delivery-journal table, or a connection, secret or record table, exists elsewhere. `integration_connections` and its secret box are reused.
- **Other.** No UI, no `e2e/**`, no frozen contract file, nothing copied from elsewhere (no `THIRD_PARTY.md` row needed), no secret.

## Minor observation (no change)

- **Low:** 3752 runs in the migrator's single per-file transaction. The validation scan therefore runs while the ACCESS EXCLUSIVE lock from the drop/add is still held, so `not valid` does not shorten the lock here. The impact is small: `connector_calls` is pruned by the part 8 cleanup job, and the migrator sets `lock_timeout`. The builder's comment says this. The real fix would be a separate no-transaction validate file. I did not change it, because the migrator checksums applied files and 3752 is already applied on local databases, so rewriting it would make `MigrationChangedError` stop `pnpm db:migrate`.

## Commands run

- `pnpm db:migrate`, `pnpm db:migrate --target test`: ok, 0 files applied.
- `pnpm check:migrations`: ok, 96 migration files.
- `pnpm test packages/db/test/integration-tables.test.ts packages/db/test/connections-tables.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/security`: 8 files, 141 tests passed.
- `pnpm test:contract packages/db/test/contract/client-role.test.ts`: 26 passed.
- `pnpm kpi:k1 --gate`: 0 leaks, tenant tables covered 67 of 67.
- `pnpm verify`: exit 0 in 12 min 37 s.
- K4 was not re-run. The builder's KPI_LOG rows show it met.

The brief asks for a row in `autobuild/FABLE_OWED.md`. I appended it.

Frozen contract files changed by the step: none.
