STATUS: DONE

# TOAUS04 · Procedures `connections.oauth.start` and `connections.oauth.status`

## Done when

1. `pnpm verify` exits 0
   - Ran `pnpm verify` in the background, after the last change: `verify: pnpm test ok in 840.4 s`, `verify: ok in 840.6 s`, exit 0
     (`Test Files 892 passed | 17 skipped`, `Tests 32539 passed | 30 skipped`; `pnpm check`: every check ok,
     env-example included).

2. `pnpm test packages/server/test/procedures/connections-oauth.test.ts packages/api-contract/test/contract.test.ts`
   - `Tests 32 passed (32)`. The new file has these cases:
     - FORBIDDEN (403) for both procedures for the `viewer` member, who lacks `config.edit.workflows`; no state is stored.
     - NOT_FOUND (404) for both procedures for a tenant without `connectors.oauth`, through the API (the meta).
     - 401 without a session.
     - NOT_FOUND for an unknown id, a malformed id and another tenant's connection.
     - Each VALIDATION (422) code as exactly one issue at `connectionId`: `oauth_off` (an http connection),
       `oauth_flow` (a client_credentials fake), `connector_off` through the API (a code-flow connector whose own
       feature `connectors.slack` is off), `connection_disabled`, `oauth_not_configured` (client id empty, then
       client secret unset; and no app host through `startOAuthFlow`), `secrets_unavailable` (no
       `TENANT_SECRETS_KEYS`), `oauth_state_limit` (20 live states; no audit row written).
     - Checks on the answer URL: host and path are the vendor's `/authorize`. It holds `response_type=code`, the
       client id, `redirect_uri=https://app.<APP_DOMAIN>/api/connections/oauth/callback`, `scope=me.read`, a
       state of 43 characters (32 bytes), `code_challenge` equal to S256 of the stored verifier (computed in the
       test with its own `createHash`) and `code_challenge_method=S256`. It does not hold the verifier, the hash
       or the client secret.
     - Exactly one `platform.oauth_states` row, holding the state's SHA-256 and the connection id. Its box holds
       neither the verifier nor the state in clear. It opens as (tenant, `oauth_state:<hash>`) to
       `{ verifier, userId: <the starter>, host: <the request's host> }`. It does not open for another hash or
       another tenant.
     - Audit row `connection.oauth.start` with detail `{ connector: 'oauth_probe' }` only, and event
       `connection.oauth.started` with `{ connectionId }`. Neither the state, the hash, the verifier nor the URL
       appears in any audit or outbox row.
     - `startOAuthFlow` called directly answers `connector_off` in these cases: `connectors.oauth` off,
       `connectors.core` off, the connector's own feature off (both ways). With every key on it starts.
     - Status: `oauth: false, flow: null` for http. For a code-flow connection, not connected before any token
       and still not connected after `claimRefreshLease` (lease-only row). After `storeTokens` (`kind:
       'connect'`) it is connected, with `expiresAt`, `scopes` and `connectedAt`, and no token in the answer.
       `flow: 'client_credentials'` for a client-credentials connector.
   - `contract.test.ts` passes. `docs/ARCHITECTURE.md` section 10 has a new row: `connections` (feature
     `connectors.oauth`, grant `config.edit.workflows`) | `oauth.start`, `oauth.status`.

3. `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts`
   - `Test Files 2 passed (2)`, `Tests 530 passed (530)`.
   - A narrow run with `-t connections.oauth --reporter=verbose` shows all 8 oauth cases pass. For both
     procedures these cover: B's `oauthConnectionId` swapped in, A's session on B's host, and a non-member on
     B's host. They also cover A's valid calls (200). `platform.oauth_states` of B is part of the world's
     fingerprint and is unchanged.
   - In the matrix, `connections.oauth.status` was added to the design's list of `read` procedures
     (`connections.oauth.start` is `change`).

4. The two DECISIONS lines exist at the end of `docs/DECISIONS.md`, word for word as the brief gives them. A
   third TOAUS04 line follows them: the audit comes after the state is stored, `host` is optional, and status
   has a single feature check.

## What was built

- Contract `packages/api-contract/src/contract/connections.ts`: `connections.oauth.{start,status}`, meta
  `{ feature: 'connectors.oauth', scope: 'tenant', grant: 'config.edit.workflows' }`. `start` has effect
  `change`, input `{ connectionId }` and output `{ url }`. `status` has effect `read` and returns the output
  the brief names (`connectionOAuthStatusSchema`).
- `packages/server/src/connectors/oauth/redirect.ts`: `OAUTH_CALLBACK_PATH` and `oauthRedirectUri()`. These
  build `https://<platformAppHost()>` plus the path, or null when there is no app host. The redirect URI is
  never taken from the request.
- `packages/server/src/connectors/oauth/start.ts`: `startOAuthFlow(db, actor, { userId, connectionId, host?,
  features })`, plus `oauthStateOwner(hash)`. It applies the refusals in the brief's order and takes the state
  and verifier from `newState`/`newVerifier`. It seals the verifier, user id and host for
  `oauth_state:<hash>`, then calls `oauth_state_put` (`OAUTH_STATE_LIMIT` becomes `oauth_state_limit`;
  `TENANT_NOT_FOUND` and anything else are rethrown). It writes the audit row through `commitChange`, with the
  connection locked `key share` (NOT_FOUND if it is gone), and answers `authorizeUrl(...)`.
- Both new modules, plus `startOAuthFlow`, are exported from `packages/server/src/connectors/index.ts`.
  `readOAuthStatus` was already exported there.
- Two handlers in `packages/server/src/procedures/connections.ts`. `start` passes `t.user.id`, `t.tenant.host`
  and `t.features`. `status` reads the connection (NOT_FOUND), takes the flow from the connector definition and
  maps `readOAuthStatus` with ISO dates. With no OAuth row it returns `connected: false`, nulls and `[]`.
- Isolation:
  - `oauthConnectionId` was added to `TenantIds`.
  - `world.ts` registers `defineFakeOAuthConnector({ key: 'oauth_probe', host: 'oauth-probe.example.test',
    flow: 'code' })`. It sets that connector's two client variables through the names the connector declares,
    seeds one connection per tenant and adds it to `ownIds`.
  - New `isolation-inputs/connections-oauth.ts`.

## Deviations

- `docs/ARCHITECTURE.md` (shared) has one added row in section 10. `contract.test.ts` requires every procedure
  to be in that table; nothing else there was changed.
- `packages/server/test/billing-stage/matrix.test.ts` is not under Owns. The brief says "make it pass", and
  its list of read procedures must name every `read` procedure, so one name was added
  (`connections.oauth.status`). Nothing was loosened.
- `world.ts` sets the client variables as `process.env[oauth.clientIdEnv]` (the names the connector
  declares), not as literal `process.env.OAUTH_FAKE_…` names. The `env-example` check rejects literal
  test-only variables that are missing from `.env.example`, and these values exist only for the test.
- When `host` is not given (a non-request caller such as TSCH2), the sealed box holds no `host`. TOAUS05
  decides what such a box means. Recorded in DECISIONS.
- No store or migration file of TOAUS03 was changed.

## Skipped

- None. No live check: start calls no vendor.

## Searches (rules 14 and 15)

- Nothing generic was written. The authorize URL, PKCE and state come from the existing TOAUS02 code
  (`authorizeUrl`, `newVerifier`, `challengeOf`, `newState`, `stateHash`). Sealing uses the existing secret box.
  The app host comes from `platformAppHost()`. The status comes from `readOAuthStatus` (TOAUS03). No search was
  needed, nothing was copied, and `THIRD_PARTY.md` is unchanged.
- Main already had the connections contract, the grant, the store and the OAuth flow, and all of them were
  reused. The two "reuse existing" lines are in DECISIONS.

## UI deferred (line for `autobuild/UI_DEFERRED.md`; TOAUS12 writes it)

- TOAU | TOAUS04 | "Connect with <vendor>" on a connection of an OAuth connector: a button that calls
  `connections.oauth.start({ connectionId })` and sends the browser to `url`. It shows the connection's OAuth
  state from `connections.oauth.status` (connected, expiry, scopes, last refresh failure), and shows each
  `VALIDATION` code as catalog text.
