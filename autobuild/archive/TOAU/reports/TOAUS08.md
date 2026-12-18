STATUS: DONE

Done when:
- `pnpm verify`: exit 0 ("verify: ok in 755.9 s"; an earlier run hit my own 580 s shell timeout, the full run was repeated in the background).
- `pnpm test packages/server/test/connectors/oauth.test.ts packages/server/test/procedures/connections.test.ts packages/server/test/connectors/oauth-store.test.ts packages/server/test/isolation/connectors.test.ts`: 4 files, 111 tests passed (the fourth is the narrow K1 file).

What was built:
- `packages/server/src/connectors/oauth/revoke.ts`: `revokeTokens(db, connectionId)` returns `ok`, `none` or a code. It reads the connection and returns `none` when it is gone, has no `oauth.revokeUrl`, or its box holds no token. Otherwise it calls `openTokens` and `revokeRequest` (refresh token with hint `refresh_token`, else the access token), then `egress().request` with no transaction open. A 2xx is `ok`, another status is `http_<status>`, an `EgressError` gives its code, no client gives `oauth_not_configured`, an unopenable box gives `secrets_unavailable`. Any other error gives `revoke_failed`. It never throws and never returns a token or vendor text. It is exported from `connectors/index.ts`.
- `removeConnection(db, actor, id, { revoke })` in `connectors/store.ts` adds `revoke` to the audit details. It imports nothing from `oauth/`. It deletes the connection and its OAuth row whatever the outcome.
- The `connections.remove` handler calls `revokeTokens` before `removeConnection`.
- Tests: `describe('revoke ...')` in `packages/server/test/connectors/oauth.test.ts`, 9 cases through `connections.remove`:
  - the fake receives `/revoke` with the refresh token, the hint and the client's Basic proof; the connection and its OAuth row are gone; a second removal answers 404 and makes no new vendor call;
  - the access token is revoked when no refresh token is held;
  - a vendor 503, an `EgressError('timeout')` and an `EgressError('connect_failed')` still remove the connection, and the audit row holds `http_503`, `timeout` and `connect_failed`;
  - `oauth_not_configured` and `secrets_unavailable`;
  - no call for a connector without `revokeUrl` or a connection with no token (`none`);
  - no token or vendor text in the answer, the audit row, the outbox row or the trail.
  No test waits for a real timeout.
- `connections.test.ts` needed no change.

Deviations:
- The 503 and the timeout are made by wrapping the fake's gate in `setEgressForTests`, not by a mode of the fake vendor (`oauth-fake.ts` is not owned by this step).
- Extra outcome code `revoke_failed` for an unexpected error, so the removal can never depend on the vendor.

Skipped: none (no live vendor needed).

UI_DEFERRED: none; no screen built.
Searched for existing code (rule 14): not applicable; this is platform glue over TOAUS02/03 code. No duplicate of code already on main.
