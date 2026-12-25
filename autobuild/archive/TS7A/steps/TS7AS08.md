# TS7AS08 · `SERVICE_UNAVAILABLE` while the database refuses connections

## Outcome

During a planned switch and in the minutes of a disaster the database refuses the API's connections.
Today every such request becomes an internal error. After this step the client and staff APIs answer
the connection failures of design 2.10 with `SERVICE_UNAVAILABLE` (503, data `{ retryAfterSeconds }`,
header `Retry-After: 60`), and both apps show the catalog text "The service is briefly unavailable.
Please try again in a minute." through the notice they already show for other refusals. Anything that
fails inside a transaction that had started stays an internal error, so a half-done write is never
presented as "try again later". `/api/health` keeps answering `503 database-unavailable`.

## Read

- `docs/design/part-31.md` section 2.10
- `packages/api-contract/src/errors.ts` and `packages/api-contract/test/contract.test.ts` (`ERROR_STATUS`)
- `packages/server/src/middleware/errors.ts` (`errorResponse`, `tooManyRequests`),
  `packages/server/src/app.ts` (`app.onError`), `packages/server/src/middleware/rpc.ts` (interceptors)
- `packages/server-admin/src/app.ts` (`onError`, the RPC interceptor near line 295),
  `packages/api-contract-admin/src/meta.ts` (`ADMIN_ERRORS` spreads `ERRORS`)
- `packages/db/src/tenant-db.ts` (where a transaction begins: `begin read write`)
- `apps/client/src/api.ts` with `apps/client/src/views/root.tsx` (the `read-only-refused` notice), and
  `apps/admin/src/api.ts`; `packages/i18n/locales/en.json` (`common`), `packages/i18n/scripts/test-language.ts`
- `packages/server/test/request-path/` (how request-path tests build `testApp`)

## Owns

- `packages/api-contract/src/errors.ts` (the code, its entry and data schema) and
  `packages/api-contract/test/contract.test.ts` (the status map gains `SERVICE_UNAVAILABLE: 503`)
- One classifier of connection failures in `packages/db` (a new file exported from `@erp/db`, for
  example `isDbConnectionFailure(error)`), used by both servers
- The mapping in `packages/server` (the RPC path and `app.onError`) and in `packages/server-admin`
- `packages/db/src/tenant-db.ts`: only what is needed to tell a failure inside a started transaction
  from one while connecting (keep it minimal: TS7B and TS7E change this file later)
- Catalog text in `packages/i18n/locales/en.json` (shared by both apps) and the generated test language;
  the notice wiring in `apps/client/src/api.ts` and `apps/client/src/views/root.tsx` (the existing
  `read-only-refused` notice pattern). The admin app gets the code and the catalog key only, no new
  notice or other UI.
- `packages/server/test/request-path/service-unavailable.test.ts` and one staff-API test file under
  `packages/server-admin/test/`
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- `packages/*/test/contract/**`, `docs/contracts/**` (frozen; no clause lists the error codes; if one
  had to change, `pnpm contract:record` and a `- CONTRACT` line, see CLAUDE.md).
- `e2e/**` and every existing test's assertions; `/api/health` and `/api/health/ready` behaviour.

## Interfaces

- `ERROR_CODES` gains `SERVICE_UNAVAILABLE`; `ERRORS.SERVICE_UNAVAILABLE = { status: 503, message:
  'Service briefly unavailable', data: z.object({ retryAfterSeconds: z.number().int() }) }`. TS6A adds
  `TENANT_MOVING` to the same lists in parallel: add your lines only, so a merge keeps both.
- Mapped (design 2.10): errors of the `postgres` driver with code `ECONNREFUSED`, `ECONNRESET`,
  `ETIMEDOUT`; SQLSTATE `57P01`, `57P03`; `42501` or `28000` raised while connecting. Not mapped: any of
  these inside a transaction that had started, and a `42501` of a statement (a missing privilege stays an
  internal error). Decide how "while connecting" and "inside a started transaction" are known (for
  example a mark the transaction helper puts on errors raised after `begin` succeeded), write the choice
  into DECISIONS, and prove each case.
- Answer: the oRPC error shape of `errorResponse` with `data: { retryAfterSeconds: 60 }` and the header
  `Retry-After: 60`, for a failure in a procedure and for one in middleware before it (host stage,
  session), in both apps' servers.

## Track rules (every TS7A step)

- Work with targeted `pnpm test <paths>` and `pnpm typecheck`; run `pnpm verify` once at the end, in the
  background with its output in `.tmp/verify.log`, waiting with sleeps of at most about 9 minutes (verify
  takes about 800 s, longer than one shell call). Reviewers do the same.
- `pg_ctlcluster 16 main start` before any database command.
- Reuse before port: main has no `SERVICE_UNAVAILABLE` and no connection-failure mapping (checked when
  planning); reuse `errorResponse`, the `Retry-After` pattern of `tooManyRequests`, the existing notices
  and `ADMIN_ERRORS`. DECISIONS lines `- TS7AS08: reuse existing <thing> instead of port (<why>)`. A
  duplicate of existing code is a MUST finding for the reviewer.
- No new screen, no new browser test; existing browser and accessibility tests stay as they are.
  Report `UI_DEFERRED: none` (only catalog text and an existing notice).
- Fast tests only; report the seconds they add to verify (about 800 s of 1,000 s; near it run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`). Never raise a limit or loosen a test.

## Tests

- `service-unavailable.test.ts` (client API): each failure through a real procedure call of `testApp`:
  `ECONNREFUSED` with a tenant database URL on a closed port; `42501` at connect with `CONNECT` revoked
  on a scratch database (`createFromScratchTemplate` of `@erp/db/testing`, dropped afterwards); the
  others (`ECONNRESET`, `ETIMEDOUT`, `57P01`, `57P03`, `28000` at connect) injected at the database
  access seam. Each: status 503, code, data, header. Inside a started transaction (`57P01` after
  `begin`): 500 internal. A `42501` on a table inside a statement: unchanged (500). Also one failure in
  the host stage.
- The staff-API file: one connection failure through a staff procedure and one in middleware: 503.
- `contract.test.ts`: the status map with the new code; every procedure declares it.

## For the reviewer (independent review: the request path)

Check nothing that is not a connection failure becomes a 503 (a permission error must never read as
"try again"), a started transaction is never reported as retryable, the change to `tenant-db.ts` alters
no isolation behaviour, and no message carries a URL.

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/server/test/request-path/service-unavailable.test.ts packages/api-contract` and
  the staff-API test file pass.
- `pnpm test packages/db packages/server/test/request-path packages/server-admin/test/gate` pass
  unchanged apart from the files named above (the gate runs the same command).
- `pnpm check` exits 0 (literal text, env example, imports).
- `docs/DECISIONS.md` has the classifier decision and the reuse lines; the report has `UI_DEFERRED: none`.

## Out of scope

The switch-over itself (TS7AS06); retries in the client beyond showing the notice.
