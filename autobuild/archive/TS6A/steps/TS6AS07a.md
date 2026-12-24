# TS6AS07a · `TENANT_MOVING` in the API and its catalog text

## Outcome

A request for a tenant that its database refuses gets a clear, retryable answer instead of an
internal error, and a wrong route is logged without revealing anything but database ids.

- `packages/api-contract/src/errors.ts`: `TENANT_MOVING` in `ERROR_CODES` and in `ERRORS`:
  `{ status: 503, message: 'The workspace is being moved', data: z.object({ retryAfterSeconds:
  z.number().int() }) }`, its data schema and type exported like the others (design part 30, 4.1).
  No feature key, no procedure.
- `packages/server` (client API): `TenantMovedError`, `TenantNotHostedError` and
  `TenantMovingError` of `@erp/db`, thrown anywhere in a request (inside a procedure handler,
  which the oRPC handler would turn into a 500, and before it, in item 8 `withAccess` of
  packages/server/src/middleware/rpc.ts, which `app.onError` would answer), become `TENANT_MOVING`
  with data `{ retryAfterSeconds: 30 }`, status 503 and header `Retry-After: 30`. They are not
  reported as failures (`reportable`). `DatabaseMismatchError` stays the internal error (500, as
  today) and writes one log line `db.mismatch {"routed":"<id>","own":"<id>"}` (database ids only:
  never a tenant id, URL, user or SQL). Find the one place each path passes through; no second
  copy of the mapping: one exported function of `@erp/server` (for example
  `hostingRefusal(error)` and `logDatabaseMismatch(error)`) used by both APIs.
- Client: the catalog gets the text of `TENANT_MOVING` where the app already turns error codes
  into catalog keys (logic only): `errorKey` of packages/blocks/src/blocks/chat/conversation.ts
  maps it to `error.moving` (text `records.chat.error.moving`); `startErrorKey` of
  packages/runtime/src/render/OpenPageProvider.tsx maps it to `moving` (text
  `workflows.startErrors.moving`; export the function for its unit test, change nothing else in
  that file); `toDataError` of packages/runtime/src/data/errors.ts keeps the code and, if a caller
  of it picks a catalog key per code, that place gets the key too. Texts in
  packages/i18n/locales/en.json and the pseudo-locale `ar-XB.json` (made as
  packages/i18n/scripts/test-language.ts makes it). Any surface that shows error codes and is left
  out gets one line in docs/DECISIONS.md naming it. No new screen, toast, banner or component (builder rule
  16): the line for the trunk's `autobuild/UI_DEFERRED.md` goes in your report ("TS6A | TS6AS07a |
  a notice when any call answers `TENANT_MOVING`: 'the workspace is being moved, try again in a
  minute', retried after `Retry-After`; calls: any procedure").
- Staff API: packages/server-admin/src/app.ts uses the same exported function, so a hosting
  refusal under a staff procedure is `TENANT_MOVING` (503; `ADMIN_ERRORS` includes every client
  code) and a mismatch is its internal error with the same `db.mismatch` line, never a bare 500
  without the line. Staff code stays in packages/server-admin.

## Read

- docs/design/part-30.md 2.4 (the client API paragraph), 4.1, 7
- packages/api-contract/src/errors.ts, packages/api-contract/test/contract.test.ts lines 100-130
- packages/server/src/middleware/rpc.ts, packages/server/src/middleware/errors.ts, packages/server/src/app.ts lines 140-150
- packages/server/test/request-path/errors.test.ts (how a test drives a procedure and checks the report), packages/server/test/request-path/support.ts
- packages/blocks/src/blocks/chat/conversation.ts, its test packages/blocks/test/chat/chat.test.tsx, packages/i18n/locales/en.json `records.chat.error` and `workflows.startErrors`
- packages/runtime/src/render/OpenPageProvider.tsx lines 1-45, packages/runtime/src/data/errors.ts
- packages/server-admin/src/app.ts lines 150-210, one staff procedure test under packages/server-admin/test (for the harness)

## Why this step replaces TS6AS07

TS6AS07 protected all of packages/api-contract/test, but `ERROR_STATUS` is derived from `ERRORS`, so the existing test that lists every code with its status must list the new code too. That file is not a frozen contract file. The work of the earlier attempts is saved under autobuild/failed/TS6AS07*; read it first and reuse what is good (its report said everything else was built and passing).

## Owns

- packages/api-contract/test/contract.test.ts: only the expected map of "maps each code to its HTTP status" gains `TENANT_MOVING: 503,` (after `QUERY_LIMIT: 422,`). Add lines there; remove or loosen none (a gate check fails on any removed line under packages/api-contract/test).
- packages/api-contract/src/errors.ts
- packages/server/src/middleware/rpc.ts, packages/server/src/middleware/errors.ts, packages/server/src/app.ts (only the mapping and the log line)
- packages/server/test/request-path/tenant-moving.test.ts (new)
- packages/blocks/src/blocks/chat/conversation.ts, packages/blocks/test/chat/chat.test.tsx, packages/i18n/locales/*.json (the new keys)
- packages/runtime/src/render/OpenPageProvider.tsx (`startErrorKey` only), packages/runtime/src/data/errors.ts, a unit test under packages/runtime/test
- packages/server-admin/src/app.ts (the call of the shared function), packages/server-admin/test/hosting-refusal.test.ts (new)

## Do not change

- packages/db/** (the errors come from TS6AS06), packages/*/test/contract/** (frozen)
- any component under `packages/*/src/**/*.tsx` other than `startErrorKey`, `apps/**` (no UI)

## Tests

- tenant-moving.test.ts drives real procedures through `testApp()` on a tenant whose hosting row
  is set with `hosting.set_state` as the migrator (its own tenant only): a read procedure of a
  `restored` tenant and a change of a `read_only` tenant answer 503 `TENANT_MOVING`,
  `{ retryAfterSeconds: 30 }`, `Retry-After: 30`, nothing reported; a `moved` tenant (platform
  route unchanged) the same; a refusal raised before the handler (item 8) the same; a
  `DatabaseMismatchError` (thrown by a test handler or a procedure stub through the router seam
  of `testApp`) answers the internal error, reported once, and logs exactly one `db.mismatch`
  line holding the two ids and nothing else; a `read_only` tenant still reads.
- The chat's `errorKey('TENANT_MOVING')` is `error.moving`, `startErrorKey` gives `moving`, and
  both keys exist in every locale.
- hosting-refusal.test.ts: one staff procedure on a tenant with a `restored` hosting row answers
  `TENANT_MOVING` with `Retry-After: 30`; a mismatch answers the internal error and logs one
  `db.mismatch` line.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/request-path packages/server-admin/test/hosting-refusal.test.ts packages/api-contract packages/blocks/test/chat packages/runtime/test` passes (the narrowest run; the gate runs `pnpm verify`, checks included)
- no file under `apps/` changed, and no `.tsx` file outside `test` folders but `packages/runtime/src/render/OpenPageProvider.tsx` (the gate checks both)

## Out of scope

The banner and the notice before a move (TS6D); any staff page; the retry by the client.

## Review (Opus at high)

The change touches the access middleware of both APIs. Check: every path of a refusal (handler,
item 8, staff procedure) gives the same answer; no 503 is reported as a
failure, the mismatch is; the log line holds database ids only; the contract test still sees
every code on every procedure; no UI was added. A duplicate of existing code is a MUST finding.
