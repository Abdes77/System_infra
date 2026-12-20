# TOAUS02 · `ConnectorDef.oauth`, feature key `connectors.oauth`, the pure flow code, a fake vendor

## Outcome

The connector registry can describe an OAuth 2 connector, and the pure code that every later step
uses to talk OAuth to a vendor exists and is proven through the real gate against a local fake
vendor (`autobuild/SPEC.md` Q37.60, Q37.67; `docs/design/part-37.md` M2: OAuth is added to the
gate's connectors, not beside them).

1. **Registry member** in `packages/server/src/connectors/registry.ts`:
   `ConnectorDef.oauth?: ConnectorOAuth` with `flow: 'code' | 'client_credentials'`,
   `authorizeUrl?`, `tokenUrl`, `scopes: string[]`, `clientIdEnv`, `clientSecretEnv`,
   `extraParams?: Record<string, string>`, `revokeUrl?`, and `clientAuth?: 'basic' | 'body'`
   (how the client proves itself at the token and revoke URLs; default `basic`, RFC 6749 2.3.1).
   `defineConnector` refuses (TypeError, like its other checks): an OAuth connector whose hosts
   are not `fixed`; a token, authorize or revoke URL that is not `https`, has user info, a
   fragment or a port, or whose host is not in `hosts.fixed`; `code` without `authorizeUrl`,
   `client_credentials` with one; env names outside `^OAUTH_[A-Z0-9_]{1,60}$`; a scope with a
   space or empty; an `extraParams` name among `response_type, client_id, redirect_uri, scope,
   state, code_challenge, code_challenge_method`; and, for every connector, a secret named in the
   exported `OAUTH_SECRET_NAMES` (`oauthAccessToken`, `oauthRefreshToken`, `oauthClientBasic`,
   `oauthClientSecret`): those names belong to the platform.
2. **Feature key** `connectors.oauth` in `packages/config/src/features.ts` (starts off;
   description: OAuth 2 sign-in of connections to outside systems, off unless granted). One rule
   for every later step: a connector with `oauth` is usable only when `connectors.oauth` **and**
   its own feature are on. Export it as `oauthUsable(def, features)` from `registry.ts`
   (`connectors.core` stays the procedures' own feature check); TOAUS04, TOAUS05 and TOAUS06 call it.
3. **Pure code** under `packages/server/src/connectors/oauth/` (no database; `egress()` is not
   called here — the functions build requests and read answers):
   - `pkce.ts`: `newVerifier()` (32 random bytes, base64url, 43 characters) and
     `challengeOf(verifier)` (S256: base64url of SHA-256), from `node:crypto`.
   - `state.ts`: `newState()` (32 random bytes, base64url) and `stateHash(state)` (SHA-256, 64
     lower-case hex: the only form `platform.oauth_states` stores), `isStateShape(text)`.
   - `flow.ts`: `oauthClient(def)` → `{ id, secret } | null` from `process.env[clientIdEnv]` and
     `[clientSecretEnv]` (null when either is empty: callers answer `oauth_not_configured`);
     `authorizeUrl(def, { clientId, redirectUri, state, challenge })` (`response_type=code`,
     scopes joined by one space, `code_challenge_method=S256`, then `extraParams`);
     `tokenRequest(def, client, grant)` for `authorization_code` (code, verifier, redirect URI),
     `refresh_token` and `client_credentials`, and `revokeRequest(def, client, token, hint)` →
     `{ request: EgressRequest, secrets, policy }`: a form body, the client's proof as
     `authorization: Basic {{secret:oauthClientBasic}}` (the gate fills it) or, for `body`, as
     `client_id`/`client_secret` in the form. The gate redacts only the values it injected for a
     placeholder; a token request's body values (code, verifier, refresh token, a `body` client
     secret) are never handed to the gate as `secrets`, and the gate never records a body. The
     policy is the token (or revoke) URL's host only, port 443, no redirect, 10 s, 64 KiB;
     `readTokenAnswer(res, now)` → `{ ok: true, tokens: { accessToken, refreshToken?, expiresAt:
     Date | null, scopes } } | { ok: false, code }`: JSON; `token_type` may be missing but when
     present must be `bearer` (any case); tokens non-empty, at most 16 KiB (tokens are written by
     the platform, not typed by an administrator, so the 4096-character input cap of `store.ts`
     does not apply) and with no control character; `expires_in` a positive integer; no
     `expires_in` but a refresh token: expiry in 3600 s (a default lifetime, so the token is
     refreshed rather than trusted for ever; record the choice in `docs/DECISIONS.md`); neither:
     `expiresAt` null; a vendor `error`
     becomes `oauth_<error>` only when it matches `^[a-z_]{1,40}$`, else `oauth_vendor_error`;
     anything else `oauth_bad_answer`. `readTokenAnswer` returns no vendor text at all. No code
     path returns, throws or logs a token, a code, a verifier, the client secret or the vendor's
     `error_description`. Also export
     `vendorErrorCode(value)` (the same rule) for the callback of TOAUS05.
4. **Fake vendor** for every later test, `packages/server/test/connectors/oauth-fake.ts`, on
   `startTestServer` and `createTestEgress` of `@erp/egress/testing` (as `support.ts` does):
   `/authorize` is never called (the test plays the browser: `fake.issueCode(challenge)`),
   `/token` (checks the client proof, the code once, `S256(verifier) = challenge`, the redirect
   URI; rotates refresh tokens, old one dead), `/revoke`, `/api/me` (needs the current bearer);
   switches for an error answer, an `expires_in`, no rotation; the requests it received. And
   `defineFakeOAuthConnector({ key, host, flow, revoke? })` for test-only connectors (feature
   `connectors.oauth`; one operation `me`, `GET https://<host>/api/me` with `authorization: Bearer
   {{secret:oauthAccessToken}}`, which is also its `test`; env names `OAUTH_FAKE_*`; a second call with a key already registered returns that connector, so several test files and the
   isolation world can share one key). Set the fake's variables with `vi.stubEnv` or by a computed name
   (`process.env[name] = …`), never a written-out `process.env.OAUTH_…`: `node
   tools/checks/env-example.mjs` requires every written-out name in `.env.example`.
5. Tests in `packages/server/test/connectors/oauth-flow.test.ts`: the PKCE example of RFC 7636
   appendix B; state shape and hash; every refusal of `defineConnector` above; the authorize URL's
   parameters; each grant through the real gate against the fake vendor (the client secret never
   appears in a URL or header the gate records, only as the placeholder); a vendor that answers a
   refresh with the same refresh token gives back the real value (not `[secret]`); no result of
   any function echoes the client secret; every refusal of `readTokenAnswer` (a `token_type` that
   is not bearer, a token over 16 KiB, a missing `expires_in` with and without a refresh token),
   with no `error_description` text in the result; `oauthUsable` for the four combinations of the
   two features. No test waits for a real timeout: a slow or silent vendor is an egress set with
   `setEgressForTests` that throws `EgressError('timeout')`, or a dropped socket.

**Port or write.** Builder rule 15: run once `git clone --depth 1 --branch claude/autobuild
https://github.com/Abdes77/customer-support <scratch folder>`. If it is reachable, read
`packages/integrations/src/oauth.ts`, `packages/scheduling/src/oauth.ts`,
`packages/channels/email/src/providers/oauth.ts` and port only what main lacks (PKCE, state,
authorize URL, token answer parsing), each copied file with its `THIRD_PARTY.md` row (source URL
and branch, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`, licence "owner's own code",
changes). If it is not reachable, write these few functions fresh with `node:crypto` and say so in
`docs/DECISIONS.md`. No OAuth npm package (rule 14): they call `fetch`, which bypasses the gate
(`egress-only`). Never copy from the projects `CLAUDE.md` forbids.

Add at the end of `docs/DECISIONS.md` at least these lines:
`TOAUS02: reuse existing connector registry (packages/server/src/connectors/registry.ts defineConnector, ConnectorDef, policyFor) instead of port of the source's three OAuth provider modules (integrations, scheduling, email); OAuth is a member of ConnectorDef`,
`TOAUS02: reuse existing egress gate (egress() of packages/server/src/adapters/egress.ts) for token, refresh and revoke calls instead of port of the source's HTTP client`,
`TOAUS02: reuse existing @erp/egress/testing (createTestEgress, startTestServer) and packages/server/test/connectors/support.ts instead of port of the source's OAuth fakes`,
and one line saying what was ported or written fresh and why.

## Read

- `autobuild/SPEC.md` Q37.60; `docs/design/part-37.md` M2
- `packages/server/src/connectors/registry.ts`, `packages/server/src/connectors/store.ts` lines 170–260 (secret rules)
- `packages/egress/src/types.ts`; `packages/server/test/connectors/support.ts`, `packages/server/test/connectors/registry.test.ts`
- `docs/HOWTO.md` "Add a connector", "Call an outside system", "Add a feature key"

## Owns

- `packages/server/src/connectors/registry.ts` (the member and its checks), `packages/server/src/connectors/oauth/{pkce,state,flow}.ts` (new), `packages/server/src/connectors/index.ts` (exports)
- `packages/config/src/features.ts` (one key)
- `packages/server/test/connectors/oauth-fake.ts`, `packages/server/test/connectors/oauth-flow.test.ts` (new); cases added to `registry.test.ts`
- `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end)

## Do not change

- The paths under `protect` (among them `packages/server/src/connectors/call.ts`, TOAUS06's). The store (TOAUS03).

## Interfaces

- Provides `ConnectorOAuth`, `OAUTH_SECRET_NAMES`, `oauthUsable`, the functions of point 3, the
  fake vendor and `defineFakeOAuthConnector` to TOAUS03–TOAUS10.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/connectors/oauth-flow.test.ts packages/server/test/connectors/registry.test.ts packages/server/test/connectors/call.test.ts` passes, with every item of point 5
- `node tools/checks/egress-only.mjs`, `node tools/checks/feature-keys.mjs`, `node tools/checks/env-example.mjs` and `pnpm check:licences` exit 0
- `docs/DECISIONS.md` has at least three `TOAUS02: reuse existing …` lines, the port line and the default-lifetime line

## Out of scope

- Database writes, procedures, routes, jobs (TOAUS03 onwards); a real vendor connector (TSCH2, TINT2).

## For the reviewer (independent: you did not see the work)

The code handles client secrets and tokens. Check the PKCE and state code against RFC 7636 and RFC 6749 (S256 only, enough randomness, the
hash the table stores), that every host a token or secret can go to is a fixed host of the
connector, that no token, code, verifier, client secret or vendor text can reach a result, an
error or a log, and that the fake vendor really checks what it claims. Flag as MUST any duplicate
of code main already has (builder rule 15). Do not read `autobuild/reports/TOAUS02.md` before you
have formed your own findings. Then append one row to `autobuild/FABLE_OWED.md`: `| TOAU | TOAUS02 | independent review of ConnectorDef.oauth and the OAuth flow code (client secrets, tokens) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |`.
