STATUS: DONE

# TS9BS10: The request path, the block hook and the open page

## What was built

- `packages/server/src/context.ts`: `accessFor` gives the record store `rollups: true` only for a request (`fromRequest`, set by `withAccess` alone) of a tenant with `totals.rollups`, and `explainTotals: true` only when that request is also a preview (`previewOptions`, on the published grants).
- `records.totals`: no code change. It returns the store's result as it is, and `convertedTotals` spreads it, so `computedAt` and `advice` pass with and without `convert` (proven by `convert-passes:`).
- `packages/blocks/src/hooks.ts`: `TotalsState.computedAt?` and `advice?` (`TotalsAdviceReason`). `useTotalsImpl` passes each only when the server sent it.
- `packages/runtime/src/data/cache.ts`: while the change feed runs, a totals query whose last answer has `computedAt` keeps the `POLL_MS` interval. An answer without it ends the interval. Every other query stays unpolled, a hidden tab asks nothing, and keys and what is drawn are unchanged.
- Tests: `packages/server/test/totals/request.test.ts` (8, through sessions) and `packages/runtime/test/data/totals-stored.test.tsx` (5).

## Done when

1. `node autobuild/steps/ts9b-checks.mjs cases s10` passes.
   Output: `ts9b-checks cases s10: ok`
2. `pnpm test packages/blocks packages/runtime packages/server/test/feed packages/server/test/permissions packages/server/test/money` passes.
   Output: `Test Files  123 passed (123)`, `Tests  1789 passed (1789)`
3. `pnpm check` passes (run as `node tools/verify.mjs --only check`, and again inside the full verify).
   Output: `check ok: ... contract, public-api, ... rollup-importers, ...`, `verify: pnpm check ok in 94.9 s`
4. Full verify, run alone to its end on the finished code (`.tmp/ts9b-verify.log`).
   Output: `Tests  57901 passed | 48 skipped (57949)`, `verify: ok in 1608.7 s`, `TS9B-EXIT 0`

Verify: exit 0

The stale-total tests were also run once with the change in `cache.ts` taken out: `stale-total-followed:` and `live-total-unpolled: the first answer without computedAt ends the interval` failed, and passed again with it.

Reused:
- `previewOptions` and `accessFor` (the one preview decision and the one way a member's store is built)
- the store options `rollups` and `explainTotals`, which lead to `totalsWithRollups` (TS9BS06)
- `convertedTotals`, `recipientAccess`, `POLL_MS`, the polling switch `gateFeedPolling`
- in the tests: `definition`, `startRollup`, `buildAll`, `runPass` (records rollup support), `rollupsOf`, `crmWorkspace`, `overrideFeatures`, `setRate`, `fakeApi`, `TotalsProbe`
- no registry search: the step is platform code only (rule 14)

Deviations:
- `sharedTotals` is renamed `fromRequest` (still one mark), as the brief allows.
- The advice reasons are written as a type in `@erp/blocks` (`TotalsAdviceReason`) instead of imported: blocks may import only `@erp/records/expr` and `/model`, and `packages/records/src` is frozen. A new reason in the API fails the typecheck in the runtime.
- Within the brief's rule "a request answers from stored totals", `print.preview`, `print.emailPreview` and the chat's totals tool read through the request's store too, so they can now answer from stored totals (at most 120 s old). The printed file is made by a job and stays live, and the preview shows no "as of" until TS9C. Recorded in `docs/DECISIONS.md`.
- The brief names the portal and the public API: neither builds a member's store today (`accessFor` and `withAccess` have no such caller), so there is no test for them. Both get neither option unless they set `fromRequest`.

UI left out (rule 16): none new. `TotalsNote.tsx` and its catalog texts are already in `autobuild/UI_DEFERRED.md` (TS9BS13 (part)), and use `useTotals` (`computedAt`, `advice`).

Skipped: none
