# TINTS08 · Reading records as the rule's role, and the planning job `integrations.plan`

## Outcome

When a record is created or changed, each active sync rule of its type whose conditions hold
gets exactly one journal row, however often the event is delivered (`autobuild/SPEC.md` Q37.74).

1. **Reading as the rule's role** `packages/server/src/integrations/records.ts`:
   `ruleStore(db, rule, requestId)` returns the record store of the rule's role through
   `principalOf(db, { kind: 'role', userId: null, roleId: rule.roleId }, requestId)` of
   `packages/server/src/workflows/principal.ts` (the published configuration's live role,
   `buildServicePolicy([role])`, an actor with no user): the store a workflow that runs as a role
   reads with. Hidden fields of that role are never in a row (permissions.md §3.4), its read rule
   applies (§3.2), a role that is gone throws `RunFailure('role_gone')`.
   `readForRule(db, rule, recordId, requestId) → RecordRow | null`: `store.get(rule.typeId,
   recordId)` on that store (as `packages/server/src/workflows/plans.ts` reads a trigger record,
   around line 349; a lookup by id, never a filtered `list`, which the large-list guard of
   records.md §6.13 can refuse on a big type), then the rule's conditions evaluated in memory with
   `evaluate(expr, { type, row }, scope)` of `@erp/records/expr` (records.md §4.7). `type` is the
   rule's type in `visibleSchema(schema, hiddenFor({ policy: principal.policy }))` (the published
   schema from `publishedConfig` of `principal.ts` and `toSchemaView`; `visibleSchema` of
   `procedures/workflows.ts`, `hiddenFor` of `workflows/publish-check.ts`): the same visible type
   the save check of TINTS10 uses, so a condition on a field the role hides throws
   `unknown_field`. Scope `{ user: { id: null }, now }`. Null when the record is gone, unreadable
   for the role or the conditions are false; an `ExprError` (a field hidden or removed since the
   save) is null too, logged by code only: the record is not pushed.
   **This is a reuse decision**: the spec asked for a system store on `systemPolicy()` added to
   `docs/contracts/permissions.md` §6.1 and `system-importers.allow.json`; the role store gives the
   same reading with hidden fields and read rules enforced by the record store itself, so no file
   of `packages/server/src/integrations/` imports `@erp/records/system`, and no frozen contract
   changes. Write at the end of `docs/DECISIONS.md`:
   `- TINTS08: reuse existing workflow role principal (principalOf, buildServicePolicy) instead of port of a system store on systemPolicy(); permissions.md §6.1 and system-importers.allow.json stay unchanged`.
2. **Rules** `packages/server/src/integrations/rules.ts`: `SyncRule` (the row of
   `tenant.integration_sync_rules` of TINTS01, mapping parsed with `parseMapping`, conditions with
   `parseExpr`), `activeRulesFor(db, typeId, event)` (a read through `db.read`, active rules of
   the type whose `events` hold the event), `readRule(db, id)`.
3. **Planning** `packages/server/src/integrations/plan.ts`: `planRecordEvent(ctx, event)`:
   for each active rule of the type and event whose connection's connector feature is on for the
   tenant (`readConnection`, `getConnector(...).feature` in the tenant's features; off: the rule
   is skipped, nothing planned), `readForRule`; when a row comes back, one journal
   row (`newId()`, `state 'pending'`, `event`, `type_id`, `record_id`, `idempotency_key` =
   `<event id>:<rule id>`), inserted `on conflict (tenant_id, rule_id, idempotency_key) do
   nothing`, and for each row actually inserted the outbox event `integrations.event.planned {
   id }` (ids only), all in the job's one `ctx.commit` (audit action `integrations.plan`). That
   commit **always** also names the event `integrations.plan.done { typeId, id, planned }` (ids and
   a count; no job takes it), because `commitChange` refuses a change with no event
   (`packages/db/src/write-path.ts`, `writeOutbox`): a repeated event plans nothing and still
   commits. (The "always one event" pattern of `workflows-trigger.ts`.) A rule whose role is gone
   plans nothing for that rule and the others go on.
4. **The job** `packages/server/src/integrations/jobs.ts`: `registerIntegrationJobs()` defines
   `integrations.plan` (queue `automation`, feature `integrations.core`) and takes the events with
   `onEvent('record.*', job)` as `packages/server/src/jobs/workflows-trigger.ts` does: only
   `record.created` and `record.updated` with a payload `{ typeId, id, version }`, checked by
   `payloadOf` of `workflows-trigger.ts`, which this step exports there and imports (no copy);
   anything else does nothing. Listed in `registerServerJobs()`
   (`packages/server/src/jobs/index.ts`). Feature key `integrations.core` added to
   `packages/config/src/features.ts` (off). Isolation entry in
   `packages/server/test/isolation-jobs/integrations.ts` (`docs/HOWTO.md` "Add a job" step 5):
   events of A, and the same events naming B's and C's record ids.

The topics are `record.created` and `record.updated` (singular, as `workflows-trigger.ts` reads
them); the spec's `records.*` is a slip; say so in the report.

## Rules for this step

- **Reuse before port** (builder rule 15): import `principalOf`, `store.get`, `evaluate` and `payloadOf`;
  do not port the source's `server/plan.ts` settings logic (`crmWanted`, `EVENT_OPTION`,
  `sync_events`, `minimum_score`, webhook targets). Port from `server/plan.ts` only its rule
  "idempotency key per event and target, insert on conflict do nothing, return only rows still
  pending" (adapted; `THIRD_PARTY.md` row for `packages/server/src/integrations/plan.ts`). Also
  write `- TINTS08: reuse existing record store JSON conditions and evaluate (records.md §4) instead of port of the source's sync settings (sync_events, minimum_score)`
  and `- TINTS08: reuse existing onEvent('record.*') of the job worker instead of port of the source's lead-event functions`.
  A duplicate of existing code is a MUST finding for the reviewer.
- Builder rule 14 (nothing generic to search here); no own AI harness; no UI (rule 16); `e2e/**` untouched. Quote your `pnpm verify` wall time in the report.

## Read

- `docs/HOWTO.md` "Add a job", "React to an event"
- `packages/server/src/workflows/principal.ts` (whole), `packages/server/src/jobs/workflows-trigger.ts` lines 1–80 and 140–160, `packages/server/src/workflows/plans.ts` lines 335–360
- `docs/contracts/permissions.md` §3, §6 (read only); `docs/contracts/records.md` §4.1, §4.5, §4.7, §6.13
- `packages/server/test/isolation-jobs/README.md`, `packages/server/test/isolation-jobs/inbox.ts`
- the source's `packages/integrations/src/server/plan.ts` lines 1–130

## Owns

- `packages/server/src/integrations/{records,rules,plan,jobs}.ts`, `packages/server/src/jobs/index.ts` (one line), `packages/config/src/features.ts` (one key)
- `packages/server/src/jobs/workflows-trigger.ts` (the word `export` before `payloadOf`, nothing else)
- `packages/server/test/integrations/{records,plan}.test.ts`, `packages/server/test/isolation-jobs/integrations.ts`
- `THIRD_PARTY.md`, `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file (`docs/contracts/**`, `packages/permissions/test/contract/**` included:
  nothing of this step needs them); `packages/server/src/workflows/**`; `packages/server/src/integrations/{adapter,common,registry,mapping}.ts` and the adapters; `e2e/**`.

## Interfaces

- Provides `ruleStore`, `readForRule`, `SyncRule`, `readRule`, `activeRulesFor`, the event
  `integrations.event.planned` and `registerIntegrationJobs` to TINTS09 (which adds
  `integrations.deliver` and `integrations.sweep` to the same register function), TINTS10 and TINTS11.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/integrations/records.test.ts packages/server/test/integrations/plan.test.ts`
  passes: a field the role hides is absent from the row; a record the role's read rule excludes
  is null; a false condition is null; a condition on a hidden field is null; a gone role plans
  nothing for its rule only; one event with two matching rules gives two rows; the same event
  delivered twice gives no new row and no second `integrations.event.planned`; `deleted` and other
  topics plan nothing; an inactive rule, a rule of another event and a rule whose vendor feature
  is off plan nothing; with `setGuardLimits` (of `@erp/records`) set very low, reading a record
  of a large type still works (a lookup, never a guarded list); every commit names an event
- `pnpm test packages/server/test/isolation/jobs.test.ts` passes, with `tenant job integrations.plan: …`
- `pnpm test:contract packages/permissions/test/contract/system-importers.test.ts` and `node tools/checks/frozen.mjs` pass unchanged
- `pnpm kpi:k1 --gate` passes with `tenant jobs covered n of n` (run it in the background)

## Out of scope

- Delivery (TINTS09); procedures and the save checks (TINTS10, TINTS11).

## For the reviewer (independent: you did not see the work)

This changes tenant isolation and how records are read without a member (permissions). Check:
the store is the role principal's and nothing imports `@erp/records/system`; a record id of
another tenant plans nothing; the idempotency key and the conflict clause make a repeated event
plan nothing; no record value is in the journal, the event or the audit row. Flag any duplicate
of existing code as a MUST. Always write `autobuild/reports/TINTS08.review.md`, even with no
findings. Do not read `autobuild/reports/TINTS08.md` before you have formed
your own findings. Then append one row to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TINT | TINTS08 | independent review of reading records as the rule's role and integrations.plan (tenant isolation, hidden fields) done on Opus at high; Fable second look owed | git log --oneline --grep '^TINTS08' |`.
