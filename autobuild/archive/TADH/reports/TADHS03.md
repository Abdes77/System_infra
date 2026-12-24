STATUS: DONE

Step TADHS03, "Sign-in dialects".

Verify: exit 0

(`pnpm verify > .tmp/verify-TADHS03.log`, once, in full, after the last change to any file but this report:
`Test Files 1386 passed | 26 skipped`, `Tests 50685 passed | 46 skipped`, `verify: ok in 1210.0 s`, last line
`exit 0`.)

## Files

- `packages/server/src/connectors/oauth/dialects.ts` (new): `OAuthDialect` and the frozen `OAUTH_DIALECTS` of
  Q41.402, and `oauthDialect(connector)`, the one reader (`Object.hasOwn`).
- `packages/server/src/connectors/oauth/flow.ts`: `oauthClient` is null when a `paramsFromEnv` variable is missing
  or blank; `authorizeUrl` uses the client id's name, leaves PKCE out and adds the environment's members last;
  `tokenRequest` leaves the verifier out, and throws for `token: 'tiktok'` until TADHS04.
- `packages/server/src/connectors/oauth/callback.ts`: `OAuthQuery.authCodes` (optional, every `auth_code`), the
  choice of the code in both hops.
- `packages/server/test/connectors/ads-fake.ts` (new), `oauth-fake.ts` (options `hosts`, `tokenUrl`, `revokeUrl`,
  `pkce`, `refreshTokens`; defaults unchanged), `oauth-dialects.test.ts` (new, 69 tests).
- `docs/DECISIONS.md`: seven lines at the end, under `## Final build, track TADH`.

## Done when

1. **`oauth-dialects.test.ts` holds the cases above.** `pnpm test packages/server/test/connectors/oauth-dialects.test.ts`:
   69 passed; three runs in a row. By attack case:
   - `auth_code` beside, before, instead of and twice beside `code`, both hops, for a connector whose code is `code`:
     `google_ads`, `meta_ads` and a plain fake. Only `code` is exchanged; `auth_code` alone is `oauth_bad_code`.
   - Hop one for TikTok with each of these, and with an empty, too long or control-character `auth_code`: never `code`.
   - TikTok finish with no `auth_code`, `code` only, and two: `oauth_bad_code`, state spent, no connection to the vendor.
   - State of tenant A with `auth_code` on tenant B's host; another member; another tenant's session: refused, state left.
   - Meta and LinkedIn: finish repeated (400) and twice at once (one sign-in, one token request).
   - Meta's variable missing, empty or blank: `oauth_not_configured`, no address, value or variable name in the answer,
     no state stored; also when it disappears between start and finish.
   - A value with `&`, `#`, `=` and a space: one encoded member. The constant frozen, with the spec's entries only and
     no reserved name; `__proto__`, `constructor` and others have no dialect.
   - The exact authorize URL of all five connectors; Google and Microsoft sign in with PKCE. No state or code in a
     finish answer or a console line.
   - Tried and undone: four deliberate breaks of the code (no `Object.hasOwn`; first of several `auth_code`, or `code`,
     taken for TikTok; `auth_code` accepted for any connector; verifier always sent). Each made tests fail.
2. **`pnpm test packages/server/test/connectors packages/server/test/procedures/connections-oauth.test.ts packages/server/test/isolation/oauth.test.ts` passes.**
   `Test Files 16 passed (16)`, `Tests 498 passed (498)`, the golden test in it. No protected file changed
   (`git diff --name-only` over them prints nothing); `oauth-golden.json` still has sha256
   `11e1178da9895c90f1cc625fd56c137e391a3dd40d39903da5698f0fba7c1600`.
3. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0.** All three exit 0 on their own and
   again inside the full run. `Verify: exit 0` stands above.

## For the reviewer and later steps

- A TikTok callback **without** `auth_code` still has its `code` forwarded by hop one: the brief lets hop one read the
  connection only when there is an `auth_code`. The finish then answers `oauth_bad_code`. A test holds this.
- `finishOAuthFlow` reads the connection just before the check of the code, not just after. Still one read; the order
  of the refusals is the same.
- TADHS04: `tokenRequest` throws a `TypeError` for TikTok, before any request. No test reaches it.
- TADHS05: `ADS_META_CONFIG_ID` and the `OAUTH_*_ADS_*` variables are not in `.env.example` yet, as the brief says.
  `ads-fake.ts` returns the registered connector as soon as there is one.
- This changes the sign-in code of connections, so the independent review of `CLAUDE.md` applies.

Deviations: none.

Reuse (rule 14): no search; the dialect is specific to this product and TADHS01 already looked. The existing flow code,
`oauth-fake.ts`, `needles.ts`, `crmWorkspace` and `overrideFeatures` are reused. No screen was built or left out.

Skipped: none in this step. The vendor facts that wait for a live check are already `41-TADH-` lines of
`docs/HUMAN_TODO.md` (TADHS01).

`autobuild/state.json` differs from the last commit; this step did not touch it.
