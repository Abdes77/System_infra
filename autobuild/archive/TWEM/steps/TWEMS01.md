# TWEMS01 · Package, input rules, token storage and transport

## Outcome

`packages/inbox-widget-client` exists and is known to every check. It holds the pure parts the client is built from: what the server takes,
the token in a given storage, and the three calls, each answered as one value that says what happened. No polling and
no client yet (TWEMS03).

**Group A.** Needs nothing of TINB2 in the tree: it writes types, checks and requests from the contract quoted in
`TWEM-wire.md`, and its tests answer the calls with hand-written `Response` objects.

## Read

- autobuild/steps/TWEM-common.md, TWEM-wire.md and TWEM-verify.md (its part for builders)
- packages/ads-wire-meta/{package.json,tsconfig.json,test/imports.test.ts} (the shape of a package without dependencies, and its import test)
- `.dependency-cruiser.cjs`, lines 1 to 75; tools/checks/layout.mjs
- port source: `src/browser/main.ts`, only `load`, `save` and `call` in `boot` (lines 178 to 225)

## Owns

- packages/inbox-widget-client/** (not `src/testing`, `src/client.ts`, `src/messages.ts`, `src/browser.ts`)
- tools/checks/layout.mjs and .dependency-cruiser.cjs (one entry each; `allowed` is `[]`), pnpm-lock.yaml
- THIRD_PARTY.md (rows), docs/DECISIONS.md (D1 to D12 below, and your own lines), autobuild/FINDINGS.md (only as TWEM-verify.md says)

## Do not change

- packages/server, packages/db, packages/api-contract, apps, templates, e2e, docs/contracts, every other check, autobuild/steps/twem-checks.mjs

## Interfaces

`package.json`: `sideEffects: false`, exports `.` and `./testing` (`./src/testing/index.ts`; TWEMS02 fills it, so leave this export out
until then), script `typecheck`, no `dependencies`, devDependencies `@types/node`, `typescript`, `vitest` from the catalog. `tsconfig.json`:
extends the base with `"lib": ["ES2023"]`, `"types": ["node"]`, `include` `src` and `test`. Without the DOM library `document`
does not compile (tried); `URL`, `AbortController`, `Request` and `Response` come from `@types/node`.

```ts
// ports.ts
interface StoragePort { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
interface ClockPort { now(): number; setTimeout(run: () => void, ms: number): unknown; clearTimeout(handle: unknown): void }
type FetchPort = (url: string, init: WidgetRequestInit) => Promise<WidgetResponse>; // the members used, structurally; the platform's `fetch` fits
// input.ts: all pure; a fault is a WidgetClientError
checkText(text: string): string                 // trimmed
checkProfile(p: WidgetProfile | undefined): WidgetProfile // trimmed; `undefined` members left out
parseBaseUrl(url: string): string               // the origin
isWidgetKey(value: unknown): value is string
// errors (exported from index)
class WidgetClientError extends Error { code: 'invalid_input' | 'not_started' | 'limited' | 'refused' | 'unreachable' | 'server' | 'stopped';
  field?: 'text' | 'name' | 'email' | 'phone'; retryAfterMs?: number; localId?: string }
// transport.ts
type Outcome<T> = { kind: 'ok'; value: T } | { kind: 'limited'; retryAfterMs: number } | { kind: 'refused' }
  | { kind: 'server'; status: number } | { kind: 'unreachable' } | { kind: 'aborted' };
createTransport({ origin, fetch, clock }): { session(body, signal), post(token, text, signal), list(token, cursor, signal) } // Promise<Outcome<...>>, never throw
// store.ts
createTokenStore({ storage, origin, key }): { read(): string | null; write(token: string): void; clear(): void }
```

## Rules

- `wire.ts` exports constants by these names, which TWEMS05 compares with the server's: `SESSION_PATH`, `MESSAGES_PATH`, `TEXT_MAX`,
  `LIST_LIMIT`, `TOKEN_TTL_MS`, `TOKEN_MAX_LENGTH`, `KEY_PATTERN`, `NEW_SESSIONS_PER_HOUR`, `SESSION_PATH_CALLS_PER_MINUTE`, `MESSAGES_PER_MINUTE`, `VISIBLE_AUTHORS`.
- Input rules are those of `TWEM-wire.md` section 1, exactly: neither looser nor stricter. The e-mail pattern is Zod's (MIT, 4.6.7,
  `zod/v4/core/regexes.js`), copied with a `THIRD_PARTY.md` row; its commit cell names the npm version.
- `parseBaseUrl` takes `https:`, and `http:` only for `localhost`, `*.localhost` and `127.0.0.1`; no user, path, query or fragment. A
  wrong `baseUrl` or key is a `TypeError` at creation (a programmer's mistake), not a `WidgetClientError`.
- Every request: `credentials: 'omit'`, `mode: 'cors'`, `redirect: 'error'` (a redirect would carry the token elsewhere),
  `cache: 'no-store'`; headers only `content-type` (with a body) and `authorization` (with a token). The token never stands in a URL.
- 15 s without an answer, the body included, aborts the call: `unreachable`. The caller's signal gives `aborted`.
- A `200` whose body has not the expected members and types is `server`. Unknown extra members are ignored. An item with an unknown
  `author` or a broken member is dropped; the others stay.
- `retry-after`: whole seconds, 1 to 3,600; missing or unreadable is 60 s, larger is 3,600 s.
- Store: key as D9, value `{"v":1,"token":"..."}`, nothing else, never the name, e-mail, phone or a message. A value that is no token by the
  bearer rule is cleared and read as `null`. A storage that throws on any call never fails anything: the token then lives in memory.
- An error never holds the token or what the visitor typed.

## Where the real routes differ from the spec: D1 to D12

Append them to `docs/DECISIONS.md` under `## Final build, track TWEM`, each as **one line** that begins `- TWEMS01: D1. ` and so on.

- D1. The spec says "stops on `401`". The real `401` has no CORS headers, so on a customer's site it arrives as a failed `fetch`, the same as being offline. The client treats a readable `401` as the spec says, and after two failed polls in a row asks `POST session` with its token: `resumed` tells whether the session still lives.
- D2. Only the service's own `429` is readable in a browser. The limiter in memory (20 calls a minute per address on the session path, **preflights counted**) and `TENANT_BUSY` answer without CORS headers and are handled as failed calls, with backoff.
- D3. A dead token at `POST session` is not refused; it starts a new session. So the client always offers the stored token and never judges its age by the visitor's clock, which can be wrong.
- D4. Polling does not extend a session: it ends 24 hours after the last `POST session`. The client renews every 12 hours; a clock set back counts as due.
- D5. Text and start-form faults also answer `401`. So the client checks them first by the same rules and rejects with a code, without a call.
- D6. The list repeats messages while an older one is on its way: repeats are dropped by id. With more than 100 behind a stuck message, newer ones do not show until it is settled (known limit of TINB2).
- D7. The server has no idempotency key: a message whose answer was lost is **never** sent again by itself, because it may be stored, whatever a later session check says. It is `failed` and the visitor decides. Only a readable `401` proves that nothing was stored and allows one more try.
- D8. More than the spec's four functions: `setVisible(boolean)`, because reading the page is DOM work; `retry(id)` and `discard(id)`, because of D7. `onMessages` gives the whole ordered list and a status, not single messages.
- D9. The storage key is `vanyre-widget:<origin of baseUrl>:<widget key>`. The browser's storage is already separate per site, and the server ties a session to its site; the API's origin in the key keeps a token from another server.
- D10. The widget must stand on another origin than the API: a same-origin `GET` carries no `Origin` header, and the server refuses it.
- D11. Files are not sent by this client (`uploadStart`, `fileId`): Q37.150 names text only. The upload comes with the screen (`autobuild/UI_DEFERRED.md`).
- D12. The browser suite runs once, at closing, before the pull request (`autobuild/CHAIN.md` step 6 c), not in the acceptance step: no app imports the package and `e2e/` is untouched.

## Done when

- `pnpm test packages/inbox-widget-client` passes; the titles hold these tags: `input-text:`, `input-profile:`, `input-base-url:`,
  `store-scope:` (other API origin or other key, other entry), `store-broken:`, `store-token-only:`, `transport-request:` (every init member and header, and
  no token in the URL), `transport-outcomes:` (each `kind`), `transport-timeout:`, `transport-body:`, `imports:`, `no-dom:`
- `imports:` and `no-dom:` read every file under `src` and hold section 3's last paragraphs of the common file, with a failing sample each; `src/testing` and `src/browser.ts` are exempt by name already
- `node autobuild/steps/twem-checks.mjs code TWEMS01`, `pnpm install --frozen-lockfile`, `pnpm check:imports`, `pnpm check:licences`, `node tools/checks/egress-only.mjs` and `node tools/checks/layout.mjs` exit 0
- the report has the lines `Rule 14:`, `Copied files:` and the `Verify:` line or lines of TWEM-verify.md

## Out of scope

- Session handling, polling, the message list (TWEMS03); the fake server (TWEMS02); the bundle (TWEMS04)
