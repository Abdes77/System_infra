# Review of TS7AS08: SERVICE_UNAVAILABLE for database connection failures

Reviewed: `git diff a915d601209168e387dd066422a052b6997ff872 df78944c6ac1f7db9a7f50bf273991097bd05a61`, the brief, design part 31 section 2.10, and the surrounding code: `tenant-db.ts` `inTenantTransaction`, `authDb()`, the admin template store's transaction path, and both RPC interceptors and `onError` handlers.

## Problems found

1. **Missing test (minor; fixed).** `authDb().transaction` in `packages/db/src/platform-api.ts` gained the started-transaction mark, but no test covered it. The sign-in adapters and the staff API's platform writes (the template store through `inStore`) depend on it. Without the mark, a connection lost after `begin` would be answered as a retryable 503.
   - Change: two tests added to `packages/db/test/connection-failure.test.ts`, both against the real database:
     - The backend is terminated inside a started `authDb('client').transaction`. The error is marked, and `isDbUnavailable` is false.
     - A refused connection (closed port, through the `dbUrlEnv` seam): the callback never runs, the error is `ECONNREFUSED` with no mark, and `isDbUnavailable` is true.
   - Mutation check: with the mark disabled in `platform-api.ts`, the first test fails. The file was then restored.

No other changes were needed.

## What I checked

- **Nothing but a connection failure becomes a 503.**
  - `42501` and `28000` count only with severity `FATAL`, which the server gives only at connect. A statement's `42501` is an `ERROR` and stays a 500; the `pg_read_file` test proves this.
  - Socket codes need a `syscall`, and `cause` is never inspected.
  - The only other 503 sources are `domain.ts` (settings refusal) and the health routes. Neither goes through the oRPC handler, so `withRetryAfter`, which adds the header to any 503, adds it only to `SERVICE_UNAVAILABLE`.
- **A started transaction is never reported as retryable.**
  - The mark is set in `tenant-db.ts` (`ended.startedAt !== null`, set inside the `sql.begin` callback, which runs only after `begin` succeeded) and in `authDb().transaction`.
  - The only other `sql.begin` calls are the read-only snapshot and isolation-probe code and `migrate.ts`, none on the request path. The template store's manual `begin` runs through `authDb('admin').transaction`, which is marked.
  - Mutation check: with the `tenant-db.ts` mark disabled, the request-path test "57P01 inside a transaction that had started stays a 500" fails (it gets 503). So that test really proves the mark.
- **`tenant-db.ts` isolation.** The only change is one line in the existing `catch`, after `scope.ended` and `disarm()`. It defines a non-enumerable registered-symbol property on the error. Tenant setting, locks, limits and storage are untouched.
- **No URL in any message.** The 503 body is the fixed contract message. Both test files assert that no host, port, `postgres` or `ECONN` text appears. The raw error still goes only to the reporter, as before.
- **Interfaces.**
  - `ERROR_CODES` and `ERRORS.SERVICE_UNAVAILABLE` match the brief, with lines appended only.
  - The status map in `contract.test.ts` includes the code. The existing check that every procedure declares every code covers it, and the staff API gets it through `ADMIN_ERRORS`.
  - The answer carries `data: { retryAfterSeconds: 60 }` and `Retry-After: 60`, both from a procedure (interceptor) and from middleware (`onError`: host stage in the client API, gate in the staff API).
- **Reuse.** `errorResponse`, the `tooManyRequests` header pattern, `ADMIN_ERRORS` and the `read-only-refused` toast pattern are reused. The staff API imports the helpers from `@erp/server`, so nothing is duplicated.
- **Client app.** It emits `service-unavailable` and shows one `toast.error` with a fixed id and the catalog key `common:serviceUnavailable`. The `common` namespace is already loaded. `ar-XB.json` is regenerated. The admin app gets no UI, as the brief says.
- **Test seam and exports.**
  - The `dbUrlEnv` seam in `@erp/db/testing` is test-only.
  - `isDbUnavailable` was added to the reviewed `ENTRY_FUNCTIONS` list of `exports.test.ts`. That list exists for this purpose, and nothing was loosened.
- **Other.**
  - No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed.
  - No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
  - `docs/DECISIONS.md` has the classifier, the mark, `Retry-After`, the reuse lines and the seam line.
- **Noted, not changed.** An `ECONNRESET` on a single autocommit statement outside any transaction is answered 503 even if the server may already have committed it. Design 2.10 excludes only "anything inside a transaction that started", so this follows the design.

## Commands

- `pnpm test packages/db/test/connection-failure.test.ts`: 6 passed.
- Both mutation checks above: each failed as expected; source restored afterwards (`git diff` of `packages/db/src` is empty).
- `pnpm verify` (background, `.tmp/verify.log`): `verify: pnpm check ok in 53.8 s`, `verify: pnpm test ok in 892.1 s`, `verify: ok in 892.3 s`, `EXIT 0`. That run includes `pnpm check`, the request-path, db, api-contract and server-admin gate suites, and both new service-unavailable files.
