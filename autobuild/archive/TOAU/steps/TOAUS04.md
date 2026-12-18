# TOAUS04 · Procedures `connections.oauth.start` and `connections.oauth.status`

## Outcome

An administrator can start the authorization code flow of a connection and read its OAuth state
through the API (`autobuild/SPEC.md` Q37.62, Q37.65; the spec's step TOAUS06 "status" is built
here, beside start). No screen: the "Connect with <vendor>" screen is a row for
`autobuild/UI_DEFERRED.md` (TOAUS12 writes it).

**Contract** (`packages/api-contract/src/contract/connections.ts`, nested under the existing
`connections` object as `oauth: { start, status }`), meta `{ feature: 'connectors.oauth', scope:
'tenant', grant: 'config.edit.workflows' }` — the grant every `connections.*` procedure uses
(design part 8 2.16; `customize` implies it):

- `start`: `effect: 'change'`, input `{ connectionId: string }`, output `{ url: string }`.
  `NOT_FOUND` for no connection of this tenant (also a malformed id); `VALIDATION` with one issue
  at `connectionId`: `oauth_off` (its connector has no `oauth`), `oauth_flow` (its connector uses
  `client_credentials`: no person signs in), `connector_off` (`connectors.core` off, or `oauthUsable(def, features)` of TOAUS02 false:
  `connectors.oauth` and the connector's own feature must both be on),
  `connection_disabled`, `oauth_not_configured` (client id or secret variable empty, or no app
  host), `secrets_unavailable` (no `TENANT_SECRETS_KEYS` to seal the verifier), `oauth_state_limit`
  (the platform's `OAUTH_STATE_LIMIT`).
- `status`: `effect: 'read'`, input `{ connectionId: string }`, output `{ oauth: boolean, flow:
  'code' | 'client_credentials' | null, connected: boolean, expiresAt: string | null, scopes:
  string[], connectedAt: string | null, refreshedAt: string | null, refreshFailedAt: string |
  null, refreshFailedCode: string | null }` from `readOAuthStatus` (TOAUS03; `connected` as it
  defines it, so a lease-only row is not connected). Never a token.

**Start** (handler in `packages/server/src/procedures/connections.ts`, logic in a new
`packages/server/src/connectors/oauth/start.ts` as `startOAuthFlow(db, actor, { userId,
connectionId, host?, features }) → { url }`, exported from `packages/server/src/connectors/index.ts`
with `readOAuthStatus` so TSCH2 can call both): read the connection (`readConnection`), apply the
refusals above, make `newState()` and `newVerifier()` (TOAUS02), seal `{ verifier, userId, host }`
— `userId` the starter, `host` the start request's resolved tenant host (`ctx.tenant.host`), both
used by the finish route of TOAUS05 to bind the flow to the starter's session (decision of the plan
review, RFC 6749 §10.12) — with `sealSecrets(tenantId, 'oauth_state:' + stateHash(state), …)` (the box is bound to its own
state hash, so a box copied to another row opens nowhere), call
`platformApi().oauth_state_put(stateHash(state), tenantId, connectionId, box)` (map
`OAUTH_STATE_LIMIT`, and `TENANT_NOT_FOUND` as an error), write the audit row
`connection.oauth.start` (`{ connector }`, no state, no URL) through `commitChange`, and answer
`authorizeUrl(def, { clientId, redirectUri, state, challenge: challengeOf(verifier) })`. The
redirect URI is `https://<platformAppHost()>/api/connections/oauth/callback` (in production
`app.<APP_DOMAIN>`; in test hosting `platformAppHost()` is `APP_DOMAIN` itself, so never write
`app.` by hand): put
`OAUTH_CALLBACK_PATH` and `oauthRedirectUri()` (null when `platformAppHost()` is empty) in a new
`packages/server/src/connectors/oauth/redirect.ts`, which TOAUS05 mounts. The verifier and the
state hash never appear in an answer, an audit row, an event or an error.

**Isolation and the stage matrix.** Add `oauthConnectionId` to `TenantIds`
(`packages/server/test/isolation-inputs/types.ts`) and seed it in
`packages/server/test/isolation/world.ts` beside `connectionId`: a connection of a fake code-flow
connector registered with `defineFakeOAuthConnector` of
`packages/server/test/connectors/oauth-fake.ts` (key `oauth_probe`, fixed host
`oauth-probe.example.test`; set its two `OAUTH_FAKE_*` variables for the suite). Entries for both
procedures in a new `packages/server/test/isolation-inputs/connections-oauth.ts` (swap
`connectionId` for B's `oauthConnectionId`: `NOT_FOUND`, B's rows and states unchanged). The
billing-stage matrix (`packages/server/test/billing-stage/matrix.test.ts`) picks them up from
the inputs; make it pass.

Add at the end of `docs/DECISIONS.md`:
`TOAUS04: reuse existing platformAppHost() (packages/server/src/domain.ts) for the redirect URI instead of a new variable or the source's callback configuration`,
`TOAUS04: reuse existing connections contract and grant config.edit.workflows (packages/api-contract/src/contract/connections.ts) for connections.oauth.*; the spec's status step (TOAUS06 of the outline) is built here with start`.

## Read

- `autobuild/SPEC.md` Q37.62, Q37.65
- `packages/api-contract/src/contract/connections.ts`, `packages/server/src/procedures/connections.ts`
- `packages/server/src/connectors/oauth/{flow,pkce,state,store}.ts` (TOAUS02, TOAUS03), `packages/server/test/connectors/oauth-fake.ts`
- `packages/server/src/domain.ts` lines 195–205; `packages/db/src/platform-api.ts` `oauth_state_put`
- `packages/server/test/isolation-inputs/connections.ts`, `packages/server/test/isolation/world.ts` lines 660–680 and 915–925
- `packages/server/test/procedures/connections.test.ts` lines 1–120 (test shape); `docs/HOWTO.md` "Set `effect` on a new procedure"

## Owns

- `packages/api-contract/src/contract/connections.ts` (the `oauth` member), `packages/server/src/procedures/connections.ts` (two handlers)
- `packages/server/src/connectors/oauth/start.ts`, `packages/server/src/connectors/oauth/redirect.ts` (new); exports in `packages/server/src/connectors/index.ts`
- `packages/server/test/procedures/connections-oauth.test.ts` (new), `packages/server/test/isolation-inputs/connections-oauth.ts` (new), `packages/server/test/isolation-inputs/types.ts` and `packages/server/test/isolation/world.ts` (the new id)
- `docs/DECISIONS.md` (lines at the end)

## Do not change

- The paths under `protect`; `packages/server/src/connectors/call.ts`; the store of TOAUS03 except to fix a defect (say so in the report).

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/procedures/connections-oauth.test.ts packages/api-contract/test/contract.test.ts` passes, with: a member without `config.edit.workflows` gets `FORBIDDEN` for both; a tenant without `connectors.oauth` gets `NOT_FOUND`; each `VALIDATION` code above; the answer URL holds `response_type=code`, the client id, the redirect URI on the app host, the scopes, a state of 43 characters, `code_challenge` = S256 of the stored verifier and `code_challenge_method=S256`, and no verifier; exactly one `platform.oauth_states` row with the state's SHA-256 and a box that does not hold the verifier in clear and opens (as the tenant and `oauth_state:<hash>`) to the starter's id and the request's host; through the API a tenant without `connectors.oauth` gets `NOT_FOUND` (the meta), and the connector's own feature off gives `connector_off`; `startOAuthFlow` called directly answers `connector_off` when `connectors.oauth`, `connectors.core` or the connector's own feature is off (the same rule as the finish of TOAUS05); status before and after `storeTokens`, and `connected` false for a lease-only row
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts` passes with both procedures (the narrow K1 file; the gate runs `pnpm kpi:k1 --gate` after you, you need not)
- the two DECISIONS lines exist

## Out of scope

- The callback (TOAUS05); refresh, client-credentials tokens (TOAUS06); any screen.

## For the reviewer (independent: you did not see the work)

This adds grant-guarded procedures and starts a sign-in-like flow. Check the grant and feature
meta and the two-feature rule, that a connection of another tenant is never found, that the state
is 32 random bytes and stored only hashed, that the verifier, the starter and the host are sealed
for the state's own hash and never answered, audited or logged, and that the redirect URI cannot be steered by the request (host header,
input). Flag as MUST any duplicate of code main already has (builder rule 15). Do not read
`autobuild/reports/TOAUS04.md` before you have formed your own findings. Then append one row to
`autobuild/FABLE_OWED.md`: `| TOAU | TOAUS04 | independent review of connections.oauth.start and .status (permissions, sign-in-like start) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |`.
