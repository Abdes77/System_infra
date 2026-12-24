# TS9BS10 · The request path and the block hook

## Outcome

`records.totals` answers from stored totals for a signed-in person of a tenant with the key, with the time of the answer; a person who may
change pages sees, in a preview, why a total is still computed on the records. The data of both reaches the block hook, and an open page keeps
asking for a total that came from stored totals, so an old number does not stay on screen. No visual changes.

## Read

- autobuild/steps/TS9B-common.md (all of it; section 2 items 11 to 13)
- packages/server/src/context.ts (whole), packages/server/src/procedures/records.ts (`totals`), packages/server/src/money/convert-totals.ts (the end)
- packages/server/test/feed/totals.test.ts (a tenant with features, sessions, the totals memory), packages/server/test/permissions/preview-roles.test.ts (previews), packages/server/test/money/convert-totals.test.ts (set-up of a conversion)
- packages/blocks/src/hooks.ts (`TotalsState`), `useTotalsImpl` in packages/runtime/src/data/RuntimeDataProvider.tsx, packages/runtime/test/data/totals-then-by.test.ts and reads.test.tsx
- packages/runtime/src/data/cache.ts (`gateFeedPolling`: with the change feed on nothing is polled), feed.ts lines 20 to 40 and 155 to 250 (a total is re-read when an answer names its type), queries.ts (`totalsOptions`), packages/runtime/test/data/changes.test.tsx and polling.test.tsx
- `grep -rn "accessFor(\|recipientAccess(" packages/server/src` (who else builds a member's store)

## Owns

- packages/server/src/context.ts, packages/blocks/src/hooks.ts, packages/runtime/src/data/RuntimeDataProvider.tsx, queries.ts, cache.ts (this only)
- packages/server/test/totals/request.test.ts, packages/runtime/test/data/totals-stored.test.tsx

## Do not change

- packages/blocks/src/blocks (no visual), packages/records/src, contract tests

## Interfaces

- `accessFor` gives the store `rollups: true` only when the input comes from a request (the mark `withAccess` sets today as `sharedTotals`; widen its comment or its name, one mark, not two) and the tenant has `totals.rollups`; and `explainTotals: true` only when, besides, `isPreview`
  is true (the published grants decide that, in `previewOptions`). A job, the portal and the public API get neither.
- `records.totals` returns `computedAt` and `advice` as the store gives them, also with `convert` (it spreads the store's result today: prove it).
- `TotalsState` gains `computedAt?: string` and `advice?: { reason: ... }`, passed by `useTotalsImpl` when present, absent otherwise. Labels, times and notes are deferred to `autobuild/UI_DEFERRED.md`.
- **Re-reading.** Why: a save is announced by the feed and the total is read again before the upkeep ran; it comes from stored rows with a `computedAt` before the save, and no later signal follows (`totals.synced` names nothing to clients), so the old number would stay until the type changes again. So a totals query whose last answer has `computedAt` keeps the interval `POLL_MS` also while the feed is on; an answer
  without it ends the interval. Every other query stays unpolled as today, and a hidden tab asks nothing. The key of the query and what is drawn do not change.

## Tests, names with these tags, through the real request path with sessions

- `key-off:` a tenant without the key with built rollups: no `computedAt`, no `advice`, the live answer
- `preview-advice:` a preview by a holder of a `config.*` grant gets the reason; `no-advice:` the same header sent by a member without a grant, and a normal request of the grant holder, get none
- `role-published:` a publish narrows a role's read rule after the rollup was built: the person's next answer is their live answer under the new rule; the same when their role assignment changes (the role cache is reset as other tests do)
- `field-hidden-published:` a publish hides the measured field: the same request is now refused as `unknown_field`, also for a total kept in the totals memory
- `convert-passes:` a converted total keeps `computedAt` and equals the converted live total
- `jobs-live:` a store built as `recipientAccess` builds it has no `computedAt`
- `stale-total-followed:` (runtime, feed on, fake timers) a change is announced, the re-read answers with an old `computedAt`, no further change comes: after `POLL_MS` the total is asked again and the screen has the new number; `live-total-unpolled:` a total without `computedAt` and a list are not asked again
- `hook:` (runtime) `useTotals` gives both members when the server sent them and has neither key otherwise

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s10` passes
- `pnpm test packages/blocks packages/runtime packages/server/test/feed packages/server/test/permissions packages/server/test/money` passes
- `pnpm check` passes (`contract`: the output only gained optional members)
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`

## Out of scope

- `TotalsNote.tsx`, catalog texts, any block component.
