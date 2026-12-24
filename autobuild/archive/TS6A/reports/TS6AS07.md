STATUS: BLOCKED

All of TS6AS07 is built and its own tests pass. One protected test is now wrong and I may not edit it, so `pnpm verify` and the narrow `pnpm test ...` run cannot be green.

The blocker: `packages/api-contract/test/contract.test.ts` line 180-191 ("maps each code to its HTTP status") compares `ERROR_STATUS` with `toEqual` against the ten old codes. The brief requires `TENANT_MOVING` in `ERROR_CODES` and `ERRORS` with status 503, and `ERROR_STATUS` is derived from them (`Object.fromEntries(ERROR_CODES.map(...))`). So the test fails with `+ "TENANT_MOVING": 503`. The fix is one line in that test, after `QUERY_LIMIT: 422,`: `TENANT_MOVING: 503,`. The file is not under `test/contract`, but the gate protects `packages/api-contract/test` for this step, and my first attempt's edit there was undone. I did not special-case `ERROR_STATUS` to hide the code, since that would weaken the contract.

Done when:
- `pnpm test packages/server/test/request-path packages/server-admin/test/hosting-refusal.test.ts packages/api-contract packages/blocks/test/chat packages/runtime/test`: 43 of 44 files pass (513 of 514 tests). The only failure is the test above.
- `pnpm verify`: not run to the end, because it would fail on the same test. Run separately: `pnpm typecheck` (26 of 26 tasks successful), `pnpm lint` (no errors, warnings only) and `pnpm check` (all checks ok).
- No file under `apps/`, `packages/db`, `packages/api-contract/test` or `packages/server/test/contract` is changed (`git status` shows none). No `.tsx` outside `test` folders other than `packages/runtime/src/render/OpenPageProvider.tsx` is changed.

What was built:
- `packages/api-contract/src/errors.ts`: `TENANT_MOVING` (503, `{ retryAfterSeconds }`), plus `tenantMovingDataSchema` and `TenantMovingData`.
- `packages/server/src/middleware/hosting.ts` (new, exported from `@erp/server`): `hostingRefusal`, `logDatabaseMismatch`, `hostingRefusalResponse`, `hostingRefusalError`, `withRetryAfter`. It is the one mapping for both APIs.
  - `rpc.ts` (the oRPC interceptor, which covers item 8 `withAccess` and handlers) and `app.onError` use it in the client API. `server-admin/src/app.ts` uses it in the same two places.
  - A refusal answers 503 `TENANT_MOVING` with `{ retryAfterSeconds: 30 }` and `Retry-After: 30`, and is not reported.
  - A mismatch stays the internal error, is reported, and writes one `db.mismatch {"routed","own"}` line with database ids only.
- Client text: `errorKey` of the chat maps to `error.moving`. `startErrorKey` is exported and maps to `moving`. The keys are in `en.json` and `ar-XB.json`. `toDataError` needs no change.
- Tests: `packages/server/test/request-path/tenant-moving.test.ts`, `packages/server-admin/test/hosting-refusal.test.ts`, `packages/runtime/test/render/start-error-key.test.ts`, and an added case in `packages/blocks/test/chat/chat.test.tsx`.
- `docs/DECISIONS.md`: two TS6AS07 lines. One records the single module and the `Retry-After` mechanism. The other names the surfaces left unchanged (`apps/client/src/api.ts`, `members.tsx`).

Deviations:
- `Retry-After` is added after the handler answers, keyed by request id (`withRetryAfter`), because oRPC passes the interceptor a copy of the context.
- Nothing was searched on npm or GitHub (rule 14): this is platform-specific code.

Skipped: none (no live checks).

UI_DEFERRED line for the trunk: TS6A | TS6AS07 | a notice when any call answers `TENANT_MOVING`: 'the workspace is being moved, try again in a minute', retried after `Retry-After`; calls: any procedure
