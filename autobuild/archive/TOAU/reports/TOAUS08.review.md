# TOAUS08 review: Revoke at the vendor when a connection is removed

No changes needed.

What I checked (diff f4afcf1d..202b0da6, read before the builder's report):

- Correctness of `packages/server/src/connectors/oauth/revoke.ts`: `none` for a missing or
  malformed id (`readConnection` returns null), a connector without `oauth.revokeUrl`, and an
  empty box (`openTokens` returns `{}` for a null box). Refresh token with hint `refresh_token`
  first, else the access token with `access_token`. `2xx` gives `ok`, another status
  `http_<status>`, `EgressError` its code, no client `oauth_not_configured`,
  `SecretsUnavailableError` `secrets_unavailable`, and anything else `revoke_failed`. It never
  throws, and the result is always a short code with no token or vendor text.
- Token handling and where it goes: the request comes from `revokeRequest` (TOAUS02). Its policy is
  `policyOf(revokeUrl)`, which allows only the revoke URL's own host, port 443, no redirects and the
  10 s `OAUTH_TIMEOUT_MS`. The client's proof travels as the
  `Basic {{secret:oauthClientBasic}}` placeholder. `openTokens` opens the box only when the row's
  host is the connector's fixed host. The vendor's body is never read.
- No transaction is open during the call: `readConnection` runs its own `db.read`, which ends
  before `egress().request`. The handler is not wrapped in a transaction, and `removeConnection`'s
  `commitChange` starts after the call.
- The removal never depends on the vendor: the handler always calls `removeConnection` after
  `revokeTokens`. The audit detail gains only `revoke: <code>`. The event payload is still
  `{ connectionId }`. A second removal still answers `NOT_FOUND` (tested).
- Permissions: the request path checks `connectors.core` and `config.edit.workflows` before the
  handler runs, so a caller without the grant cannot trigger a revoke.
- Architecture: `connectors/store.ts` imports nothing from `connectors/oauth/` (grep). There is no
  duplicate: no other revoke-at-vendor code exists in `packages/server/src` (builder rule 15).
  Nothing under `protect` changed, `call.ts` included. No frozen contract file changed. No file
  was copied, so `THIRD_PARTY.md` needs no row.
- Tests (`describe('revoke…')` in `packages/server/test/connectors/oauth.test.ts`) prove each
  brief case through `connections.remove` with the TOAUS02 fake:
  - the fake receives `/revoke` with the refresh token, its hint and the Basic proof, and the
    connection, its box and its OAuth row are gone;
  - the access-token fallback;
  - `503`, a gate `timeout` and `connect_failed` all remove the connection, and the audit row
    names the code;
  - `oauth_not_configured` and `secrets_unavailable`;
  - no call is made for a connector without `revokeUrl` or a connection with no token;
  - no token or vendor text reaches the answer, the audit row, the outbox row or the trail.

  No test waits for a real timeout. `fake.reset()` runs `beforeEach`, so the token assertions
  are not order-dependent.
- A note, not a defect: `removeConnection`'s `revoke` option takes any string. Its only caller
  passes `revokeTokens`' bounded codes. A later caller must keep it to a code.

Commands run:
- `pnpm test packages/server/test/connectors/oauth.test.ts packages/server/test/procedures/connections.test.ts packages/server/test/connectors/oauth-store.test.ts packages/server/test/isolation/connectors.test.ts`: 4 files, 111 tests passed.
- `pnpm verify`: exit 0 (895 files passed, 17 skipped; `verify: ok in 781.9 s`).

As the brief asks, I appended the TOAUS08 row to `autobuild/FABLE_OWED.md`.
