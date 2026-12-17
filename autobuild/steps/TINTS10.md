# TINTS10 · Procedures `integrations.rules.list/create/update/remove` and the save check

## Outcome

Administrators manage sync rules through the API, and a rule can never push what its saver
could not read (`autobuild/SPEC.md` Q37.76, Q37.72). Four procedures in
`packages/api-contract/src/contract/integrations.ts` (new; registered in `contract/index.ts`),
each `meta { feature: 'integrations.core', scope: 'tenant', grant: 'config.edit.workflows',
effect }` (`docs/HOWTO.md` "Set `effect` on a new procedure"), handlers in
`packages/server/src/procedures/integrations.ts` (registered in `procedures/index.ts`; it imports
the adapters through `packages/server/src/integrations/adapters/index.ts`):

- `integrations.rules.list` (read): the tenant's rules (id, name, connection id, object, type id,
  events, role id, mapping, conditions, active, version, updated at). No secret, no record value.
- `integrations.rules.create` (change) `{ id?, name, connectionId, object, typeId, events,
  roleId, mapping, conditions?, active? }` and `integrations.rules.update` (change) `{ id,
  version, name?, events?, roleId?, mapping?, conditions?, active? }`. **The save check**, every
  failure a `VALIDATION` issue `{ path, code }`:
  1. the connection is the tenant's (`readConnection`; another tenant's id is simply not found:
     `connection_missing`), its connector has an adapter (`adapterForConnector`) with the object
     `object`, and the connector's feature (`integrations.<vendor>`) is on for the tenant
     (`feature_off`);
  2. the type is in the published schema; the role is a live role of the published
     configuration (`role_gone`); the role reads the type at all (`hiddenFor` over
     `buildServicePolicy([role])` with field `''` true → `role_reads_nothing`: a role whose rule
     for the type is never true, as permissions.md §2.11 builds service policies);
  3. `mappingIssues` (TINTS03) empty with `hidden(t, f)` = hidden for the saver **or** hidden for
     the role (`hiddenFor` of `packages/server/src/workflows/publish-check.ts` over the saver's
     policy and over the role's service policy);
  4. the conditions: `parseExpr`, then `evaluate(expr, { type: visibleType, row: { values: {} } },
     scope)` of `@erp/records/expr`, where `visibleType` is the type of `visibleSchema(schema,
     hidden)` (exported by `packages/server/src/procedures/workflows.ts`) with the same `hidden`:
     the record store's own checker (`checkExpr` inside `evaluate`) refuses a hidden or unknown
     field (`unknown_field`), a type mismatch and an operator not allowed, with its `reason` as
     the code, path `conditions`. No second condition checker is written;
  5. the saver holds all of the role, exactly as `workflowCheck` decides it in
     `publish-check.ts` (around line 684): `[...coverIssues(holder, def), ...conditionIssues(holder,
     def)]` (`conditionIssues` is publish-check's exported one) empty, else `run_as_exceeds`; the
     holder built as `workflows.check` builds it (`publishedHolder`, `holderAttributes`,
     `getUserRoleIds`; a staff actor as there).
  `update` refuses a change of `connectionId`, `object` or `typeId` (they are not in its input;
  a vendor id kept on the journal belongs to one connection, object and type: make a new rule).
  Writes through `commitChange` (audit actions `integrations.rule.create`, `.update`, `.remove`,
  events `integrations.rule.saved { id }` / `integrations.rule.removed { id }`, `created_by` the
  saver), version checked (`CONFLICT`).
- `integrations.rules.remove` (change) `{ id, version }`; its journal rows stay (history).

Also: `packages/server/test/isolation-inputs/integrations.ts` (these four procedures, with B's
rule and connection ids swapped in), `integrations.rules.list` in the read list of
`packages/server/test/billing-stage/matrix.test.ts`, and `packages/api-contract/test/contract.test.ts`
if it lists procedures. Tests `packages/server/test/procedures/integrations-rules.test.ts`.

## Rules for this step

- **Reuse before port** (builder rule 15): the save check uses `hiddenFor`, `visibleSchema`,
  `coverIssues`, publish-check's `conditionIssues`, `publishedHolder` and `evaluate`; do not port
  the source's `server/service.ts` (its connection, OAuth and webhook-target service: main has
  `connections.*`). Write at the end of `docs/DECISIONS.md` (one line each):
  `- TINTS10: reuse existing workflow publish-check helpers (hiddenFor, visibleSchema, coverIssues, conditionIssues, publishedHolder) instead of port of the source's service.ts checks`,
  `- TINTS10: reuse existing record store expression checker (evaluate of @erp/records/expr) instead of a condition checker of our own`.
  A duplicate of existing code is a MUST finding for the reviewer.
- Builder rule 14 (nothing generic); no own AI harness; no UI (rule 16): the screens go to
  `autobuild/UI_DEFERRED.md` in TINTS15; `e2e/**` untouched. Quote your `pnpm verify` wall time.

## Read

- `packages/api-contract/src/contract/connections.ts`, `packages/server/src/procedures/connections.ts` (the shape to copy)
- `packages/server/src/procedures/workflows.ts` lines 80–110 and 540–575; `packages/server/src/workflows/publish-check.ts` lines 55–100, 125–140, 215–240, 670–695
- `packages/server/src/integrations/{mapping,records,rules,registry}.ts`
- `packages/server/test/isolation-inputs/connections.ts`, `packages/server/test/procedures/connections.test.ts` lines 1–80

## Owns

- `packages/api-contract/src/contract/{integrations,index}.ts`, `packages/server/src/procedures/{integrations,index}.ts`
- `packages/server/test/procedures/integrations-rules.test.ts`, `packages/server/test/isolation-inputs/integrations.ts`
- `packages/server/test/billing-stage/matrix.test.ts` (the read list), `packages/api-contract/test/contract.test.ts` (its list, if any)
- `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `packages/server/src/workflows/**`, `packages/server/src/procedures/workflows.ts`,
  `packages/permissions/src/**`; `packages/server/src/integrations/**` but for a bug you prove
  with a test; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/procedures/integrations-rules.test.ts packages/api-contract/test/contract.test.ts`
  passes: each procedure's valid call; a mapping or condition naming a field hidden from the saver,
  and one hidden from the role, refused `unknown_field`; a type-mismatched condition refused; a
  saver who does not hold all of the role refused `run_as_exceeds`, also when only the role's
  conditions exceed (the `conditionIssues` half); B's connection refused; a vendor feature off
  refused; `role_reads_nothing`; `update` cannot change connection, object or type; no answer
  holds a token
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts` passes
- `pnpm check` passes (feature keys)
- `pnpm kpi:k1 --gate` passes with the four procedures covered (run it in the background)

## Out of scope

- `rules.test`, `events.list`, `events.retry` (TINTS11); the attack suite (TINTS12).

## For the reviewer (independent: you did not see the work)

This changes permissions (who may make the platform push which fields outside). Check the save
check cannot be passed with a field hidden from the saver or the role, with a role wider than the
saver (both halves), with another tenant's connection, or by an update that moves the rule;
nothing returns a token. Flag any duplicate of existing code as a MUST. Always write
`autobuild/reports/TINTS10.review.md`, even with no findings. Do not read
`autobuild/reports/TINTS10.md` before you have formed your own findings. Then append one row to
the table of `autobuild/FABLE_OWED.md`, in its format:
`| TINT | TINTS10 | independent review of integrations.rules.* and the save check (permissions: hidden fields, role cover) done on Opus at high; Fable second look owed | git log --oneline --grep '^TINTS10' |`.
