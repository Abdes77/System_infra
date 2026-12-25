# Review of TS6AS07a

## Problems found

1. **Duplicate code (MUST, fixed).** `hostingRefusalResponse` in `packages/server/src/middleware/hosting.ts`
   built its own oRPC-shaped error body (`{ json: { defined, code, status, message, data }, meta: [] }`).
   `errorResponse` in `packages/server/src/middleware/errors.ts` already builds exactly that.
   Change: `hostingRefusalResponse` now calls `errorResponse('TENANT_MOVING', { retryAfterSeconds: 30 }, requestId)`
   and only adds `cache-control: no-store` and `Retry-After: 30`. The answer is unchanged. The existing route
   cases in `packages/server/test/request-path/tenant-moving.test.ts` (refusal and mismatch thrown outside a procedure,
   answered by `app.onError`) cover it, so no new test was needed.

2. **Minor, no change.** `withRetryAfter` matches a refusal to its answer by request id, held in a set at module level.
   A caller may set `x-request-id`. If two calls running at the same time share an id, a `Retry-After` header could land
   on the wrong one of the two answers. Only that caller's own answers are affected. No body changes and no data is
   exposed. Each id leaves the set as soon as its answer is built: no path in either API adds an id without
   reading it back, so the set cannot grow without limit.

## What was checked

- Every refusal path gives the same answer: 503 `TENANT_MOVING`, `{ retryAfterSeconds: 30 }`, `Retry-After: 30`,
  not reported. The paths are a procedure handler (oRPC interceptor), item 8 `withAccess` and other routes
  (`app.onError`), and staff procedures and staff `onError` (same functions in `packages/server-admin/src/app.ts`).
  - The refusal is checked before reporting in both interceptors.
  - `DatabaseMismatchError` is logged once (interceptor, or `onError`, never both), reported, and answered as a 500.
  - The `db.mismatch` line holds only `routedId` and `ownId`.
- There is one mapping, exported from `@erp/server` and used by both APIs. No other `RPCHandler` or `OpenAPIHandler`
  exists in either server.
- `ERRORS.TENANT_MOVING` matches the brief.
- `contract.test.ts` only gained `TENANT_MOVING: 503,`.
- No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed.
- Client side:
  - `errorKey` maps the code to `error.moving` and `startErrorKey` to `moving`. Only `startErrorKey` changed in `OpenPageProvider.tsx`.
  - The keys exist in `en.json` and `ar-XB.json`. Running `pnpm i18n:test-language` again reproduces `ar-XB.json` byte for byte.
  - No caller of `toDataError` picks a catalog key per code. The surfaces left out are listed in `docs/DECISIONS.md` (TS6AS07 lines).
- No UI was added and no file under `apps/` changed. The `UI_DEFERRED` line is in the step report.
- Tests drive real procedures on hosting rows set through `hosting.set_state` (own tenant only), and they assert
  status, header, body, reporting and the log line. None is weakened.
- Nothing was copied, so `THIRD_PARTY.md` needs no new row.

## Commands run

- `pnpm test packages/server/test/request-path packages/server-admin/test/hosting-refusal.test.ts packages/api-contract packages/blocks/test/chat packages/runtime/test`: 44 files, 514 tests passed.
- `pnpm verify`: exit 0 (911 files passed, 32653 tests passed).
