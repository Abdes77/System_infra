STATUS: DONE

`POST /_s/v` is built: `visitRoutes()` (`packages/server/src/sites/visits/route.ts`), `readMessage` (`visits/message.ts`), wired by `apps/site/server/routes/visit.ts` and one line in `routes/index.ts`.

## Done when

1. `pnpm test packages/server/test/sites/visits packages/server/test/sites/consent packages/server/test/isolation/sites.test.ts`: `Test Files 13 passed (13)`, `Tests 342 passed (342)`.
   - Table of messages, good and hostile (text in a ref, 41 events, repeated `v`, NUL, second `from`, click id without advertising, `ref` with path and user name): `visits/message.test.ts`, `visits/route.test.ts`.
   - Every kind of "let go" (no cookie, cookie of no form, unknown events only, no event, signal, cap): 0 rows and the same 204. "ask" is 200 `{ "do": "ask" }`.
   - The 61st message of a visitor, the 3,001st of a site, 600 of an address; a /56 (750) and a /48 (1,000) with a hundred visitors each sending 60, then a visitor from elsewhere is written.
   - Withdrawal between the reader and the write: 0 rows, cookie ended, refusal set. Cookie of another site and of another tenant's site with the same id: 0 rows (also in `isolation/sites.test.ts`).
   - The row holds no address, no own host, no user name, query of the referrer, client time or extra field.
2. `node tools/verify.mjs --only typecheck`: `verify: ok`. `--only lint`: `verify: ok`. `--only check`: `check ok: ... selftest`, `verify: ok`.

Also run: `pnpm test packages/server/test/sites packages/server/test/isolation/sites`: `Test Files 50 passed (50)`, `Tests 985 passed (985)`. `apps/site` has no test files. `pnpm verify` was not started (brief).

## Used

Searched the repository only; everything here is this product's own, so nothing was searched outside.
`isFormPost`, `isFromHost`, `readForm` (door/request.ts); `standingOf` (consent/visitors.ts); `createMemoryRateLimiter`; `clientIp`, `senderOf`; `kindOf` (door/table.ts); `refusalOf` (consent/answers.ts), `withCookies` (consent/routes.ts, now exported); `resolveSiteHost`, `isHostname`, `cutLanding`; `eventOf`, `BEACON`, `KEY_PATTERN` (@erp/site); `insertBeacon`, `isDbUnavailable`, `TenantBusyError` (@erp/db).

## Deviations

- `whole` is filled "as sent" only when `from` looks like path and query (one slash, printable ASCII, no `#`, at most 2,000 characters). Anything else is stored cut, so no host or free text with blanks gets into the source. DECISIONS.
- A referrer that is an IP address or no hostname is none. A referrer that is any other active name of the same site is none too (one `resolveSiteHost` per message with a referrer, cached 30 s for found names). When a referrer of the site's own name is dropped and there is no `from`, the source is null. DECISIONS.
- `readMessage(body, visitor)`: `visitor` is `{ marketing, hosts }`.
- `visitRoutes` takes `now`, `standing`, `insert` and `bodyMs` for the tests.
- Outside "Owns": `consent/routes.ts` exports `withCookies` (one word, so the cookie attributes stand once). `test/sites/consent/routes.test.ts` asserted that `/_s/c` is the only `POST` of the app; that is no longer true, so it now lists `/_s/v` too (feature `sites.tracking`, no `goesOn`) and its title says so. The assertion that no `GET` sets a cookie is unchanged. DECISIONS.
- `TenantBusyError` is let go with 204 from the read as well as from the write. A statement or lock timeout inside a transaction is 503, like a database that does not answer; no cookie changes.
- The limit of 8 kB is on the announced length only, as the brief says; a body that announces nothing is bounded by `readForm`'s 64 kB.
- The body is not read for a request that is let go before it (no visitor, too many), so a malformed body from such a sender gets 204, not 400 (the order of the brief).

## Skipped

None.

## For the chain session

Nothing.
