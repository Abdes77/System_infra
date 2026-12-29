# TINB2S02 review (Opus, high)

No changes needed to the step's code or tests.

The one change in the working tree is a line appended to `autobuild/FABLE_OWED.md`, as the brief's "For the reviewer" section asks:
`| TINB2 | TINB2S02 | review of the Meta signature, handshake and error classes (META_APP_SECRET) done on Opus at high; Fable second look owed | ... : 6c3ebed1 |`

## What was checked

- **Signature (`packages/server/src/inbox/meta/signature.ts`):**
  - The HMAC-SHA256 is computed over the exact body. A string body is hashed as its UTF-8 bytes; `Uint8Array` bodies are also accepted.
  - The header must match `sha256=` plus 64 hex digits (trimmed, case-insensitive) before any comparison. `timingSafeEqual` then always compares 32 bytes against 32 bytes, so the comparison does not leak a length.
  - An empty `META_APP_SECRET` refuses every POST, and a test covers it (a valid HMAC made with the empty key is still refused).
  - The handshake requires `hub.mode=subscribe` and compares the verify token with `safeEqual` (SHA-256 digests of both strings, then `timingSafeEqual`), so the configured token's length is not exposed. An empty configured token refuses every handshake. The challenge is limited to `[A-Za-z0-9_.-]{1,200}`.
  - This is a faithful port of the source, and the length handling is stricter than the source's.
- **Errors (`errors.ts`):** The code tables (auth, rate limits, transient codes, Messenger subcodes) match the source exactly. `graphFailureKind` maps authentication codes such as 190 to `connection_revoked`, and also maps code 131047 and the window subcodes to `window_closed`. `regainAccessSeconds` caps its wait at one day.
- **`graph.ts`:**
  - It imports only types, `ConnectorInputError` and `errors.ts`: there is no fetch, client, retry or download.
  - The token appears only as `Bearer {{secret:<name>}}` in a header, and the secret name is validated.
  - Paths refuse `..`, `?`, `#`, `%`, whitespace, `\` and braces. Query names are restricted, and query values may not contain `{{`.
  - I confirmed that the egress gate (`packages/egress/src/request.ts`) fills placeholders only in the URL and headers, never in the body. Customer text in a JSON body therefore cannot pull a secret into a request.
  - A 2xx answer of the wrong shape counts as a lasting failure, so a request Meta accepted is never sent twice.
- **`media.ts`:** It reuses `normalizeContentType` and `MAX_ATTACHMENT_BYTES` (25 MiB). It has no host check, downloader or upload code.
- **No duplicate helpers:**
  - There is no shared exported constant-time helper on main. Each module (cron, hook-signature, the test channel, email) has its own local `timingSafeEqual`.
  - `callConnector` and the gate are reused rather than ported, as the DECISIONS line records.
- **Brief items:**
  - The three feature keys come after `inbox.test`, and are off unless granted.
  - The catalog keys are all present. `inbox_window_closed` exists alongside `error.window_closed`, and the kind names were already in the catalog.
  - The `.env.example` file has the three `META_*` lines, each with a comment.
  - The `HUMAN_TODO` entry for the Graph version (`v27.0`, the source's value) is in place.
  - `THIRD_PARTY.md` has 5 rows: the four ported files and the test.
  - The edit to `packages/api-contract/test/contract.test.ts` only adds the new keys to the expected list. That file is not frozen.
- **Tests:** `meta.test.ts` has 24 cases with real assertions. `inboxText` throws on a missing key, so the catalog checks prove the keys exist.
- **Frozen contract files:** none changed (nothing under `packages/*/test/contract/**` or `docs/contracts/**`).

## Commands

- `pnpm test packages/server/test/inbox/meta/meta.test.ts packages/config/test/loader packages/config/test/templates packages/api-contract/test/contract.test.ts`: 6 files and 67 tests passed. `meta.test.ts` has 24 tests and took 20 ms inside verify.
- `pnpm verify`: exit 0, but it took **911.9 s**, over the brief's 900 s limit. Test phase 911.8 s, check 60.8 s, lint 3.2 s, typecheck 0.4 s; typecheck and lint ran alongside the test phase.
  - The builder measured 849 s for the same tree.
  - This step adds about 20 ms of tests, so the overrun comes from the size of the whole suite and from timing differences between machines, not from this step.
  - **Severity: SHOULD, for the orchestrator or chain.** Verify has almost no margin left against `verify_timeout_s`. No limit was raised and no test was cut.
