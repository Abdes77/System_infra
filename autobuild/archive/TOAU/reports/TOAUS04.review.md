# TOAUS04 review: `connections.oauth.start` and `connections.oauth.status`

No changes needed.

The only edit is the row the brief asks for in `autobuild/FABLE_OWED.md` (TOAU, TOAUS04, independent review done on Opus at high, Fable second look owed). I formed these findings before reading the builder's report.

## What I checked

- **Grant and feature meta.** Both procedures carry `{ feature: 'connectors.oauth', scope: 'tenant', grant: 'config.edit.workflows' }`. `start` has `effect: 'change'` and `status` has `effect: 'read'`. The request path (`middleware/rpc.ts`) answers `NOT_FOUND` for an off feature and `FORBIDDEN` without the grant, and it refuses `change` in the restricted billing stage. The tests cover both procedures for a viewer (403), for a tenant without `connectors.oauth` (404) and for no session (401). The billing-stage matrix lists `connections.oauth.status` as a read.
- **The rule that needs both features (and `connectors.core`).** `startOAuthFlow` refuses with `connector_off` unless `connectors.core` is on and `oauthUsable(def, features)` passes (`connectors.oauth` plus the connector's own feature). Tests cover each missing key in a direct call and the connector's own feature through the API. Under the recorded DECISIONS line, `status` checks only its meta feature.
- **Tenant boundary.** `readConnection` goes through `getTenantDb`. A connection of another tenant and a malformed id both answer `NOT_FOUND`, through the API and through a direct call, and the other tenant gets no state row. The K1 inputs swap in B's `oauthConnectionId`, and the world's fingerprint includes `platform.oauth_states`. `isolation/procedures.test.ts` and `billing-stage/matrix.test.ts` pass (530 tests).
- **State and PKCE.** The state comes from `newState()` (32 bytes from `randomBytes`, base64url, 43 characters), and only `stateHash(state)` (SHA-256 hex) is stored. The verifier comes from `newVerifier()`, and the challenge is S256. The box `{ verifier, userId, host }` is sealed for the tenant and `oauth_state:<hash>`. The test opens it, checks that it does not open under another hash or another tenant, and checks that the verifier is not in clear in the box.
- **Leaks.** The answer is `{ url }` only. The audit detail is `{ connector }`, and the event payload is `{ connectionId }`. The test checks that the audit and outbox rows contain none of the state, hash, verifier or URL. Refusals carry only a code, and nothing is logged.
- **Redirect URI.** `oauthRedirectUri()` is built from `platformAppHost()` (environment only), so no host header or input can steer it. The request's host is used only as the sealed binding value (`ctx.tenant.host`, the resolved tenant host).
- **Order of refusals and error mapping.** The order follows the brief. `OAUTH_STATE_LIMIT` maps to `oauth_state_limit`, and `TENANT_NOT_FOUND` and other errors are rethrown. `SecretsUnavailableError` maps to `secrets_unavailable`. `guarded` maps `ConnectionInputError` to VALIDATION (422) and `ConnectionNotFoundError` to NOT_FOUND.
- **Status.** It is built from `readOAuthStatus`, and `connected` means a `connected_at` and a stored token, so a row made only by a lease is not connected (tested). It returns no token field, and the test checks that neither the access token nor the refresh token appears in the answer.
- **Duplicates (builder rule 15).** No earlier callback path, redirect helper or start flow exists on main. The code reuses `platformAppHost`, `sealSecrets`, `oauth_state_put`, `authorizeUrl`, `oauthClient`, `readConnection`, `lockConnection` and `commitChange`. Nothing was copied, so no `THIRD_PARTY.md` row is needed.
- **Frozen contract files.** The step changed none (`packages/*/test/contract/**`, `docs/contracts/**` are untouched).
- **DECISIONS.** The two required lines are present, plus one more that records the order of the state write and the audit write.

## Observations (no change; for TOAUS05)

- **Support sessions (low).** In a support session, `t.user.id` is the user being looked at. So the sealed `userId` names that user, not the staff member, and the staff id is not sealed (the audit row does record it). If the TOAUS05 finish binds the flow by `session.userId` alone, the staff member's support session and the user's own session would both match. TOAUS05 should decide whether a support session may finish the flow, or seal `staffId` too.
- **Orphaned state rows (low, recorded in DECISIONS).** The state row is written before the audit transaction. If a connection is disabled or removed between the check and the commit, the state row stays behind and expires after 10 minutes. It still counts toward `OAUTH_STATE_LIMIT` until then.

## Commands run

- `pnpm test packages/server/test/procedures/connections-oauth.test.ts packages/api-contract/test/contract.test.ts`: 32 passed.
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts`: 530 passed.
- `pnpm verify`, run in the background: exit 0 (`verify: ok in 867.2 s`, 892 test files passed, 17 skipped).
