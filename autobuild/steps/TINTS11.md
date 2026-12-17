# TINTS11 · Procedures `integrations.rules.test`, `integrations.events.list` and `.retry`

## Outcome

Administrators try a rule on one record and read and retry deliveries, and no answer reveals a
record the caller cannot read (`autobuild/SPEC.md` Q37.76). Three procedures added to
`packages/api-contract/src/contract/integrations.ts` and `packages/server/src/procedures/integrations.ts`
(TINTS10's files; same `meta` shape: feature `integrations.core`, grant `config.edit.workflows`):

- `integrations.rules.test` (change) `{ id, recordId, dry }`: the record read through the
  caller's own `ctx.store` (`get`; not readable: `NOT_FOUND`) **and** through the rule's role
  (`readForRule`, TINTS08; null: answer `{ ok: false, code: 'record_unavailable' }`, or
  `role_reads_nothing` / `role_gone` when that is why). `dry`: answers the mapped fields of
  `applyMapping` (TINTS03) over the role's row **with every field hidden from the caller removed
  first** (a tester who cannot see field F never gets F, though the role can), and the
  `mappingIssues`; nothing sent. Not dry: one slot of the connections' hourly test limit, through
  `takeTestSlot` of `packages/server/src/procedures/connections.ts` (export it there, no copy) and
  `recentTestCount` / `MAX_TESTS_PER_HOUR` as `connections.test` uses them (a `VALIDATION`
  issue `{ path: 'id', code: 'rate_limited' }` as there when none is left); then a journal row (`newId()`, `event 'test'`, key
  `test:<newId()>`, `pending`) in a `commitChange` (event `integrations.event.test { id }`), and
  `deliverOnce` (TINTS09) on it at once, synchronously; `deliverOnce` itself records a row of
  event `test` with call source `test` (TINTS09 step 6), so the call counts against the hourly test limit and the
  journal row holds its outcome and vendor id (which later pushes of the rule reuse, TINTS09
  step 5). Answers `{ ok, state, code?, externalId? }`.
- `integrations.events.list` (read) `{ ruleId?, state?, cursor?, limit ≤ 100 }`: the journal,
  newest first; **ids re-checked**: a row is answered only when `ctx.store.getMany(typeId, ids)`
  returned its record in this call (permissions.md §5.2, as the inbox answers delivery state),
  others are left out without a trace (the cursor included). Fields: id, rule id, record id,
  event, state, attempts, external id, error code, next attempt, sent at, created at.
- `integrations.events.retry` (change) `{ id }`: for a `failed` row whose record the caller can
  read (`ctx.store.get`), a **new** journal row (same rule, record, type and event, key
  `retry:<newId()>`, `pending`, its own `created_at`, so its 24 hours start now) with the event
  `integrations.event.planned { id }`; the failed row stays as history. Any other state is
  `CONFLICT`; another tenant's id, or a record the caller cannot read, `NOT_FOUND`.

Also: the three procedures in `packages/server/test/isolation-inputs/integrations.ts` (B's rule,
event and record ids swapped in), `integrations.events.list` in the read list of
`packages/server/test/billing-stage/matrix.test.ts`. Tests
`packages/server/test/procedures/integrations-events.test.ts`.

## Rules for this step

- **Reuse before port** (builder rule 15): reuse `takeTestSlot`, `recentTestCount`,
  `MAX_TESTS_PER_HOUR`, `deliverOnce`, `readForRule`, `applyMapping`, `hiddenFor`; nothing of the
  source's `service.ts` (its `DeliveryView` shape may guide the list answer). Write at the end of
  `docs/DECISIONS.md`:
  `- TINTS11: reuse existing connections test limit (takeTestSlot, recentTestCount, MAX_TESTS_PER_HOUR) and deliverOnce instead of a test path of our own`.
  A duplicate of existing code is a MUST finding for the reviewer.
- Builder rule 14 (nothing generic); no own AI harness; no UI (rule 16); `e2e/**` untouched.
  Quote your `pnpm verify` wall time.

## Read

- `packages/server/src/procedures/connections.ts` lines 50–150 (`takeTestSlot`, `connections.test`)
- `packages/server/src/procedures/integrations.ts`, `packages/api-contract/src/contract/integrations.ts` (TINTS10)
- `packages/server/src/integrations/{deliver,records,mapping}.ts`
- `packages/server/src/inbox/leads.ts`: how state is answered only for ids the store returned (grep `getMany`)

## Owns

- `packages/api-contract/src/contract/integrations.ts`, `packages/server/src/procedures/integrations.ts` (the three procedures)
- `packages/server/src/procedures/connections.ts` (`export` before `takeTestSlot`, nothing else)
- `packages/server/test/procedures/integrations-events.test.ts`, `packages/server/test/isolation-inputs/integrations.ts` (additions)
- `packages/server/test/billing-stage/matrix.test.ts` (the read list), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `packages/server/src/workflows/**`, `packages/permissions/src/**`; the save
  check of TINTS10 and its tests; `packages/server/src/integrations/**` but for a bug you prove
  with a test; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/procedures/integrations-events.test.ts packages/server/test/procedures/integrations-rules.test.ts packages/server/test/procedures/connections.test.ts` passes:
  dry test never returns a field hidden from the caller; a real test pushes once with call source
  `test`, writes its journal row, and the next test past the hourly limit is refused; a test row's
  vendor id is reused by the next push; `events.list` leaves out rows of records the caller
  cannot read (cursor too); `events.retry` of a non-failed row `CONFLICT`, of a failed one makes
  a new row and an event; B's ids `NOT_FOUND`; no answer holds a token
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts` passes
- `pnpm kpi:k1 --gate` passes with all seven `integrations.*` procedures covered (run it in the background)

## Out of scope

- The attack suite (TINTS12); screens (UI_DEFERRED, TINTS15).

## For the reviewer

Check ids are re-checked before journal rows are answered, tested or retried; the dry answer
removes fields hidden from the caller; the test limit is the connections' own; nothing returns a
token. Flag any duplicate of existing code as a MUST. Always write
`autobuild/reports/TINTS11.review.md`, even with no findings.
