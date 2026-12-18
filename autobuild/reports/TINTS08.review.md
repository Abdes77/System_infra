# TINTS08 review

No changes needed.

The only edit is the row the brief asks for, appended to `autobuild/FABLE_OWED.md`. No product code or test changed.

## What I checked (independent; I formed these findings before reading the builder's report)

- **The store is the role principal's.** `ruleStore` calls `principalOf(db, { kind: 'role', userId: null, roleId }, requestId)`. That gives the published configuration's live role, `buildServicePolicy([role])` and an actor with no user and no staff id.
  - Nothing in `packages/server/src/integrations/` imports `@erp/records/system` (grep).
  - `permissions.md` and `system-importers.allow.json` are unchanged. `node tools/checks/frozen.mjs` reports `frozen ok: 52 frozen files match the manifest`, and `system-importers.test.ts` has 10 tests passing.
  - No frozen contract file changed.
- **Hidden fields and the read rule.**
  - The record is read by `store.get` (by id, never a guarded `list`), so hidden fields never reach the row.
  - The read rule applies: a record it excludes gives null, and a type the role cannot read (`ForbiddenError`) or a type that is gone (`NotFoundError`) gives null.
  - Conditions are evaluated on the type taken from `visibleSchema(published schema, hiddenFor({ policy }))`. A condition on a hidden or removed field raises `ExprError`, which gives null. It is logged as `{ ruleId, reason }` only, with no value.
- **Tenant isolation.**
  - The job reads only `ctx.db` (the event's own tenant). Rules, connections and the record are all read through `getTenantDb`/RLS, so a record id from another tenant gives `store.get` null and plans nothing.
  - The K1 entry `integrations.plan` covers events of A, events naming B's record and B's spare id, and C's ids. `produced` fails if A's own event planned nothing.
  - `pnpm kpi:k1 --gate`: `K1: 0 leaks (1506 cases, 0 failed; ... tenant jobs covered 33 of 33)`, exit 0.
- **Idempotency.**
  - The key is `<event id>:<rule id>`, inserted with `on conflict (tenant_id, rule_id, idempotency_key) do nothing returning id`. This matches the unique index `integration_events_key_idx` of migration 3751.
  - Only rows inserted now are announced, so a repeated event (or two runs racing) adds no row and sends no second `integrations.event.planned`.
  - Every commit names `integrations.plan.done`, so `commitChange` never refuses it.
- **No record value in the journal, the events or the audit.** The insert carries ids, the event kind and the key. Events carry `{ id }` and `{ typeId, id, planned }`. The audit holds ids and a count. The test checks this with a marked value and the `"amount"` key.
- **Feature gating.**
  - The handler checks `integrations.core` first. Then a rule whose connection's connector feature is off, or whose connection is missing or has an unknown connector, is skipped.
  - A gone role is skipped for that rule only (`role_gone` is caught; other errors are rethrown so the job retries).
- **Payload handling.** `payloadOf` is imported from `workflows-trigger.ts`, which gained only `export` and a biome line wrap. Only `record.created` and `record.updated` are acted on. The spec's `records.*` slip is noted in the builder's report.
- **Duplicate code (MUST check).** No second copy of an existing implementation:
  - The step reuses `principalOf`, `store.get`, `evaluate`/`parseExpr`, `visibleSchema`, `hiddenFor`, `payloadOf`, `onEvent`, `readConnection`/`getConnector` and `parseMapping`.
  - The small `WeakMap` cache of the schema view in `records.ts` mirrors the module-private one in `workflows/plans.ts` (frozen for this step, not exported). It is glue, not a duplicate implementation.
  - The source's settings logic (`crmWanted`, `sync_events`, `minimum_score`, webhook targets) was not ported.
- **Deviations accepted.** All are recorded in `docs/DECISIONS.md`:
  - The job feature is `core`, and `integrations.core` is checked in the handler, as `workflows.trigger` does. Without this, KINB1 refuses `skipped` runs.
  - `planRecordEvent` takes the tenant's `features` as a third argument.
  - `ruleStore` returns the whole `RunPrincipal`, including `store`.
  - Nothing is committed when no rule read the record.
- **Tests are honest.** They use a real workspace, real API saves, real job runs and the migrator to read the journal and the outbox. Every "Done when" item has an assertion, including the guard set very low with a live count of 1,000,000, where a filtered `list` is shown to be refused while `readForRule` succeeds.
- **Licences.** `THIRD_PARTY.md` has the row for `packages/server/src/integrations/plan.ts` (owner's own code, commit 5e75fe36). Nothing comes from n8n or from the SPEC section 4 projects. The three DECISIONS reuse lines are present.

## Commands run

- `pnpm test packages/server/test/integrations/records.test.ts packages/server/test/integrations/plan.test.ts`: 2 files, 16 tests passed.
- `pnpm test packages/server/test/isolation/jobs.test.ts`: 36 passed, including `tenant job integrations.plan: runs for A while B and C hold marked rows; …`.
- `pnpm test:contract packages/permissions/test/contract/system-importers.test.ts`: 10 passed.
- `node tools/checks/frozen.mjs`: ok.
- `pnpm verify`: `verify: ok in 748.4 s`, exit 0. Run in the background, wall time 12 min 29 s.
- `pnpm kpi:k1 --gate`: 0 leaks, tenant jobs covered 33 of 33, exit 0. Run in the background.
