# TOAUS08 · Revoke at the vendor when a connection is removed

## Outcome

Removing an OAuth connection also asks the vendor to forget its grant, when the connector names a
revoke URL (`autobuild/SPEC.md` Q37.65; RFC 7009). The removal never depends on the vendor.

- New `packages/server/src/connectors/oauth/revoke.ts`: `revokeTokens(db, connectionId)` →
  `'ok' | 'none' | <code>`. It reads the connection; `none` when it is gone, its connector has no
  `oauth.revokeUrl`, or the box holds no token. Otherwise `openTokens` (TOAUS03), then
  `revokeRequest(def, client, token, hint)` (TOAUS02) for the refresh token (hint
  `refresh_token`) when there is one, else the access token (hint `access_token`), sent with
  `egress().request` and no transaction open; a `2xx` is `ok`; an `EgressError` gives its code;
  another status `http_<status>`; no client configured `oauth_not_configured`; a box that does not
  open `secrets_unavailable`. It never throws for the vendor's sake and never puts a token or
  vendor text in its result.
- The `connections.remove` handler (`packages/server/src/procedures/connections.ts`) calls
  `revokeTokens` **before** `removeConnection`, and hands the outcome to it:
  `removeConnection(db, actor, id, { revoke })` adds `revoke: <outcome>` (`ok`, `none` or the
  code) to the audit details of `connection.remove` and otherwise stays as TOAUS03 left it (it
  deletes the connection and its `integration_oauth` row whatever the outcome). So
  `packages/server/src/connectors/store.ts` imports nothing from `connectors/oauth/` (no import
  cycle). A connection removed twice at once still answers `NOT_FOUND` for the second, and the
  vendor may be asked twice: that is harmless (RFC 7009 2.2).

Tests in `packages/server/test/connectors/oauth.test.ts`, `describe('revoke')`, through
`connections.remove` with the fake vendor of TOAUS02: the fake receives `/revoke` with the refresh
token and the client's proof; the connection, its box and its OAuth row are gone; a vendor that
answers `503`, and one that does not answer (an egress set with `setEgressForTests` that throws
`EgressError('timeout')`, or a dropped socket): the connection is removed all the same and the
audit row names the code; a connector without `revokeUrl` and a connection with no token make no
call; no token in the audit row, the outbox row or the answer. No test waits for a real timeout.

## Read

- `autobuild/SPEC.md` Q37.65
- `packages/server/src/procedures/connections.ts` (`remove`); `packages/server/src/connectors/store.ts` `removeConnection`; `packages/server/src/connectors/oauth/{flow,store}.ts`
- `packages/server/test/connectors/oauth.test.ts`, `packages/server/test/connectors/oauth-fake.ts`

## Owns

- `packages/server/src/connectors/oauth/revoke.ts` (new); the `remove` handler in `packages/server/src/procedures/connections.ts`; the optional `revoke` member of `removeConnection` in `packages/server/src/connectors/store.ts`
- `packages/server/test/connectors/oauth.test.ts` (the `revoke` block); cases in `packages/server/test/procedures/connections.test.ts` if an existing expectation of `remove` needs the new audit member

## Do not change

- The paths under `protect`, among them `packages/server/src/connectors/call.ts`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/connectors/oauth.test.ts packages/server/test/procedures/connections.test.ts packages/server/test/connectors/oauth-store.test.ts` passes with the cases above
- `pnpm test packages/server/test/isolation/connectors.test.ts` passes (the narrow K1 file; the gate runs `pnpm kpi:k1 --gate` after you)

## Out of scope

- Revoking on a refused refresh or on a disabled connection; any screen.

## For the reviewer (independent: you did not see the work)

The token is sent to the vendor here. Check: it goes only to the connector's own revoke host with
the client's proof as a placeholder; no transaction is open during the call; a slow or failing
vendor cannot keep a connection alive or block the request beyond the gate's timeout; nothing of
the token or the vendor's answer reaches the audit row, the event or the answer; the store does
not import the OAuth folder. Flag as MUST any duplicate of code main already has (builder rule
15). Do not read `autobuild/reports/TOAUS08.md` before you have formed your own findings. Then
append one row to `autobuild/FABLE_OWED.md`: `| TOAU | TOAUS08 | independent review of revoke on remove (token handling) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |`.
