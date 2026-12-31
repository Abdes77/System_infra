No changes needed.

Verify: not run, nothing changed

Review of step TADHS03, "Sign-in dialects" (`f6b44f3cc..9fbb2ea92`). No problem found, no file changed but this one.

## What was read and checked

- **The table** (`dialects.ts`): the interface and the entries equal Q41.402 word for word; frozen at every level; read only
  through `oauthDialect` (`Object.hasOwn`), so `__proto__` and `constructor` name nothing.
- **The requests** (`flow.ts`): the client id's name stands in the place of `client_id`; `paramsFromEnv` comes after
  `extraParams` and is set through `URLSearchParams`, so it is encoded; without PKCE neither the challenge nor the verifier is
  sent. Without a dialect no path differs. A missing or blank variable makes `oauthClient` null for all its callers (start,
  finish, refresh, its schedule, revoke). In the start that is before a state is stored, so the `TypeError` of `authorizeUrl`
  is not reached there.
- **Hop one** (`oauthForward`): the connection is read only with an `auth_code`, through `getTenantDb` of the state row's own
  tenant. For TikTok with an `auth_code`, `code` is never forwarded; two `auth_code` forward neither.
- **Hop two** (`finishOAuthFlow`): the code is judged after the take, as before, so one-time use holds. The connection is now
  read before the code is judged; the order of the refusals is unchanged. Session, tenant and state checks are untouched.
- **TikTok's token request** throws before any request until TADHS04; in the finish the route turns that into `oauth_error`.
  No test reaches the throw, and no TikTok connector is registered yet.
- **Tests**: each attack case of the brief has a test that asserts the outcome, the state left or spent, and what reached the
  fake vendor. The options added to `oauth-fake.ts` leave its defaults as they were. The connectors of `ads-fake.ts` match
  Q41.405, with LinkedIn's scopes from "Differs from the spec".
- **Secrets**: no code, state or variable value in a new error text; the errors name the connector only.
- **Scope**: only owned files changed. `docs/DECISIONS.md` has added lines only. Nothing was copied, so no `THIRD_PARTY.md` row
  is needed.

## Commands run

- `pnpm test packages/server/test/connectors packages/server/test/procedures/connections-oauth.test.ts packages/server/test/isolation/oauth.test.ts`:
  16 files, 498 tests passed, the golden test in it.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `oauth-golden.json` has the sha256 `11e1178da9895c90f1cc625fd56c137e391a3dd40d39903da5698f0fba7c1600` the builder's report names.
- The builder's `.tmp/verify-TADHS03.log` ends with `exit 0`; by its duration that run began after the last edit of the code
  and the tests. The full `pnpm verify` was not repeated.

Frozen contract files changed by the step (`packages/*/test/contract/**`, `docs/contracts/**`): none.
