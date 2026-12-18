STATUS: DONE

# TOAUS05: Callback on the app host, finish on the tenant host under the starter's session, and the KO1 code-flow test

## What was built

- `packages/server/src/connectors/oauth/redirect.ts`: `OAUTH_FINISH_PATH = '/api/connections/oauth/finish'`, exported next to `OAUTH_CALLBACK_PATH`. `connectors/index.ts` re-exports it.
- `packages/server/src/connectors/oauth/callback.ts` (new) holds the flow logic:
  - `readOAuthQuery`: exactly one `state` that passes `isStateShape`, at most one `code` and at most one `error`.
  - `oauthForward` (hop 1): `oauth_state_peek` (consumes nothing). It then opens the box only to read `host`, and uses that host only when `resolveWorkspace(host)` names the state's own active tenant. Otherwise it uses `<subdomain>.<tenantDomain()>` from `email_tenant_info`. The forward carries `state` plus `code`, or `error=<vendorErrorCode(error)>`.
  - `finishOAuthFlow` (hop 2): peek, and the row's tenant must be the host's tenant. Before the take, in the brief's order: `authenticate` → `oauth_not_signed_in`; the box opens → `secrets_unavailable`; the starter's userId → `oauth_wrong_user`; `runtimeReader().get` made fresh per request plus `stageRefusal({effect:'change'})` → `tenant_locked`; `connectors.core`, `connectors.oauth` and `oauthUsable` → `connector_off`; the grants from `accessFor` → `oauth_no_grant`.
  - After the checks: `oauth_state_take`, then the error, the code, the connection and the client checks. The exchange is `tokenRequest` + `egress().request` with no transaction open, then `readTokenAnswer`, then `storeTokens(..., kind: 'connect')` with the session's actor.
- `packages/server/src/routes/oauth-callback.ts` (new): one `RouteModule`, stage `host`, with both GET routes.
  - Every answer, including the 400, 404, 500 and each 302, carries `cache-control: no-store` and `referrer-policy: no-referrer`.
  - An unusable state gets `400 {"code":"oauth_state_invalid"}`. The finish answers 404 on a host that is not a workspace.
  - Outcomes are 302s to `/settings/connections?oauth=ok` or `?oauth=failed&code=<code>`.
  - A thrown error is logged only as `scrubError(error)`. Neither route logs its query.
- One line in `packages/server/src/routes/index.ts`.
- `packages/server/test/connectors/oauth.test.ts` (new): KO1 code flow, 23 cases.
- Six `TOAUS05:` lines at the end of `docs/DECISIONS.md`: the three from the brief plus three clarifications.

## Done when

1. `pnpm verify` exits 0. Ran it in the background:
   `verify: pnpm typecheck ok`, `pnpm lint ok`, `pnpm check ok`, `Test Files 893 passed | 17 skipped (910)`, `Tests 32562 passed | 30 skipped`, `verify: ok in 946.6 s`, `EXIT 0`.
2. `pnpm test packages/server/test/connectors/oauth.test.ts packages/server/test/procedures/connections-oauth.test.ts` gives `Test Files 2 passed (2)`, `Tests 41 passed (41)`. The brief's cases, in order:
   - **The full flow:** start as the owner, `fake.issueCode(challenge)`, callback on `https://<platformAppHost()>`, then a 302 to `https://<ws.host>/api/connections/oauth/finish`. The finish with the owner's cookie goes to `/settings/connections?oauth=ok`. The token request carries the code, the verifier and the redirect URI. Status is connected, with expiry about 1 h and scopes `['me.read']`. The audit actor is the owner. `connections.test` reaches `/api/me` with `Bearer <issued access token>`.
   - **The callback consumes nothing:** called twice it gives the same forward, the row stays, and a finish still works. Called on another tenant's host, it still forwards to the state's tenant.
   - **Finish refusals that leave the state:**
     - no cookie → `oauth_not_signed_in`, then the owner finishes;
     - viewer or sales cookie → `oauth_wrong_user`, then the owner finishes;
     - another tenant's cookie → `oauth_not_signed_in`;
     - the starter lost `config.edit.workflows` (mover demoted, `resetLoaderCaches`) → `oauth_no_grant`;
     - the billing stage set by the migrator to `shut`, then `restricted` → `tenant_locked`, and the flow finishes once unlocked;
     - `connectors.oauth` off → `connector_off`.
   - **Twice and racing:** the same state finished twice gives 400 `oauth_state_invalid` the second time, with status, audit rows and token calls unchanged. Two finishes at once give exactly one `ok`, one token call and one connect audit row.
   - **Forged, malformed and expired:** a forged state and every malformed query (no state, wrong shape, two states, two codes, two errors) get 400 on both hops. The finish on the app host gets 404. A row with `created_at` set back 11 minutes by the migrator gets 400 on both hops, with no sleep.
   - **Vendor errors:** `error=access_denied` is forwarded as `oauth_access_denied` and the finish fails with that code, spending the state. Error text that is not a code becomes `oauth_vendor_error` and the text is never reflected.
   - **Bad codes and failed exchanges:** no code, a code over 2048 characters, or a control character → `oauth_bad_code`. `invalid_grant` from the token endpoint → `oauth_invalid_grant`, without the vendor's description. A verifier that does not match → `oauth_invalid_grant`.
   - **The connection after the take:** `connection_disabled`, `connection_missing`, `oauth_not_configured`.
   - **The sealed host:** a `host` in the box naming another tenant, a foreign host, or a malformed host is never used; the forward goes to the registered host. A finish on the other tenant's host gets 400. A box that does not open forwards to the registered host, and the finish answers `secrets_unavailable` with the state left.
   - An `afterEach` deletes both tenants' `platform.oauth_states` rows as the migrator.
3. **Header and leak assertions** (same run). The `hop()` helper asserts both headers on every answer of both hops: each 400, 302, 404. The final case checks every answer, every `location`, the audit and outbox rows of both tenants, and the captured console and stdout/stderr. It looks for every form in `needles.ts` of each state, code, state hash, verifier and token, and finds none. The one exception is the callback's forward, which carries the state and code by design; it is checked for no verifier, hash or token. The case also proves the needles hit the forwards and that the console capture is live, using a canary.
4. `node tools/checks/egress-only.mjs` gives `egress-only ok: 1937 files read, 633 server files checked ...` and exit 0.
5. `grep -c "^TOAUS05:" docs/DECISIONS.md` gives 6, which includes the three required lines verbatim.

I also ran one mutation check: with the wrong-user check disabled, "refuses another member's session" fails. The code was restored afterwards.

## Deviations

- The brief writes the grant as `{ kind: 'authorization_code', ... }`. The existing `TokenGrant` uses `type`, so the code uses `type`.
- **The forward's `location` holds the state and the code.** Hop 1 of the brief requires this. The KO1 "no code in any location" rule is applied to every other answer, and to the forward only for verifier, hash and tokens (recorded in DECISIONS).
- A code that could never be exchanged (over 2048 characters or with a control character) is not forwarded by hop 1. The finish then answers `oauth_bad_code`.
- The pre-take `connector_off` check also needs `connectors.oauth` itself, the same rule as `startOAuthFlow`. It reads the connection only to get its connector's own feature.
- **Unexpected errors:** the callback answers a 500 (the shared `internalError` with the private headers) and the finish answers `oauth=failed&code=oauth_error`. Both log only `scrubError`.
- A box without `host` (TOAUS04 leaves it to this step) forwards to the registered subdomain host (DECISIONS).
- The grant check reads `accessFor(...).grants`, so it shares the loader's role cache (30 s), as every procedure does.

## Skipped

- No live checks: everything runs against the fake vendor. No `docs/HUMAN_TODO.md` entry is needed.

## Rule 14/15

No generic code here: these are platform-specific routes on existing pieces. No search was made and nothing was copied, so no `THIRD_PARTY.md` row. Reused rather than ported: `resolveWorkspace`, `email_tenant_info` + `tenantDomain()` (the `hooksBase` pattern), `authenticate`, `runtimeReader`, `stageRefusal`, `accessFor`, `vendorErrorCode`, `tokenRequest`, `readTokenAnswer`, `storeTokens`, `egress()`.

## UI deferred (for `autobuild/UI_DEFERRED.md`)

| TOAU | TOAUS05 | The connections settings page reads `?oauth=ok` / `?oauth=failed&code=<code>` after the finish's redirect and shows the outcome, with a catalog text per code (`oauth_not_signed_in`, `oauth_wrong_user`, `tenant_locked`, `connector_off`, `oauth_no_grant`, `oauth_state_invalid`, `oauth_bad_code`, `oauth_<vendor error>`, `oauth_vendor_error`, `oauth_invalid_grant`, `connection_missing`, `connection_disabled`, `oauth_off`, `oauth_not_configured`, `secrets_unavailable`, egress codes, `oauth_error`) | `connections.oauth.status`, `connections.oauth.start` |
