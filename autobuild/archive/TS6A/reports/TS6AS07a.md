STATUS: DONE

Done when:
- `pnpm verify`: exit 0 (911 test files passed, 32653 tests passed; typecheck, lint and checks included).
- `pnpm test packages/server/test/request-path packages/server-admin/test/hosting-refusal.test.ts packages/api-contract packages/blocks/test/chat packages/runtime/test`: 44 files, 514 tests passed.
- No file under `apps/` changed; the only non-test `.tsx` changed is `packages/runtime/src/render/OpenPageProvider.tsx` (`startErrorKey` only, now exported). `git status` confirms.

What was built (the saved work of autobuild/failed/TS6AS07.patch applied unchanged, plus the one contract-test line):
- `packages/api-contract/src/errors.ts`: `TENANT_MOVING` (503, `{ retryAfterSeconds }`), schema and type exported.
- `packages/api-contract/test/contract.test.ts`: one added line `TENANT_MOVING: 503,` after `QUERY_LIMIT: 422,`; nothing removed.
- `packages/server/src/middleware/hosting.ts` (new, exported from `@erp/server`): `hostingRefusal`, `logDatabaseMismatch`, `hostingRefusalResponse`, `hostingRefusalError`, `withRetryAfter`. Used by `rpc.ts` (interceptor, covers item 8 withAccess and handlers), `app.onError`, and by `packages/server-admin/src/app.ts` in the same two places. Refusal: 503 `TENANT_MOVING`, `{ retryAfterSeconds: 30 }`, `Retry-After: 30`, not reported. Mismatch: internal error, reported, one `db.mismatch {"routed":..,"own":..}` line.
- Client text: chat `errorKey` -> `error.moving`; `startErrorKey` -> `moving`; keys in en.json and ar-XB.json; `toDataError` keeps the code (no change needed).
- Tests: `packages/server/test/request-path/tenant-moving.test.ts`, `packages/server-admin/test/hosting-refusal.test.ts`, `packages/runtime/test/render/start-error-key.test.ts`, case in `packages/blocks/test/chat/chat.test.tsx`.
- `docs/DECISIONS.md` already holds the TS6AS07 lines (module and Retry-After mechanism; surfaces left out: `apps/client/src/api.ts`, `apps/client/src/views/settings/members.tsx`).

Deviations:
- `Retry-After` is added after the handler answers, keyed by request id (`withRetryAfter`), because oRPC passes the interceptor a copy of the context.
- Nothing was searched on npm/GitHub (rule 14): platform-specific code.

Skipped: none.

UI_DEFERRED line for the trunk: TS6A | TS6AS07a | a notice when any call answers `TENANT_MOVING`: 'the workspace is being moved, try again in a minute', retried after `Retry-After`; calls: any procedure
