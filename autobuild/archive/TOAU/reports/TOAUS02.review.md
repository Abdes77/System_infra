# TOAUS02 review

Independent review of `ConnectorDef.oauth`, the feature key `connectors.oauth`, `oauth/{pkce,state,flow}.ts`, the fake vendor and the tests (diff cd9c8e24..4ef8d810). I formed these findings before I read the builder's report.

## Problems found

1. **Minor (documentation, now corrected).** The builder's `docs/DECISIONS.md` line says that form-encoding the Basic proof (RFC 6749 2.3.1) makes "no difference for ids and secrets of letters, digits and `-._~`". That is wrong for `~`. `URLSearchParams` encodes it as `%7E` (I checked with node). A vendor that does not form-decode its Basic credentials would refuse such a secret. The code follows the RFC, so I left it as it is. I added a correction line at the end of `docs/DECISIONS.md`, which also points such vendors to `clientAuth: 'body'`. No code change, so no test.
2. **Observation, outside this step's Owns, not changed.** The dev file fake of the gate (`packages/server/src/adapters/egress.ts`, used only with `FAKE_EGRESS_DIR`) writes the request body to disk. Only injected secrets are redacted from it. For a token request this means the code, the verifier, the refresh token and a `body` client secret land in a local dev file. The production gate keeps only method, host and path, so this matches the brief ("the gate never records a body"). TOAUS04 and later steps should know about it if dev-stack runs exercise OAuth.

## What I checked (no other changes needed)

- **PKCE (RFC 7636)**
  - S256 only.
  - The verifier is 32 bytes from `randomBytes`, base64url, 43 characters.
  - The challenge is base64url of SHA-256 over the ASCII verifier.
  - `challengeOf` refuses anything that is not a verifier.
  - The appendix B vector is correct.
  - `authorizeUrl` refuses a challenge that is not 43 base64url characters, so `plain` cannot be used.
- **State**
  - 32 random bytes, base64url, 43 characters.
  - `stateHash` is the SHA-256 as 64 lower-case hex digits, which is what `platform.oauth_states` stores (TOAUS01).
  - `isStateShape` is strict.
- **Hosts**
  - Token, authorize and revoke URLs must be `https`. User info, ports (443 included), fragments and hosts outside `hosts.fixed` are refused.
  - The written authority is checked as well as the parsed URL. I traced backslash, tab, `https:///` and IPv6 tricks: each one is either refused or ends on the same host that both the parser and the gate see.
  - The policy is only the URL's own host, port 443, 0 redirects, 10 s and 64 KiB. The gate strips a trailing dot the same way.
  - `fromSetting` hosts are refused for OAuth connectors.
- **Secrets**
  - Only `oauthClientBasic` goes to the gate as a secret. The header holds only the placeholder.
  - Code, verifier, refresh token and a `body` client secret travel only in the form body. They are form-encoded, so no `{{secret:…}}` can be smuggled in.
  - A refresh token that comes back unchanged keeps its real value (tested).
  - Thrown messages name only connector keys and rule names. `readTokenAnswer` returns no vendor text. A vendor `error` becomes a code only when it matches `^[a-z_]{1,40}$`.
- **`readTokenAnswer`**
  - Malformed UTF-8 and non-JSON answers are refused.
  - An `error` member wins over everything else.
  - A non-2xx answer without `error` gives `oauth_bad_answer`.
  - `token_type` is optional and must be bearer (any case) when present.
  - Tokens must be non-empty, at most 16 KiB in UTF-8 bytes, and free of `\p{Cc}` (so no CR or LF).
  - `expires_in` must be a positive integer up to 2^31-1.
  - With a refresh token and no lifetime the default is 3600 s; with neither, `expiresAt` is null. Both are recorded in DECISIONS.
- **`defineConnector`**
  - Every refusal in the brief is there and tested.
  - The `OAUTH_SECRET_NAMES` check applies to every connector.
  - A refused definition is not registered.
- **`oauthUsable`**: all four feature combinations are tested, plus connectors without `oauth`.
- **Fake vendor** (checked independently of the flow code)
  - It decodes and checks the Basic proof with its own code, or the form pair, and only in the configured form.
  - A code works once and is deleted even when the call fails.
  - It recomputes S256 itself and checks the redirect URI.
  - Refresh tokens rotate, and the old one dies. A switch turns rotation off.
  - Revoke works. `/api/me` needs a live bearer token.
  - The tests use a client id and secret with `:`, `+`, `/`, `=` and `%`.
- **Duplicates (rule 15)**: main had no PKCE, state or token-request code. TOAUS01 already reused the state table, and this step reuses the registry, the gate and `@erp/egress/testing`. No duplicate implementation found.
- **Licences**
  - The two `THIRD_PARTY.md` rows (owner's own code) are present.
  - No OAuth npm package was added.
  - Nothing comes from n8n or from the projects of SPEC section 4.
  - I could not fetch the source file to confirm it has no copyright notice: GitHub access to that repository is not enabled for this session.
- **Other**
  - `packages/api-contract/test/contract.test.ts` gained `connectors.oauth` as its last key. It is not under `test/contract/**`. **No frozen contract file changed.**
  - No UI was built.

## Commands run

- `pnpm test packages/server/test/connectors/oauth-flow.test.ts packages/server/test/connectors/registry.test.ts packages/server/test/connectors/call.test.ts`: 3 files, 64 tests passed.
- `node tools/checks/egress-only.mjs`, `node tools/checks/feature-keys.mjs`, `node tools/checks/env-example.mjs`: all ok.
- `pnpm verify`: exit 0 (890 test files passed, 17 skipped; `verify: ok in 890.0 s`).

## Changed by this review

- `docs/DECISIONS.md`: one correction line added at the end.
- `autobuild/FABLE_OWED.md`: the row the brief asks for, appended.
