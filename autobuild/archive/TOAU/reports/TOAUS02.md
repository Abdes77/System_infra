STATUS: DONE

# TOAUS02 · `ConnectorDef.oauth`, feature key `connectors.oauth`, the pure flow code, a fake vendor

## Done when

- `pnpm verify` exits 0. Ran it once, in full, in the background:
  `verify: pnpm typecheck ok in 68.8 s`, `pnpm lint ok in 4.5 s`, `pnpm check ok in 57.9 s`,
  `pnpm test ok in 882.8 s`, `verify: ok in 882.9 s`, `exit=0`. In that run
  `packages/server/test/connectors/oauth-flow.test.ts (34 tests)` and
  `packages/server/test/connectors/registry.test.ts (8 tests)` passed.
- `pnpm test packages/server/test/connectors/oauth-flow.test.ts packages/server/test/connectors/registry.test.ts packages/server/test/connectors/call.test.ts`:
  `Test Files 3 passed (3)`, `Tests 64 passed (64)`. Each item of point 5:
  - the PKCE example of RFC 7636 appendix B (`dBjftJeZ…` gives `E9Melhoa…-cM`), verifier shape and
    length, and refusal of a bad verifier;
  - the shape of a state (43 base64url characters from 32 bytes), `stateHash` (64 lower-case hex
    digits, equal to SHA-256), and the shapes `isStateShape` refuses;
  - every refusal of `defineConnector`: hosts that are not fixed; a token, authorize or revoke URL
    with http/ftp/no scheme, user info, a fragment, a port (8443 and 443), or a host outside
    `hosts.fixed` (another domain, a subdomain, an IP); `code` without `authorizeUrl`;
    `client_credentials` with one; an unknown flow or clientAuth; env names outside
    `^OAUTH_[A-Z0-9_]{1,60}$`; an empty scope, or one with a space or another character outside
    the token rule; each reserved `extraParams` name; each name of `OAUTH_SECRET_NAMES` on an
    OAuth connector and on one without OAuth. After each refusal nothing is registered;
  - the authorize URL's parameters in order, with scopes joined by one space, S256, and then
    extraParams;
  - each grant through the real gate (`createTestEgress` and `startTestServer`) against the fake
    vendor: the authorization code with PKCE (Basic proof), refresh with rotation (the old token
    is dead afterwards), client credentials (proof in the body), revoke, and `/api/me` through the
    connector's operation. The vendor receives the real Basic value; the request handed to the
    gate, the gate's `call` record and the file fake's recorded URL and headers hold only
    `Basic {{secret:oauthClientBasic}}` and the secret's name;
  - a refresh answered with the same refresh token returns the real value, not `[secret]`;
  - no result of any function echoes the client secret (with `body` auth the secret appears in
    the form body only), and refusals name no code, verifier, token or secret;
  - every refusal of `readTokenAnswer`: a `token_type` that is not bearer, a token over 16 KiB
    (ASCII and multi-byte), control characters, empty tokens, a bad `expires_in`, a missing
    `expires_in` with a refresh token (3600 s) and without one (null), non-JSON or non-object
    answers, a non-2xx answer with no error. Vendor errors map to `oauth_<error>` or
    `oauth_vendor_error`, and no `error_description` or `error_uri` text reaches the result;
  - `oauthUsable` for the four combinations of the connector's own feature and
    `connectors.oauth`, and for connectors without OAuth;
  - a silent vendor is a gate set with `setEgressForTests` that throws `EgressError('timeout')`,
    so no test waits for a real timeout.
- `node tools/checks/egress-only.mjs` → `egress-only ok: 1928 files read, 628 server files checked …`;
  `node tools/checks/feature-keys.mjs` → `feature-keys ok: 39 feature keys, 195 procedures, 26 blocks`;
  `node tools/checks/env-example.mjs` → `env-example ok: 118 variables declared …`;
  `pnpm check:licences` → `licences ok: 770 packages`.
- `docs/DECISIONS.md`: `test $(grep -c 'TOAUS02.*reuse existing' docs/DECISIONS.md) -ge 3` gives
  `reuse-ok`. That file has the three "reuse existing" lines, the port line, the default-lifetime
  line, and one line on the RFC choices.

## What was built

- `packages/server/src/connectors/registry.ts`: `ConnectorOAuth`, `ConnectorDef.oauth?`,
  `OAUTH_SECRET_NAMES`, `OAUTH_FEATURE`, `oauthUsable(def, features)`, and the checks
  `defineConnector` makes, which throw TypeError.
- `packages/server/src/connectors/oauth/pkce.ts`: `newVerifier`, `challengeOf`, `isVerifierShape`.
- `packages/server/src/connectors/oauth/state.ts`: `newState`, `stateHash`, `isStateShape`.
- `packages/server/src/connectors/oauth/flow.ts`: `oauthClient`, `authorizeUrl`, `tokenRequest`,
  `revokeRequest`, `readTokenAnswer`, `vendorErrorCode`, and the constants. All of it is exported
  from `connectors/index.ts`.
- `packages/config/src/features.ts`: `connectors.oauth`, which starts off.
- `packages/server/test/connectors/oauth-fake.ts`: `startFakeVendor` and `defineFakeOAuthConnector`.
  - `startFakeVendor({ host, clientAuth?, clientId?, clientSecret?, redirectUri? })` provides
    `issueCode`, the `mode` switches (`error`, `expiresIn`, `rotate`, `tokenType`, `scope`),
    `requests`, `live`, `stubClientEnv(def)` (`vi.stubEnv`), `reset` and `close`.
  - The fake does its own SHA-256 and Basic decoding, independently of the flow code.

## Deviations

- `packages/api-contract/test/contract.test.ts` is outside Owns. It asserts the exact ordered list
  of feature keys, so I added `connectors.oauth` as its last key and updated the test title. The
  new key sits at the end of `FEATURES`. I loosened nothing.
- `readTokenAnswer(res, now, requested = [])` takes an optional third argument. It supplies the
  scopes when the answer has no `scope` (RFC 6749 5.1). The two-argument call in the brief still
  works.
- Checks a little stricter than the brief:
  - A scope must be an RFC 6749 3.3 scope-token: no space, not empty, and no `"`, `\` or
    non-ASCII.
  - `expires_in` may also be given as decimal digits in text, capped at 2^31-1.
  - A `null` optional member counts as missing.
  - A JSON `error` member wins even when the status is 200.
- These are recorded in `docs/DECISIONS.md`.
- `docs/HOWTO.md` "Add a connector" still says "OAuth is not supported". The file is not in this
  step's Owns, and TOAUS12 owns that documentation.

## Skipped

- None. There is no live check: the step needs no account. The real client ids and secrets
  arrive with the vendor connectors (TSCH2, TINT2).

## Rule 14/15 (search and port)

- No OAuth npm package was used. Those packages call `fetch`, which bypasses the gate
  (`egress-only`). `node:crypto` covers PKCE and state.
- The source cloned at 5e75fe36. I read `packages/integrations/src/oauth.ts`,
  `packages/scheduling/src/oauth.ts` and `packages/channels/email/src/providers/oauth.ts`.
- Ported:
  - `pkcePair` became `oauth/pkce.ts`, with 32 bytes instead of 48.
  - `authorizationUrl` became `authorizeUrl` in `oauth/flow.ts`, keeping its parameter order.
  - Both have `THIRD_PARTY.md` rows.
- Not ported, because it does not fit main's design:
  - the HMAC-signed cookie state (main stores only a state hash, per TOAUS01);
  - the fetch- and zod-based token code with vendor-fixed endpoints;
  - the per-vendor copies in scheduling and email.
- Recorded in `docs/DECISIONS.md`.

## UI deferred

- None. This step has no screen.
