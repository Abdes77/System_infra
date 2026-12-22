# TOAUS05 review: OAuth callback (app host) and finish (tenant host, starter's session)

No changes needed.

I reviewed this independently and formed my findings before reading `autobuild/reports/TOAUS05.md`.

The only file I changed is `autobuild/FABLE_OWED.md`. I appended the TOAUS05 row there, as the brief's "For the reviewer" section asks.

## What I checked

### Tenant from the state only
- Both hops get the tenant from the `oauth_state_peek` row and from nothing else.
- The callback ignores the request's host and query.
- The finish refuses with the same `400` when the row's tenant is not `host.tenant`, and consumes nothing.
- Nothing of a tenant is read before the peek.

### Peek and take (`3741_oauth_states.sql`)
- Peek is a plain `select`. It answers only for rows younger than 10 minutes whose tenant is `active`.
- Take is a single `delete … returning`, with the same age check and the same active-tenant check. Of two concurrent takes, exactly one wins, so two finishes cannot both store tokens.
- The KO1 race case proves this: one `ok`, one token call, one connect audit row.

### Where the callback forwards
- The sealed `host` is used only when it is a plain hostname and `resolveWorkspace` maps it to the state's own active tenant.
- Otherwise the forward goes to `<subdomain>.<tenantDomain()>` from `email_tenant_info`, and the subdomain is label-checked.
- The finish's own redirects are relative (`/settings/connections?...`).
- No request parameter or header can steer a `location`, so there is no open redirect.

### Verifier box
- It is opened with `openSecrets(row.tenantId, 'oauth_state:' + hash)`. AES-GCM binds the box to the tenant and the owner, through the HKDF tenant key and the AAD.
- The callback reads only `host` from the box. The verifier is used only in the token request.

### Checks in the finish before the take, in the brief's order
1. `authenticate`: its session tenant must equal the host tenant, and the person must still be a member.
2. The box must open.
3. The session's user must equal the box's `userId`.
4. A fresh `runtimeReader()` (made per request) must show `active`, and `stageRefusal({effect:'change'})` must allow it. Both `shut` and `restricted` are refused.
5. `connectors.core`, `connectors.oauth` and `oauthUsable` must all be on.
6. `accessFor(...).grants['config.edit.workflows']` must hold. These grants come from the published configuration, never a preview.

Every refusal leaves the state in place, and the tests assert that for each one.

### After the take
- Order: vendor error, then code shape (2048 characters, no control characters), then connection missing / disabled / no code flow, then client and redirect URI.
- The exchange goes through `egress()` with no transaction open, then `readTokenAnswer`, then `storeTokens(kind:'connect')` with the session's actor.

### Nothing secret leaves
- **Vendor text:** never reflected. The callback maps `error` through `vendorErrorCode`. The finish passes on only `^oauth_[a-z_]{1,40}$`, and maps anything else to `oauth_vendor_error`. Failure codes are limited to `^[a-z0-9_]{1,60}$`.
- **Headers:** every answer of both routes carries `cache-control: no-store` and `referrer-policy: no-referrer`. That covers the 400, the 302s, the 404 through `privately(fail())` and the 500 through `privately(internalError())`.
- **Logs:** neither route logs its query. Errors are logged only as `scrubError`. No middleware on the path logs URLs; I grepped `middleware/` for `console`.
- **Cookie:** the session cookie is `SameSite=Lax`, so a real browser sends it on the cross-site redirect chain from the vendor to the callback to the finish. The design therefore works outside the tests too.

### Tests (`packages/server/test/connectors/oauth.test.ts`)
- Every brief case is present, and the assertions are real: state left or not, token-call counts, status, audit-row counts.
- The header assertion sits in the shared `hop()` helper, so it runs on every answer.
- The leak test checks:
  - every answer and `location`;
  - the audit and outbox rows of both tenants;
  - captured console output and stdout/stderr, with a canary that proves the capture is live.

  The callback's forward is the one exception for state and code, which the brief requires. The forward is still checked for no verifier, hash or token.
- I found no mocks that hide the behaviour under test: the real gate, the fake vendor and `testApp()` are used.

### Rules 14 and 15, and contracts
- Nothing was copied, so `THIRD_PARTY.md` needs no row.
- No duplicate of existing code. The step reuses `authenticate`, `runtimeReader`, `stageRefusal`, `accessFor`, `resolveWorkspace` and the `hooksBase` pattern, all of which already exist.
- No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`).
- The three DECISIONS lines the brief requires are there word for word. Three more lines record the builder's deviations.

## Minor notes (no change)
- The grant check uses the loader's 30-second role cache, the same as every procedure, so a grant removed less than 30 seconds earlier can still pass. This matches the RPC path, and the builder recorded it under Deviations.
- When `tenantDomain()` is empty and no usable sealed host exists, the callback answers `400`. In production the client API refuses to serve without a valid tenant domain (`settingsRefusal`), so this case does not arise there.

## Commands run
- `pnpm test packages/server/test/connectors/oauth.test.ts packages/server/test/procedures/connections-oauth.test.ts` → `Test Files 2 passed (2)`, `Tests 41 passed (41)`.
- `node tools/checks/egress-only.mjs` → `egress-only ok`, exit 0.
- `pnpm verify` (run in the background) → `Test Files 893 passed | 17 skipped`, `Tests 32562 passed | 30 skipped`, `verify: ok in 869.0 s`, `EXIT 0`.
