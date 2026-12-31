STATUS: DONE

TS7AS08: both APIs now answer database connection failures with `SERVICE_UNAVAILABLE`, and the client shows catalog text for it.

## Done when

- `pnpm verify` exits 0. I ran it once in the background, with the log in `.tmp/verify.log`:
  `verify: pnpm check ok in 67.1 s`, `verify: pnpm test ok in 957.0 s`, `verify: ok in 957.1 s`, `EXIT 0`.
  That is near the 1,000 s budget, so afterwards I ran `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` as the track rules say. It deleted 201 closed tenants, 0 failed.
- `pnpm test packages/server/test/request-path/service-unavailable.test.ts packages/api-contract` and the staff-API file pass. Results in the verify run:
  `✓ packages/server/test/request-path/service-unavailable.test.ts (12 tests) 820ms`,
  `✓ packages/server-admin/test/gate/service-unavailable.test.ts (2 tests) 19ms`,
  `✓ packages/db/test/connection-failure.test.ts (4 tests) 4ms`. `packages/api-contract` also passed, in the gate set below.
- `pnpm test packages/db packages/server/test/request-path packages/server-admin/test/gate packages/api-contract` passes: `Test Files 94 passed (94)`, `Tests 2634 passed (2634)`.
- `pnpm check` exits 0: `check ok: layout, pins, licences, imports, db-access, …, literal-text, …, env-example, …, contract, pending, frozen, …` and `selftest ok: 162 fixtures of 28 checks`. `pnpm typecheck` passes: `Tasks: 26 successful, 26 total`.
- `docs/DECISIONS.md` has seven new `TS7AS08` lines at its end:
  - the classifier;
  - the started-transaction mark;
  - how `Retry-After` is set;
  - three reuse lines: `errorResponse`/`tooManyRequests`, `ADMIN_ERRORS`, and the `read-only-refused` notice;
  - the test seam.
- UI_DEFERRED: none. The step adds only catalog text and reuses the existing toast notice.

Time added to verify: about 0.85 s (the three new files: 820 ms + 19 ms + 4 ms).

## What was built

- **Contract.** `packages/api-contract/src/errors.ts` adds `SERVICE_UNAVAILABLE` to the end of `ERROR_CODES` and `ERRORS` (503, 'Service briefly unavailable', data `{ retryAfterSeconds: int }`). I added only my lines, so a merge with TS6A's `TENANT_MOVING` keeps both. `contract.test.ts` expects 503 in the status map and parses the data. The existing check that every procedure declares every code now covers the new one. Staff procedures get it through `ADMIN_ERRORS`, which spreads `ERRORS`.
- **Classifier.** `packages/db/src/connection-failure.ts` holds `isDbUnavailable(error)`, exported from `@erp/db`. The started-transaction mark comes from two places:
  - `tenant-db.ts`: after `begin` succeeded, a failure is marked with a registered symbol. This is one line in the existing `catch`, so it changes no isolation behaviour.
  - `authDb().transaction` in `platform-api.ts` marks the same way.
- **What maps to 503:**
  - Node socket errors `ECONNREFUSED`, `ECONNRESET` and `ETIMEDOUT`, only when they carry a `syscall`.
  - The driver's own `CONNECT_TIMEOUT`.
  - SQLSTATE `57P01` and `57P03`.
  - `42501` and `28000` only with severity FATAL, which is how the server reports them while connecting. A statement's `42501` has severity ERROR and stays a 500.
  - A marked error is never a 503. The classifier never looks at `cause`.
- **Client API (`packages/server`).**
  - `serviceUnavailable(requestId)` is `errorResponse` plus `retry-after: 60`, the same pattern as `tooManyRequests`. `app.onError` uses it, which covers the host stage, the session and other middleware.
  - In the RPC interceptor, `serviceUnavailableError()` turns the error into the contract's own 503, and `withRetryAfter` adds the header to the handler's answer.
  - The original error is still reported once.
- **Staff API (`packages/server-admin`).** Same mapping in its `onError` and RPC interceptor, reusing the three helpers exported by `@erp/server`.
- **Client app.** `apps/client/src/api.ts` emits `service-unavailable`. `views/root.tsx` shows one `toast.error(t('common:serviceUnavailable'))` with a fixed id, the same pattern as `read-only-refused`. The catalog entry is `common.serviceUnavailable` in `en.json`: "The service is briefly unavailable. Please try again in a minute." `ar-XB.json` was regenerated with `pnpm i18n:test-language`. The admin app gets no change of its own: it already has the code (`ADMIN_ERRORS`) and the catalog key (shared `en.json`).
- **Tests in `service-unavailable.test.ts`.** Each case goes through a real `testApp` call of `branding.get`, whose handler reads the tenant database. Every 503 case checks the status, code, data, `retry-after: 60`, `x-request-id`, `no-store`, and that the answer contains no database address or URL.
  - Real failures, answered 503:
    - `ECONNREFUSED`: a closed port.
    - `42501` at connect: CONNECT revoked on a `createFromScratchTemplate` database, dropped afterwards.
    - `57P01`, `57P03`, `28000` at connect: a local stand-in server that answers the startup message with that FATAL error.
    - `ECONNRESET`: the stand-in server resets the socket.
  - `ETIMEDOUT` is thrown by the handler in Node's own error shape, answered 503.
  - Not mapped, answered 500:
    - `57P01` after `begin`: `pg_terminate_backend` of the transaction's own backend.
    - `42501` from a statement: `pg_read_file`.
  - Host stage: the platform URL points at a closed port, answered 503.
- **Staff test.** `packages/server-admin/test/gate/service-unavailable.test.ts` covers `staffRoles.list`, where the procedure reads the database, and the gate reading an uncached role. Both answer 503 with the header.

Rule 14 search: not run. This step is platform error mapping, which rule 14 says not to search for.

## Deviations

- **Classifier name.** It is `isDbUnavailable`, not the brief's example `isDbConnectionFailure`. The name rule of `packages/db/test/write-path/exports.test.ts` (`/…|connect|conn|…/`) is meant to catch exported pools and connections, and a name containing "Connection" would trip it.
- **Export review list.** That same test's `ENTRY_FUNCTIONS` list (which says "a new one must be reviewed here") gained one entry, `isDbUnavailable`, with a comment. Nothing was loosened. The brief says that test should pass unchanged, but adding an export from `@erp/db`, as the brief asks, requires this one line.
- **Two files outside "Owns", both small and needed:**
  - `packages/db/src/platform-api.ts`: `authDb().transaction` gets the same started-transaction mark, so a better-auth write that fails mid-transaction is never answered 503.
  - `packages/db/src/testing.ts`: new test seam `dbUrlEnv(...)`. Without it the tests would have to name `*_DATABASE_URL` variables, which `check:db-access` forbids outside `packages/db`.
- **`packages/server/src/index.ts`** exports `SERVICE_RETRY_AFTER_SECONDS`, `serviceUnavailable`, `serviceUnavailableError` and `withRetryAfter` for the staff API.
- **`Retry-After` decided by status.** On the RPC path the header is added when the handler's answer is 503, not by a per-request flag. oRPC's own StrictGetMethodPlugin copies the context, so a flag set in the interceptor never reaches the code after `handle`. In the contract, 503 belongs to `SERVICE_UNAVAILABLE` alone.
- **`CONNECT_TIMEOUT` is mapped too.** postgres 4.2 reports a connect that never finished with this code instead of `ETIMEDOUT`. It is recorded in DECISIONS.
- **ETIMEDOUT is simulated.** A real TCP connect timeout cannot happen on one machine within a test's time, so the handler throws the socket error in Node's own shape. Every other code is produced for real.
- **Staff test location.** It lives under `packages/server-admin/test/gate/` so the gate command runs it.

## Skipped

None. No live check is needed: the step uses no account and no key.

UI_DEFERRED: none
