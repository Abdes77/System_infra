STATUS: DONE

# TINTS08 · Reading records as the rule's role, and the planning job `integrations.plan`

## Done when

- `pnpm verify` exits 0. Ran it in the background: `verify: ok in 660.5 s` (wall time 661 s), `Test Files 896 passed | 20 skipped (916)`, `Tests 32576 passed | 33 skipped`, exit 0.
  The first run (790 s) failed only in KINB1 (`packages/server/test/inbox/kpi.test.ts`): every record save of a tenant without `integrations.core` ended `integrations.plan skipped`. I fixed the code, not the test (see Deviations), and the second run passed.
- `pnpm test packages/server/test/integrations/records.test.ts packages/server/test/integrations/plan.test.ts` passes: `Test Files 2 passed`, 8 + 8 tests. Each item is covered by:
  - a field the role hides is not in the row: `reads as the role: a field the role hides is absent from the row`
  - a record the role's read rule excludes is null: `a record the role's read rule excludes is null` (and, through the job, `a record the role cannot read plans nothing`)
  - a false condition is null; a condition on a hidden field is null: the records cases `a false condition is null…` and `a condition on a field the role hides is null…`; through the job, the `hiddenField` rule plans nothing
  - a gone role plans nothing for its own rule only: records case `a role that is gone throws role_gone`; through the job, the `goneRole` rule plans nothing while `plain` and `lead` plan
  - one event with two matching rules gives two rows, each with key `<event id>:<rule id>` and one `integrations.event.planned { id }`
  - the same event delivered twice gives no new row and no second planned event. Its commit still names `integrations.plan.done { planned: 0 }`
  - `record.deleted` (a direct event and a real `records.remove`), `record.restored`, `records.created` and bad payloads plan nothing
  - an inactive rule, a rule of another event (`updatedOnly` plans only on update) and a rule whose vendor feature is off (Housecall Pro) plan nothing. A tenant without `integrations.core` runs the job, ends `done` and plans nothing
  - with `setGuardLimits({ slowFrom: 1, refuseFrom: 1 })` and a live count of 1,000,000, a filtered `list` on the same store is refused with `QueryLimitError`, while `readForRule` still reads the record
  - every commit names an event: the audit rows with action `integrations.plan` match the `integrations.plan.done` events one to one. No record value appears in the audit, the journal or the events
- `pnpm test packages/server/test/isolation/jobs.test.ts` passes: `Tests 36 passed`, verbose output `✓ tenant job integrations.plan: runs for A while B and C hold marked rows; nothing of B or C is read into what it produces or changed`. In the entry, `prepare` gives A a sync rule (A's connection, A's role that reads the shared type). `produced` returns A's journal and fails if A's own event planned no row, so the case proves the job ran and had an effect.
- `pnpm test:contract packages/permissions/test/contract/system-importers.test.ts`: `Tests 10 passed`, exit 0. `node tools/checks/frozen.mjs`: `frozen ok: 52 frozen files match the manifest`, exit 0. No frozen file changed, and no file of `packages/server/src/integrations/` imports `@erp/records/system`.
- `pnpm kpi:k1 --gate` (in the background): `K1: 0 leaks (1506 cases, 0 failed; tenant tables covered 67 of 67; tenant procedures covered 131 of 131; tenant jobs covered 33 of 33)`, exit 0.

## What was built

- `packages/server/src/integrations/rules.ts`: `SyncRule` (mapping read with `parseMapping`, conditions with `parseExpr`), `readRule`, `activeRulesFor` (through `db.read`).
- `packages/server/src/integrations/records.ts`:
  - `ruleStore(db, rule, requestId)` calls `principalOf(db, { kind: 'role', userId: null, roleId }, requestId)`. It returns the role's `RunPrincipal` (`store`, `policy`, `actor`).
  - `readForRule` reads with `store.get`. A `ForbiddenError` or `NotFoundError` (a type the role cannot read, or a type that is gone) gives null. It then runs `evaluate` on the type from `visibleSchema(published schema, hiddenFor({ policy }))` with scope `{ user: { id: null }, now }`. An `ExprError` gives null and is logged by code only.
- `packages/server/src/integrations/plan.ts`:
  - `planRecordEvent(ctx, event, features)` skips a rule whose connector feature is off, and treats a missing connection or unknown connector as off. It also skips a rule whose role is gone (`role_gone`) and goes on with the others.
  - All inserts go into one `ctx.commit` (action `integrations.plan`): `on conflict (tenant_id, rule_id, idempotency_key) do nothing returning id`. Each inserted row gets one `integrations.event.planned { id }`, and the commit always names `integrations.plan.done { typeId, id, planned }`.
- `packages/server/src/integrations/jobs.ts`: `registerIntegrationJobs()` defines `integrations.plan` on queue `automation`, takes events with `onEvent('record.*')`, and uses `payloadOf`, now exported from `workflows-trigger.ts`. It is listed in `registerServerJobs()`.
- Feature key `integrations.core` (off) is in `packages/config/src/features.ts`.
- Topics: the job reads `record.created` and `record.updated` (singular, as `workflows-trigger.ts` reads them). The spec's `records.*` is a slip. The test shows that a `records.created` event plans nothing.

Reuse (rules 14 and 15): nothing here is generic, so I ran no package search. The code reuses `principalOf`, `buildServicePolicy`, `store.get`, `evaluate`/`parseExpr`, `visibleSchema`, `hiddenFor`, `payloadOf`, `onEvent`, `readConnection`/`getConnector` and `parseMapping`. From the owner's `packages/integrations/src/server/plan.ts`, only the rule in `insertDeliveries` was ported: the idempotency key per event and target, and insert on conflict do nothing. It has a `THIRD_PARTY.md` row. The three required reuse lines are in `docs/DECISIONS.md`.

## Deviations

- **Job feature.** The job's feature is `core`, not `integrations.core`, and the handler checks `integrations.core` first, through the shared 30 s reader of the tenant's state. This is what `workflows.trigger` does with `workflows.core`.
  - Why: with job feature `integrations.core`, every record save in a tenant without the key ended `integrations.plan skipped`, and KINB1 (another track's test: every run of a save ends `done`) failed in `pnpm verify`.
  - Effect: a tenant without the key still reads and writes nothing. The test seam is `integrationJobHooks.runtime`. Recorded in DECISIONS.
- **`planRecordEvent` takes a third argument, `features`.** The job has already read the tenant's features and passes them in, so the function does not read them again.
- **`ruleStore` returns the role's `RunPrincipal`**, not only the store. `readForRule` needs the `policy` to build the visible type. The `store` is the record store the brief asks for.
- **No commit when no rule read the record.** If no rule of the type is active, or every rule drops out before the insert (feature off, role gone, record unreadable, condition false), nothing is committed, as `workflows.trigger` does when nothing matches. Once any rule has read the record, the commit always happens and names `integrations.plan.done`, so a repeated event plans nothing and still commits.
- **Only rows inserted now are returned and announced**, through `returning`. The source also returned rows that were already pending. Returning them would send a second `integrations.event.planned` for a repeated event, which this step forbids.
- **A stored rule whose mapping or conditions no longer parse counts as no rule**: `readRule` gives null and the rule is logged by id. Recorded in DECISIONS.
- **`workflows-trigger.ts`:** besides the word `export`, biome wrapped the signature of `payloadOf` over three lines, because the line passed 100 characters. The code is unchanged.
- **`packages/api-contract/test/contract.test.ts`** (outside Owns) now lists `integrations.core` in the ordered key list. That test lists every feature key, and TINTS05–07 changed it the same way.

## Skipped

None. No live check belongs to this step.

## UI deferred

None. The step adds no screen.
