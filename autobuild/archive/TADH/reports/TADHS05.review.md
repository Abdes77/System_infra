# Review of TADHS05, "Five connectors, seven keys, the variables"

No changes needed.

Verify: not run, nothing changed

The builder's `.tmp/verify-TADHS05.log` ends with `exit 0` and was started after the last source change. I ran two of
the "Done when" commands again: `pnpm test packages/server/test/connectors packages/server/test/advertising/transport
packages/server-admin/test/connector-types packages/config packages/api-contract` (71 files, 1,976 tests passed) and
`node tools/verify.mjs --only check` (exit 0). Typecheck and lint I did not repeat; they are in the log.

## The vendors' pages against `types/*-ads.ts` and `advertising-sign-in.md`, read on 22 December 2026

Pages from Google, Meta and TikTok came through a fetch tool that summarises, so their quotes are the tool's. No live
call was made. "Dated" is the page's own `updated_at`, `-` when none was shown.

| Platform | Page (dated) | Result |
| --- | --- | --- |
| Google | <https://accounts.google.com/.well-known/openid-configuration> (-) | Authorize, token and revoke address, secret in the body, S256: same |
| Google | <https://developers.google.com/identity/protocols/oauth2/web-server> (-) | The same three addresses; revoke is a form POST; `access_type=offline` and `prompt=consent`: same |
| Google | <https://developers.google.com/google-ads/api/rest/auth> (-) | Host `googleads.googleapis.com`, scope `.../auth/adwords`: same |
| Google | <https://developers.google.com/data-manager/api/devguides/quickstart/set-up-access> (-), <https://developers.google.com/data-manager/api/reference/rest> (-) | Scope `.../auth/datamanager`; host `datamanager.googleapis.com`: same |
| Meta | <https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow> (-) | Dialog and token address with `v27.0`: same. The page shows the exchange by GET only |
| Meta | <https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business> (-) | `config_id` replaces `scope`; `response_type=code`; `override_default_response_type` true; same token address |
| Microsoft | <https://login.microsoftonline.com/common/v2.0/.well-known/openid-configuration> (-) | Authorize and token address, secret in the body: same; no revocation endpoint |
| Microsoft | <https://learn.microsoft.com/en-us/advertising/guides/authentication-oauth-get-tokens?view=bingads-13> and <https://learn.microsoft.com/en-us/advertising/guides/authentication-oauth-consent?view=bingads-13> (both 2026-06-05) | Addresses, `common`, `https://ads.microsoft.com/msads.manage`, `offline_access`: same |
| Microsoft | <https://learn.microsoft.com/en-us/advertising/guides/web-service-addresses?view=bingads-13> (2026-06-05) | Hosts `campaign.`, `reporting.`, `clientcenter.api.bingads.microsoft.com`: same |
| Microsoft | <https://learn.microsoft.com/en-us/advertising/guides/authentication-oauth-mfa?view=bingads-13> (2026-06-05) | Second factor on consent with `msads.manage`: the text `secondFactor` is right |
| TikTok | doc_id 1739965703387137, "Obtain a long-term access token" (-) | Token address with the closing slash, JSON POST, `app_id`, `secret`, `auth_code`: same |
| TikTok | doc_id 1738373141733378, "Authorization" (-) | Prints no authorize address, only where "My Apps" shows it; `auth_code` in the callback: same |
| TikTok | doc_id 1739965949088770, "Revoke a long-term access token" (-) | JSON with `Access-Token`, not RFC 7009: no `revokeUrl` is right |
| LinkedIn | <https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow> (2026-05-15) | Authorize and token address, secret in the form, no `token_type`: same |
| LinkedIn | <https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access?view=li-lms-2026-11> (2026-10-19) | All seven scope names exist, all given by a member, with the products the research document names |
| LinkedIn | The pages on conversions (2026-11-16), lead sync (2026-11-04), organization access (2026-04-30), posts (2026-05-13) and images (2026-06-24) | Each scope's use is as documented; hosts `api.linkedin.com`, and `www.linkedin.com` for uploads |

TikTok pages were read as `https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=<id>`.

**Every token address, where an app secret goes, stands on the vendor's own page.** Not confirmed by any vendor page:

- TikTok's authorize address `https://business-api.tiktok.com/portal/auth`. A search found it only at a third party
  (unified.to). No secret goes there. `docs/HUMAN_TODO.md` 41-TADH-1.
- Meta's exchange by POST, and `override_default_response_type` as a query member. 41-TADH-2.

The page dates in the research document differ for two pages (Microsoft "get tokens": 2026-03-18 there, 2026-06-05 here;
LinkedIn's flow: 2025-11-17 there, 2026-05-15 here). The facts taken from them are the same.

## Checked in the code, nothing to change

- Connectors: every value of the spec's table, LinkedIn's scopes from "Differs from the spec", the API host first,
  no operation, no secret. The dialects of TADHS03 match them.
- Keys: seven, in no plan, named as needing their parents; the sign-in rule (`oauthFlowUsable`) asks for
  `connectors.core`, `connectors.oauth` and the platform's own key.
- `platforms.ts`: frozen, names only, variables read at each call, `amazon` and names such as `constructor` are
  `not_built`; it imports types only. Its note on `*.` agrees with the gate (`packages/egress/src/hosts.ts`).
- `wire-types.ts` equals lines 1 to 86 of the contract file (compared by hand too).
- `.env.example`: fourteen variables, empty, one sentence each. No secret in code, tests or logs.
- Tests: the expected table is written apart from the code, and both hops run against the fake vendor. The changes in
  `registry.test.ts` are those the brief asks for; no assertion for the three old connectors was lost. The stand-in
  table removed from `ads-fake.ts` lives on in `ads-connectors.test.ts`.
- Deviations: both are sound. The developer token has no place in a sign-in, so it stops only `platformAvailable`. The
  wrapping cells in `apps/admin/src/routes/connectors.tsx` repair an existing screen that this step would have broken. I
  did not run the browser suites.
- `oauth-golden.json` is unchanged (sha256 `11e1178d...7c1600`). No file under "Do not change" is in the diff.
- `THIRD_PARTY.md`: nothing copied, no row needed. Frozen contract files changed: none.

## For later steps (not changed here)

- **Microsoft's download host (TADHS12, TADHS14).** The table holds `*.blob.core.windows.net`, as the spec says. Microsoft
  writes of `ReportDownloadUrl`: "You should not take a dependency on the domain of the download URL as it is subject to
  change" (<https://learn.microsoft.com/en-us/advertising/reporting-service/reportrequeststatus?view=bingads-13>,
  2024-12-03). The fixed list is the safe choice, but a changed domain will stop Microsoft's reports: the refusal should
  be easy to recognise.
- LinkedIn refuses the whole sign-in until Advertising, Conversions and Lead Sync are all granted to our app.
