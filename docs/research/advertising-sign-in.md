# Sign-in at the advertising platforms

Step TADHS01 of track TADH (part 41). What the sign-in of each platform really looks like, for the
steps that build it. It replaces what `advertising-apis-search.md` and `advertising-apis-social.md`
say about sign-in.

**How to read the sources.** Every fact ends with a key such as [G1]. The table "Pages" of the same
section gives the key's page. **All pages were read on 22 December 2026**; "Page dated" is the date
the page gives itself (`-` when it gives none). Only documentation was read: no platform was called
and nobody signed in. A fact without a page is marked **not confirmed**, with the `41-TADH-` line of
`docs/HUMAN_TODO.md` that settles it. Lines that start with "For us" are conclusions, not vendor
facts. Examples are copied from the page; long tokens are cut with `...`.

A later step takes addresses, scopes and answer members from the spec (Q41.402 to Q41.405) unless
"Differs from the spec" says otherwise. The spec's security rules always stand.

## Google

| Topic | Fact |
| --- | --- |
| Authorize address | `https://accounts.google.com/o/oauth2/v2/auth` [G1] [G2] |
| Its query members | `client_id`, `redirect_uri`, `response_type=code`, `scope` (space-delimited) required; `access_type=offline`, `state`, `prompt=consent`, `include_granted_scopes`, `login_hint` optional [G1] |
| Callback | `?code=...&state=...`, or `?error=access_denied` [G1]. The metadata also announces an `iss` member in the answer (`authorization_response_iss_parameter_supported: true`) [G2]. For us: `readOAuthQuery` ignores it |
| Token address | POST `https://oauth2.googleapis.com/token`, `application/x-www-form-urlencoded` [G1] |
| Body, code | `client_id`, `client_secret`, `code`, `grant_type=authorization_code`, `redirect_uri` [G1]; `code_verifier` with PKCE [G3] |
| Body, refresh | `client_id`, `client_secret`, `refresh_token`, `grant_type=refresh_token` [M1] (Microsoft's page, which repeats Google's flow) |
| Client's proof | `client_secret_post` or `client_secret_basic` [G2]. For us: in the body |
| Answer | `access_token` string, `expires_in` number of seconds, `token_type` always `Bearer`, `scope` space-delimited string, `refresh_token` string only with `access_type=offline`; `refresh_token_expires_in` number only when the person granted access for a limited time [G1] |
| Errors | `error` names a code: `invalid_grant` for a dead or wrong code or refresh token, `invalid_client`, `redirect_uri_mismatch`, `invalid_request`, `admin_policy_enforced`, `org_internal`, `deleted_client` [G1]. The HTTP status of `invalid_grant`: **not confirmed** (41-TADH-9) |
| Access token's life | `expires_in`; the examples show 3920 [G1] and 3599 [M1] |
| Refresh token's life | No fixed end. It dies when the person revokes it, after six months without use, when the time the person granted is over, when an administrator restricts the service, and after 7 days while the consent screen is in "Testing". At most 100 per Google account and client id: a new one silently ends the oldest [G4] |
| Rotation | A refresh does not always return a new refresh token; the old one stays valid [M1] |
| Revoking | POST `https://oauth2.googleapis.com/revoke`, form, `token` (access or refresh token); 200, or 400 with an error code. It ends **all scopes of the project for that person, for all clients of the project** [G1] |
| Scopes | `https://www.googleapis.com/auth/adwords` and `https://www.googleapis.com/auth/datamanager` [G5]. The person may grant only one of two; the app must read `scope` in the answer [G1] |
| PKCE | `S256` and `plain` [G2]; documented for installed apps [G3] |
| Loopback | A "Web application" client may register plain `http` for localhost and localhost IP addresses; the address must match exactly, port included [G1]. A "Desktop app" client uses `http://127.0.0.1:<any free port>` [G3] |
| On API calls | `Authorization: Bearer`; `login-customer-id` (digits, no hyphens) when a manager acts on a client account [G6]. Developer tokens ended on 9 September 2026: the header is optional and ignored [G7] (page G6 still calls it required; G7 is newer) |
| Dead access token | Google Ads names it `OAUTH_TOKEN_INVALID` [G8]. The HTTP status 401 is **not confirmed** (41-TADH-9) |

```json
{
  "access_token": "1/fFAGRNJru1FTz70BzhT3Zg",
  "expires_in": 3920,
  "token_type": "Bearer",
  "scope": "https://www.googleapis.com/auth/drive.metadata.readonly https://www.googleapis.com/auth/calendar.readonly",
  "refresh_token": "1//xEoDL4iW3cxlI7yDbSRFYNG01kVKM2C-259HOF2aQbI"
}
```

Copied from [G1]. Signed requests (DPoP) are optional there and are not used by us.

| Key | Pages | Page dated |
| --- | --- | --- |
| G1 | <https://developers.google.com/identity/protocols/oauth2/web-server> | 2026-12-10 |
| G2 | <https://accounts.google.com/.well-known/openid-configuration> (public metadata) | - |
| G3 | <https://developers.google.com/identity/protocols/oauth2/native-app> | 2026-12-10 |
| G4 | <https://developers.google.com/identity/protocols/oauth2> | 2026-11-19 |
| G5 | <https://developers.google.com/data-manager/api/devguides/quickstart/set-up-access> | 2026-12-16 |
| G6 | <https://developers.google.com/google-ads/api/rest/auth> | 2026-12-02 |
| G7 | <https://developers.google.com/google-ads/api/docs/api-policy/developer-token> | 2026-12-11 |
| G8 | <https://developers.google.com/google-ads/api/docs/common-errors> | 2026-12-02 |
| G9 | <https://docs.cloud.google.com/apis/docs/system-parameters> | 2026-12-10 |

## Meta

| Topic | Fact |
| --- | --- |
| Authorize address | `https://www.facebook.com/v27.0/dialog/oauth` [F1]; v27.0 is the version the pages use [F1] [F2] [F3] |
| Its query members | `client_id`, `redirect_uri`, `state` required; `response_type`, `scope` optional [F1]. For Login for Business: `config_id` in place of `scope`; for a system user token also `response_type=code` and `override_default_response_type=true` [F2]. That last member is shown for the JavaScript SDK only; as a query member of the plain address it is **not confirmed** (41-TADH-2) |
| Callback | `?code=...&state=...`; when refused `?error_reason=user_denied&error=access_denied&error_description=Permissions+error.` [F1] |
| Token address | `https://graph.facebook.com/v27.0/oauth/access_token`. **Every page shows GET** with the members in the query [F1] [F2] [F3]. POST with the same members as a form: **not confirmed** (41-TADH-2). For us: POST stays, because a secret does not belong in an address |
| Members, code | `client_id`, `client_secret`, `code`, and `redirect_uri` ("required and must be the same") [F1]. The example of [F2] leaves `redirect_uri` out. For us: send it |
| Client's proof | `client_secret` as a member [F1] |
| Answer | `access_token` string, `token_type` (`"bearer"` in the samples of [F3] and [F4]), `expires_in` number of seconds [F1]. No page shows the answer for a business integration system user's token; that `expires_in` is absent when the token never expires is **not confirmed** (41-TADH-3). No `scope`, no `refresh_token` [F1] |
| Errors | JSON `{ "error": { message, type, code, error_subcode, error_user_title, error_user_msg, fbtrace_id } }`: `error` is an **object** [F5] |
| Token life | A business integration system user's token never expires by default [F2]; the configuration can choose an expiry [F2]; a 60-day system user token exists [F4]. A person's long-lived token lasts about 60 days [F3] |
| Refresh | No refresh token. A 60-day system user token is exchanged with GET `/oauth/access_token`, `grant_type=fb_exchange_token`, `client_id`, `client_secret`, `set_token_expires_in_60_days=true`, `fb_exchange_token`; the old token works to its own end [F4]. For us: the configuration must say "never expires" |
| Revoking | The customer removes the app in Business settings, Integrations, Connected apps [F2]. By API, for system user tokens: GET `/oauth/revoke` with `client_id`, `client_secret`, `revoke_token`, `access_token`, answer `{"success":"true"}` [F4]; for a person: `DELETE /{user-id}/permissions` [F6]. Whether either ends a business integration token is **not confirmed** (41-TADH-3). For us: no `revokeUrl` (neither has the form of RFC 7009) |
| Scopes | None are sent; the configuration names them. All of these can be in a business integration token: `ads_management`, `ads_read`, `business_management`, `leads_retrieval`, `pages_show_list`, `pages_manage_ads`, `pages_manage_metadata`, `pages_read_engagement` [F2]. `ads_management` and `business_management` both depend on `pages_read_engagement` and `pages_show_list` [F7] |
| PKCE | Only on a page for sign-in with OpenID Connect, marked "still in testing", which needs `scope=openid` and `nonce` [F8]. The pages for Login for Business do not name it [F2]. For us: off |
| Loopback | The pages ask for HTTPS on by default and an exact match with "Valid OAuth redirect URIs" [F9]. Loopback addresses are not mentioned: **not confirmed** (41-TADH-4). For us: `--paste` |
| A Page's token | The Page has a field `access_token`, "only returned if the User making the request has a role (other than Live Contributor) on the Page" [F10], so `GET /v27.0/<page>?fields=access_token`. It is unique per Page, admin and app [F11]. From a long-lived user token it has no end date [F3]. That a business integration token may read it is **not confirmed** (41-TADH-3) |
| `appsecret_proof` | HMAC-SHA256 of the access token with the app secret as the key, in hexadecimal, as the member `appsecret_proof` of each call [F12]. A second form hashes `<token>\|<unix seconds>` and adds `appsecret_time`; it ends after 5 minutes [F9]. For a Page's token the hash is made from the Page's token |
| Usage header | `X-Business-Use-Case-Usage`: JSON, at most 32 objects; key: id of the business object; value: a list of `{ type, call_count, total_cputime, total_time, estimated_time_to_regain_access, ads_api_access_tier }`. The three counts are percentages, the time to regain access is in **minutes**; `type` is one of `ads_insights`, `ads_management`, `custom_audience`, `instagram`, `leadgen`, `messenger`, `pages`; the tier is `development_access` or `standard_access` [F13] |
| Rate errors | Codes 4, 17, 341, 613 [F5] [F13]; `80004` Ads Management, `80000` Ads Insights, `80003` Custom Audience, each with subcode `2446079` [F13] |

```json
{ "access_token": "{expiring-system-user-access-token}", "token_type": "bearer", "expires_in": 5183944 }
```

Copied from [F4] (a system user's exchange; the page adds a comment after the number).

| Key | Pages | Page dated |
| --- | --- | --- |
| F1 | <https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow> | - |
| F2 | <https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business> | - |
| F3 | <https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived> | - |
| F4 | <https://developers.facebook.com/docs/business-management-apis/system-users/install-apps-and-generate-tokens> | - |
| F5 | <https://developers.facebook.com/docs/graph-api/guides/error-handling> | - |
| F6 | <https://developers.facebook.com/documentation/facebook-login/guides/permissions/request-revoke> | - |
| F7 | <https://developers.facebook.com/documentation/development/permissions> | - |
| F8 | <https://developers.facebook.com/documentation/facebook-login/guides/advanced/oidc-token> | - |
| F9 | <https://developers.facebook.com/documentation/facebook-login/security> | - |
| F10 | <https://developers.facebook.com/docs/graph-api/reference/page> | - |
| F11 | <https://developers.facebook.com/documentation/facebook-login/guides/access-tokens> | - |
| F12 | <https://developers.facebook.com/docs/graph-api/guides/secure-requests> | - |
| F13 | <https://developers.facebook.com/docs/graph-api/overview/rate-limiting> | - |
| F14 | <https://developers.facebook.com/docs/graph-api/batch-requests> | - |
| F15 | <https://developers.facebook.com/docs/facebook-login/access-tokens/debugging-and-error-handling> | - |

## Microsoft

| Topic | Fact |
| --- | --- |
| Authorize address | `https://login.microsoftonline.com/common/oauth2/v2.0/authorize` [M1] [M2] [M3]; Microsoft suggests `common`, so that personal and work accounts both work [M1] |
| Its query members | `client_id`, `response_type=code`, `redirect_uri`, `scope` (space-separated) required; `state`, `response_mode=query`, `code_challenge`, `code_challenge_method`, `prompt` optional [M2] |
| Callback | `?code=...&state=...`, or `?error=access_denied&error_description=...&state=...` [M2]. The code lives about 5 minutes [M2]; another page says about 1 minute [M4] |
| Token address | POST `https://login.microsoftonline.com/common/oauth2/v2.0/token`, `application/x-www-form-urlencoded` [M1] |
| Body, code | `client_id`, `client_secret` (web apps), `code`, `redirect_uri`, `grant_type=authorization_code`, `code_verifier` with PKCE, `scope` [M1] |
| Body, refresh | `client_id`, `client_secret`, `refresh_token`, `grant_type=refresh_token`, `scope` [M1] |
| `scope` in both bodies | "Required" on the Advertising page [M1], "optional" on the identity platform's page, which owns the address [M4]. That it works without: **not confirmed** (41-TADH-5) |
| Client's proof | `client_secret_post`, `client_secret_basic` and others [M3]; the pages show the body [M1] |
| Answer | `access_token` string, `token_type` `"Bearer"`, `expires_in` number, `scope` string (optional), `refresh_token` string with `offline_access`, `id_token` with `openid` [M4] |
| Errors | `error` string, `error_description`, `error_codes` list of numbers, `timestamp`, `trace_id`, `correlation_id`. Codes: `invalid_grant` (dead code or refresh token), `invalid_client`, `unauthorized_client`, `interaction_required`, `consent_required`, `invalid_scope`, `invalid_request`, `temporarily_unavailable` [M4] |
| Access token's life | `expires_in`; the example shows 3599 [M4] |
| Refresh token's life | None is promised; "e.g., 90 days"; it can end at any moment (password change, consent removed, Microsoft's decision) [M1] |
| Rotation | Each refresh returns a new refresh token: store it and drop the old one. The old one is not revoked by its use [M4] |
| Secret and token belong together | A refresh token made without a client secret cannot be refreshed with one [M1]. A client secret has an expiry, chosen when it is made [M5] |
| Revoking | The metadata has no `revocation_endpoint` [M3]; no page read names one. For us: no `revokeUrl`; the person removes the app in the Microsoft account |
| Scopes | `https://ads.microsoft.com/msads.manage` and `offline_access` [M1] [M2]. A token of the older scopes `ads.manage` or `bingads.manage` is not accepted [M6] |
| Second factor | Consent under `msads.manage` asks for one on Microsoft's page [M6] |
| PKCE | `S256` and `plain`, recommended for all app types [M2] [M4] |
| Loopback | `http://localhost` can be registered, with or without a path; its **port is ignored** when matching. `http://127.0.0.1` needs an edit of the app's manifest, and the rule for the port is given for localhost only [M7] |
| On API calls | `DeveloperToken`, `AuthenticationToken` (SOAP), `CustomerId`, `CustomerAccountId` [M8]. In JSON calls the token goes in `Authorization` with the prefix `Bearer ` [M9] |
| Dead access token | Code 109 `AuthenticationTokenExpired`; code 105 `InvalidCredentials` (wrong token, or wrong developer token); code 3201 `OAuthTokenInvalid` [M10]. Its HTTP status in JSON calls: **not confirmed** (41-TADH-9) |

```json
{
  "access_token": "eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiIsIng1dCI6Ik5HVEZ2ZEstZnl0aEV1Q...",
  "token_type": "Bearer",
  "expires_in": 3599,
  "scope": "https%3A%2F%2Fgraph.microsoft.com%2Fmail.read",
  "refresh_token": "AwABAAAAvPM1KaPlrEqdFSBzjqfTGAMxZGUTdM0t4B4...",
  "id_token": "eyJ0eXAiOiJKV1QiLCJhbGciOiJub25lIn0.eyJhdWQiOiIyZDRkMTFhMi1mODE0LTQ2YTctOD..."
}
```

Copied from [M4]. The dead refresh token, copied from [M1]:

```json
{"error":"invalid_grant","error_description":"The user could not be authenticated or the grant is expired. The user must first sign in and if needed grant the client application access to the requested scope."}
```

**Question (a): which `CustomerId` after `SignupCustomer`?** The **new** customer's. The operation's
page says of the returned `CustomerId`: "Use this identifier with operation requests that require a
CustomerId SOAP header element" [M11]. The page on headers says the same in general: "If you manage
an account of another customer, you should use that customer ID instead of your own customer ID" [M8].
It is the account's `ParentCustomerId`. One page points the other way: for an aggregator, `GetUser`
lists our own customer with the new account under `LinkedAccountIds` and does not list the child
customer [M12], and in that page's agency example the manager's id is sent. So: send the new
customer's id; that our own is refused or also works is **not confirmed** (41-TADH-6). Customer
Management and Customer Billing use neither header [M8].

| Key | Pages | Page dated |
| --- | --- | --- |
| M1 | <https://learn.microsoft.com/en-us/advertising/guides/authentication-oauth-get-tokens?view=bingads-13> | 2026-03-18 |
| M2 | <https://learn.microsoft.com/en-us/advertising/guides/authentication-oauth-consent?view=bingads-13> | 2026-03-18 |
| M3 | <https://login.microsoftonline.com/common/v2.0/.well-known/openid-configuration> (public metadata) | - |
| M4 | <https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow> | 2026-01-09 |
| M5 | <https://learn.microsoft.com/en-us/advertising/guides/authentication-oauth-register?view=bingads-13> | 2026-09-04 |
| M6 | <https://learn.microsoft.com/en-us/advertising/guides/authentication-oauth-mfa?view=bingads-13> | 2025-06-26 |
| M7 | <https://learn.microsoft.com/en-us/entra/identity-platform/reply-url> | 2025-05-14 |
| M8 | <https://learn.microsoft.com/en-us/advertising/guides/get-started?view=bingads-13> | 2026-05-11 |
| M9 | <https://learn.microsoft.com/en-us/advertising/customer-management-service/getaccount?view=bingads-13&tabs=json> | 2026-02-06 |
| M10 | <https://learn.microsoft.com/en-us/advertising/guides/operation-error-codes?view=bingads-13> | 2026-08-10 |
| M11 | <https://learn.microsoft.com/en-us/advertising/customer-management-service/signupcustomer?view=bingads-13> | 2026-02-06 |
| M12 | <https://learn.microsoft.com/en-us/advertising/guides/account-hierarchy-permissions?view=bingads-13> | 2025-06-26 |

## TikTok

| Topic | Fact |
| --- | --- |
| Authorize address | The vendor shows a ready "Advertiser authorization URL" per app and redirect address in "My Apps", Basic Information [T1] [T2]; **no page of TikTok prints it**. `https://business-api.tiktok.com/portal/auth` is printed only by a third party [T3]: **not confirmed** (41-TADH-1) |
| Its query members | `app_id`, `state`, `redirect_uri`: **not confirmed** (41-TADH-1). TikTok's pages only say that the address holds a redirect address that must equal the app's ("Redirect Url Not Match") [T2] and show `state` coming back [T1] |
| Callback | `?state=your_custom_params&code=...&auth_code=...&id=...`: `code` and `auth_code` together, with different values [T1]. The exchange takes `auth_code` [T1] [T4] |
| The code's life | One hour, one use [T1] [T4]. The same FAQ page says one hour in its table and 10 minutes in its error list [T2]. For us: exchange at once |
| Token address | POST `https://business-api.tiktok.com/open_api/v1.3/oauth2/access_token/`, `application/json` only [T4]. The closing slash is needed: without it the answer is `404 page not found` (said of another endpoint of the same kind) [T5] |
| Body | `app_id` string, `secret` string, `auth_code` string; optional `return_advertiser_ids` boolean, default `true` [T4] |
| Client's proof | `secret` in the body [T4] |
| Answer | `code` number, `message` string, `request_id` string, `data { access_token string, advertiser_ids string[], scope number[] }` [T4] |
| Errors | HTTP 200 with `code` other than 0 [T5] [T6]. `40110` wrong, used or old code; `40101` app id and secret do not match, or wrong code; `40113` app blocked, or wrong id or secret; `40115`; codes that start with 5 are faults of the service [T5] |
| Token life | No end; it dies when the advertiser cancels, or is revoked [T4] [T7]. No refresh token; `40107` answers an attempt to refresh one [T5]. New accounts of the same person need no new sign-in [T8] |
| Revoking | POST `/open_api/v1.3/oauth2/revoke_token/`, header `Access-Token`, JSON `app_id`, `secret`, `access_token` [T9]. The advertiser can remove the app at `https://ads.tiktok.com/ac/page/authorizations` [T2] |
| Scopes | Not in the request: chosen per app in "My Apps" [T1] [T10]. The answer lists numbers: `1` accounts, `2` ads, `4` reporting, `5` measurement, `6` creatives, `15` Business Center, `12000000` leads, and more [T11] |
| PKCE | Not named on any page read [T1] [T4]. For us: off |
| Loopback | Two pages allow "up to 10 advertiser redirect URLs, including localhost" [T1] [T10]; the FAQ says that a localhost address does not work [T2]. **Not confirmed** (41-TADH-4). For us: `--paste` |
| On API calls | Header `Access-Token` [T9] |

```json
{
  "message": "OK",
  "code": 0,
  "data": {
    "access_token": "xxxxxxxxxxxxx",
    "scope": [4],
    "advertiser_ids": ["123456789", "123456781"]
  },
  "request_id": "2020042715295501023125104093250"
}
```

Copied from [T4]. An error answer, HTTP 200, copied from [T6] (another endpoint, the same envelope):

```json
{ "code": 40002, "message": "Missing required field(s): account_id.", "request_id": "2022110918305001025108614416C7CC00" }
```

A second endpoint, `/open_api/v1.3/oauth/token/`, takes a form with `client_id`, `client_secret`,
`code`, `grant_type` and answers with `token_type` and no `data` [T4]. It is closer to the standard,
but its `scope` is a list of numbers too, so `readTokenAnswer` would still refuse it. The spec's
endpoint stays.

The key T1 to T11 stands for
`https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=<id>`, the text behind
`https://business-api.tiktok.com/portal/docs?id=<id>`. The pages give no date.

| Key | Pages (`doc_id`) | Page dated |
| --- | --- | --- |
| T1 | 1738373141733378, "Authorization" | - |
| T2 | 1766037914914818, "FAQs" (authorization) | - |
| T3 | Not TikTok: <https://unified.to/blog/how_to_get_your_tiktok_ads_api_key> | - |
| T4 | 1739965703387137, "Obtain a long-term access token" | - |
| T5 | 1737172488964097, "Return codes" | - |
| T6 | 1749734684478466, "HTTP Status Codes" | - |
| T7 | 1738373164380162, "Authentication" | - |
| T8 | 1766041812130817, "FAQs" (authentication) | - |
| T9 | 1739965949088770, "Revoke a long-term access token" | - |
| T10 | 1738855242728450, "Create a developer app" | - |
| T11 | 1753986142651394, "Permission scope" | - |

## LinkedIn

| Topic | Fact |
| --- | --- |
| Authorize address | `https://www.linkedin.com/oauth/v2/authorization` [L1] |
| Its query members | `response_type=code`, `client_id`, `redirect_uri`, `scope` (space-delimited) required; `state` optional [L1] |
| Callback | `?state=...&code=...`; when refused `error` is `user_cancelled_login` or `user_cancelled_authorize`, with `error_description` and `state` [L1]. The code lives 30 minutes [L1] |
| Token address | POST `https://www.linkedin.com/oauth/v2/accessToken`, `application/x-www-form-urlencoded` [L1] |
| Body, code | `grant_type=authorization_code`, `code`, `client_id`, `client_secret`, `redirect_uri` [L1] |
| Body, refresh | `grant_type=refresh_token`, `refresh_token`, `client_id`, `client_secret` [L2] |
| Client's proof | `client_secret` in the body, never in an address [L1] |
| Answer | `access_token` string, `expires_in` number, `scope` string, and for approved apps `refresh_token` string and `refresh_token_expires_in` number. **No `token_type`** [L1] [L2]. Tokens have about 500 characters; plan for 1,000 and more [L1] |
| `scope` in the answer | "URL-encoded, space-delimited" [L1]; the token inspector gives the list with commas [L3]. Which one a real answer has: **not confirmed** (41-TADH-7) |
| Errors | `invalid_request` and `invalid_redirect_uri`, HTTP 400 or 401 [L1]. **A dead refresh token answers 400 `invalid_request`**, "The provided authorization grant or refresh token is invalid, expired or revoked" [L2]; `invalid_grant` is on neither page. That the code stands in the member `error`: **not confirmed** (41-TADH-7) |
| Access token's life | 60 days [L1] [L2] |
| Refresh token's life | 365 days from the sign-in; a refresh does not extend it [L2]. Only for approved partners [L2]; without it the person signs in again every 60 days [L1] |
| Rotation | The refresh answer holds a refresh token again, the same one in the example [L2] |
| Several tokens | One person may hold several valid tokens of the same scopes. **Asking for other scopes ends all earlier access tokens** of that person for the app [L1] |
| Revoking | No endpoint is documented on the pages read [L1] [L2] [L3]. The member can revoke in LinkedIn's privacy settings [L4]. For us: no `revokeUrl` |
| PKCE | Only for native apps, at `https://www.linkedin.com/oauth/native-pkce/authorization`, after LinkedIn switches it on for the app [L5]. For us: off |
| Loopback | For that native flow only [L5]; the web flow asks for a registered redirect address "via HTTPS" [L1]. For us: `--paste` |
| Dead access token | HTTP 401: expired, invalid or revoked; body `{ message, serviceErrorCode, status }` [L4] |

Scopes, all of them given by a member (three-legged) [L6]:

| Scope | Needed for | Product that gives it |
| --- | --- | --- |
| `rw_ads` | Ad accounts, campaigns; creating and reading ad forms, not the leads [L7] | Advertising API |
| `r_ads` | Named beside `rw_conversions` as needed for conversions [L8] | Advertising API, Lead Sync API, Conversions API |
| `r_ads_reporting` | Figures [L6] | Advertising API |
| `rw_conversions` | Conversions [L8] | Conversions API, a request of its own |
| `r_marketing_leadgen_automation` | Reading form answers (leads), and lead notifications [L7] | Lead Sync API, a request of its own; Advertising API access does not include it [L7] |
| `rw_organization_admin` | Reading and changing who may do what on a Page [L9], reading the Page [L10] | Advertising API |
| `w_organization_social` | Posts of the Page, also those shown only as ads [L11] | Advertising API |

`r_organization_admin` is the reading half of `rw_organization_admin` [L9]. The write form is
needed, because TADL sets a role on a Page (its spec, `PUT /rest/organizationAcls`).

```json
{
  "access_token": "BBBB2kXITHELmWblJigbHEuoFdfRhOwGA0QNnumBI8XOVSs0HtOHEU-...",
  "expires_in": 86400,
  "refresh_token": "AQWAft_WjYZKwuWXLC5hQlghgTam-tuT8CvFej9-XxGyqeER_7jTr8Hmji...",
  "refresh_token_expires_in": 439200,
  "scope": "r_basicprofile"
}
```

Copied from [L2], the answer to a refresh.

| Key | Pages | Page dated |
| --- | --- | --- |
| L1 | <https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow> | 2025-11-17 |
| L2 | <https://learn.microsoft.com/en-us/linkedin/shared/authentication/programmatic-refresh-tokens> | 2025-05-31 |
| L3 | <https://learn.microsoft.com/en-us/linkedin/shared/authentication/token-introspection> | 2025-02-05 |
| L4 | <https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/error-handling> | 2025-03-24 |
| L5 | <https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow-native> | 2023-04-03 |
| L6 | <https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access?view=li-lms-2026-11> | 2026-10-19 |
| L7 | <https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync?view=li-lms-2026-11> | 2026-11-04 |
| L8 | <https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api?view=li-lms-2026-11> | 2026-11-16 |
| L9 | <https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role?view=li-lms-2026-11> | 2026-04-30 |
| L10 | <https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-lookup-api?view=li-lms-2026-11> | 2026-04-30 |
| L11 | <https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11> | 2026-05-13 |
| L12 | <https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/query-tunneling> | 2023-05-08 |

## Method overrides

Question (b), for the checks of TADHS12. A request can carry another method, or several requests, than
its first line shows.

| Platform | What is documented | For our checks |
| --- | --- | --- |
| Google | Header `X-HTTP-Method-Override`, a general system parameter of Google's APIs [G9]; not named for the Ads API | Refuse the header |
| Meta | `batch`: POST to `/`, `/me` or any endpoint, up to 50 requests with their own `method`, `relative_url`, `body` and, as a member, their own `access_token`; it may stand in the query or the form [F14]. One read may name several objects with `?ids=` [F13]. A member `method` on a normal request: **not confirmed** (41-TADH-8); no page read names it | Refuse `batch`, `method`, `ids`, `access_token` as members of the query or body, unless the wire's own operation declares them and each inner request is checked |
| Microsoft | None found on the pages read: **not confirmed** (41-TADH-8) | Refuse the header anyway |
| TikTok | None found; a wrong method answers `404 page not found` [T5]: **not confirmed** (41-TADH-8) | Refuse the header anyway |
| LinkedIn | Header `X-HTTP-Method-Override` on a POST, with the **query string moved into the body**: a form, or for calls with a body `multipart/mixed` [L12]. Also `X-RestLi-Method` (`BATCH_PARTIAL_UPDATE` in the example) [L12] | Refuse the override header; allow `X-RestLi-Method` only with the value the operation declares, and read the ids of a batch |

Header names are compared without regard to case, and member names after decoding.

## Dead tokens

Question (c), for TADHS09 and TADHS14.

| Platform | On an API call | On a refresh |
| --- | --- | --- |
| Google | `OAUTH_TOKEN_INVALID` [G8] | `error` `invalid_grant` [G1] |
| Meta | Body `error.code` 190, `error.type` `OAuthException`; subcodes 458 app removed, 459, 460 password changed, 463 expired, 464, 467 invalid, 492 no role on the Page [F5] [F15]. The same meaning has code 102, or `OAuthException` without subcode [F5]. **The HTTP status 400 is on no page read: not confirmed** (41-TADH-9). Read `error.code`, not the status | None |
| Microsoft | Codes 105, 109, 3201 [M10] | `error` `invalid_grant` [M1]; also `interaction_required` and `consent_required` ask for a new sign-in [M4] |
| TikTok | HTTP 200, `code` `40105` invalid token; `40102` expired; `40104` empty; `40106` wrong person [T5] [T6]. `40001` is a missing permission, not a dead token [T5] | None |
| LinkedIn | HTTP 401 [L4] | HTTP 400 `invalid_request` [L2] |

Meta's sample, copied from [F15]:

```json
{ "error": { "message": "Error validating access token: Session has expired on ...", "type": "OAuthException", "code": 190, "error_subcode": 463, "fbtrace_id": "H2il2t5bn4e" } }
```

## Differs from the spec

This list wins over the addresses, scopes and answer members of Q41.402 to Q41.405, and over
nothing else. Whatever is not listed was found as the spec says.

1. **LinkedIn's scopes (Q41.405, left open there).** Use, in this order: `rw_ads`, `r_ads`,
   `r_ads_reporting`, `rw_conversions`, `r_marketing_leadgen_automation`, `rw_organization_admin`,
   `w_organization_social`. LinkedIn refuses the whole sign-in when one scope is not given to the
   app ("Invalid scope", 401 [L1]), so nobody can connect LinkedIn before all three products
   (Advertising, Conversions, Lead Sync) are granted. Fix the list before the first customer: a
   later change ends every access token given before [L1].
2. **LinkedIn's dead refresh token (Q41.411).** The spec names `invalid_grant` as the definite
   refusal. LinkedIn answers HTTP 400 with `invalid_request`. TADHS09 treats, for `linkedin` and on
   a refresh only, `oauth_invalid_request` as `sign_in_again`; for Microsoft also
   `oauth_interaction_required` and `oauth_consent_required`. `invalid_client` and
   `unauthorized_client` are faults of our app (Microsoft's client secret has an end date [M5]): they
   must not tell staff that the credential is dead.
3. **LinkedIn's answer has no `token_type`.** `readTokenAnswer` accepts that today; the fixtures of
   TADHS04 and TADHS05 must leave it out. Its `scope` may be one text with commas, which
   `readTokenAnswer` keeps as one scope: nothing may depend on LinkedIn's stored scopes being split.
   The spec does not name `refresh_token_expires_in`; the flow ignores it. The year ends for good,
   so a manager credential of LinkedIn needs a new sign-in every year (`HOWTO`, TADHS18).
4. **TikTok's `scope` numbers (Q41.404).** The page's example holds `7043626160646946818`, larger
   than JavaScript can hold exactly (2^53). After `JSON.parse` such a number is another number. Store
   the text form as a hint only: skip a value that is not a safe integer, and never decide a right by
   it. The list can be long, and `storeTokens` throws above 100 scopes: keep at most 40 scope
   numbers, so that 60 `advertiser:<id>` entries always fit.
5. **TikTok's redirect address.** The callback example also carries `id`; ignore it. The redirect
   address in the request must equal one registered in "My Apps", to the closing slash.
6. **Google's developer token.** It no longer exists; the spec asks for none, which is right. A
   Google refresh token that ends after a time the person chose brings `refresh_token_expires_in`;
   the flow ignores it and the refresh fails later with `invalid_grant`.
7. **Google may grant one scope of two.** `scope` in the answer decides. A connection without
   `https://www.googleapis.com/auth/adwords` cannot reach an ad account; one without `datamanager`
   can advertise but not send conversions.
8. **Google's revoke reaches further than one connection.** It ends every grant of that Google
   account to our Cloud project. An agency person who connected two of our tenants with the same
   Google account loses both when one connection is removed. The address of the spec is right; the
   effect belongs in the `HOWTO` lines of TADHS18, and the other connection must show "sign in
   again", never an internal error.
9. **Meta's error is an object.** `readTokenAnswer` turns it into `oauth_vendor_error`, which is
   right; do not read `error` as a text in fixtures.
10. **Loopback in the sign-in tool (Q41.412).** `http://127.0.0.1:<port>/callback` works only for
    Google, and with our "Web application" client only on a **fixed, registered** port. For
    Microsoft the tool sends `http://localhost:<port>/callback` (registered once as
    `http://localhost/callback`) while it still listens on 127.0.0.1. Meta, TikTok and LinkedIn use
    `--paste`. The address used is part of the token request, so it must be the same text in both.
11. **Meta's exchange is documented with GET only.** The spec's choice, POST, stays (41-TADH-2). If
    the live check fails, the step stops: a GET would put the app secret into an address, which is a
    security decision and not one of this list.
12. **Microsoft's `scope` in token requests.** The present `tokenRequest` sends none. The page of
    the address calls it optional, so the code stays; 41-TADH-5 checks it. If Microsoft refuses, a
    member of `OAuthDialect` is the place, not a change for every connector.
13. **Meta's permissions in the configuration.** `ads_management` and `business_management` depend on
    `pages_read_engagement` [F7], which line 41-4 of `docs/HUMAN_TODO.md` does not list. The
    configuration and App Review need it too (41-TADH-3).

## Reuse

Searched (rule 14): installed packages first; every need was met there, so no registry search was
needed. Nothing was copied, so `THIRD_PARTY.md` gets no row.

| Need | Used | Path |
| --- | --- | --- |
| OAuth flow: address, token request, answer, revoke | `authorizeUrl`, `tokenRequest`, `readTokenAnswer`, `revokeRequest`, `oauthClient`, `vendorErrorCode` | `packages/server/src/connectors/oauth/flow.ts` |
| PKCE | `newVerifier`, `challengeOf` | `packages/server/src/connectors/oauth/pkce.ts` |
| State, session binding, two hops, one use | `newState`, `stateHash`; `oauthForward`, `finishOAuthFlow` | `packages/server/src/connectors/oauth/state.ts`, `callback.ts`, `start.ts` |
| Redirect address | `oauthRedirectUri`, `OAUTH_CALLBACK_PATH` | `packages/server/src/connectors/oauth/redirect.ts` |
| Secret box | `sealSecrets`, `openSecrets`; they take any non-empty text as ids, so `'platform'` works | `packages/server/src/connectors/secret-box.ts` |
| Refresh lease of a connection | `claimRefreshLease`, `ensureRefreshLease`, `refreshConnection` | `packages/server/src/connectors/oauth/store.ts`, `refresh.ts` |
| Refresh in the background | Job `connections.oauth.refresh` | `packages/server/src/jobs/connections-oauth-refresh.ts` |
| Gate and its redaction | `egress()`, `EgressError`, placeholders, `redactSecrets` | `packages/server/src/adapters/egress.ts`, `packages/egress/src/request.ts` |
| Encryption for a public key | `jose` 6.3.0 (MIT, in the catalog): `CompactEncrypt`, `compactDecrypt`. `ECDH-ES+A256KW` with `A256GCM`, P-256 and own members in the protected header were tried on Node 22 and work | Today only a dev dependency of `packages/server`. It becomes a dependency of `packages/server` (opens) and of `packages/server-admin` (encrypts) |
| `appsecret_proof` | `node:crypto`, `createHmac` | Node 22 |
| Platform-wide cron entry | `feedExpireJob`: cursor, process memory, minimum budget | `packages/server/src/feed/expire-job.ts`, list in `packages/server/src/cron.ts` |
| Alert rules | `defineAlertRule`, `FLEET_RULES` | `packages/server-admin/src/fleet/alerts.ts`, `alert-rules.ts` |
| Test vendor | `startFakeVendor`, `defineFakeOAuthConnector`, `startHarness` | `packages/server/test/connectors/oauth-fake.ts`, `support.ts` |
| Search for leaked values | `formsOf`, `foundIn` | `packages/server/test/connectors/needles.ts` |
| Test gate | `createTestEgress`, `startTestServer` | `packages/egress/src/testing.ts` (`@erp/egress/testing`) |
| Staff sign-in in tests | `signInStaff`, `createStaffUser`, `signInWithEmailCode`, `verifyAuthenticatorCode`, `staffApp` | `packages/server-admin/src/testing.ts` |

Written new, and why:

| New | Why |
| --- | --- |
| `dialects.ts` and the branch for TikTok | Its sign-in is no standard; no general library knows it. A library for the whole flow would replace the reviewed one on `main` |
| Lease of a manager credential (`4101`) | The lease on `main` belongs to a tenant's connection; a manager credential has no tenant |
| Pacing and stops (`4100`) | Shared by all processes and tenants in our database, without another service |
| The sign-in tool | Glue between our admin API, a listener of `node:http` and the flow above |

Vendor client libraries are not used: they open their own connections, past the gate.

## Shared files

Checked on 22 December 2026 after `git fetch origin`; the checkout was complete, not shallow.
`origin/main` is `25c73fd5`. All 71 remote branches with commits that are not in `origin/main`
(this track's own included) were compared with `git diff --name-only origin/main...origin/<branch> -- <files>` over every row of
the spec's table "Existing files the track edits".

**No branch changes one of the files that belong to TADH alone**: `connectors/oauth/flow.ts`,
`connectors/oauth/callback.ts`, `packages/egress/src/{types,request,check}.ts`,
`packages/server/src/adapters/egress.ts`. The step does not stop.

Branches that change another file of the table (paths shortened: `packages/` left out):

| Branch | Commit | Files |
| --- | --- | --- |
| `origin/claude/final-build-c-t14e` | `827e731d` | `.env.example`, `config/src/features.ts`, `db/test/client-role.extras.json` |
| `origin/claude/final-build-t11e` | `5cf8387b` | `api-contract-admin/src/contract.ts`, `server-admin/src/audit.ts`, `server-admin/src/fleet/alerts.ts`, `server-admin/src/fleet/health.ts`, `server-admin/src/fleet/index.ts`, `server-admin/src/fleet/locales/en.json`, `server-admin/src/fleet/tick.ts`, `server-admin/src/procedures/index.ts`, `server-admin/src/restore/outside.ts` and 7 new files in `server-admin/src/fleet/rollouts/` |
| `origin/claude/final-build-t11f` | `dd5185ac` | `.env.example`, `api-contract-admin/src/contract.ts`, `server-admin/src/fleet/tick.ts`, `server-admin/src/restore/outside.ts` |
| `origin/claude/final-build-t12g` | `457e6c64` | `db/src/contract.ts`, `db/src/platform-api.ts`, `server-admin/src/audit.ts`, `server/test/isolation-inputs/platform-api.ts` |
| `origin/claude/final-build-t13d` | `f760bd9e` | `config/src/features.ts`, `db/test/client-role.extras.json` |
| `origin/claude/final-build-t13e` | `98e89579` | `api-contract-admin/src/contract.ts`, `config/src/features.ts`, `server-admin/src/procedures/index.ts` |
| `origin/claude/final-build-t13f` | `de6e38f0` | `config/src/features.ts`, `i18n/locales/ar-XB.json`, `i18n/locales/en.json` |
| `origin/claude/final-build-t14e` | `65ea11ea` | `config/src/features.ts`, `db/test/client-role.extras.json` |
| `origin/claude/final-build-t15p` | `6af45bae` | `.env.example` |
| `origin/claude/final-build-t20e` | `6204253d` | `.env.example`, `config/src/features.ts`, `db/src/contract.ts`, `db/src/platform-api.ts`, `server-admin/src/restore/outside.ts`, `server/test/isolation-inputs/platform-api.ts` |
| `origin/claude/final-build-tinb2` | `e2e69699` | `.env.example`, `config/src/features.ts`, `db/src/contract.ts`, `db/src/platform-api.ts`, `db/test/client-role.extras.json`, `i18n/locales/ar-XB.json`, `i18n/locales/en.json`, `server/src/connectors/index.ts`, `server/src/connectors/types/index.ts`, `server/test/isolation-inputs/platform-api.ts` |
| `origin/claude/final-build-tint` | `031c4c27` | `.env.example`, `config/src/features.ts`, `db/test/client-role.extras.json`, `i18n/locales/ar-XB.json`, `i18n/locales/en.json`, `server/src/connectors/index.ts`, `server/src/connectors/types/index.ts` |
| `origin/claude/final-build-ts10a` | `ae798167` | `db/src/contract.ts`, `db/src/platform-api.ts`, `db/test/client-role.extras.json`, `server-admin/src/restore/outside.ts`, `server/test/isolation-inputs/platform-api.ts` |
| `origin/claude/final-build-ts6a` | `6a1c1516` | `.env.example`, `db/src/contract.ts`, `db/src/platform-api.ts`, `db/test/client-role.extras.json`, `i18n/locales/ar-XB.json`, `i18n/locales/en.json`, `server-admin/src/restore/outside.ts`, `server/test/isolation-inputs/platform-api.ts` |
| `origin/claude/final-build-ts7a` | `115b0137` | `.env.example`, `db/src/platform-api.ts`, `i18n/locales/ar-XB.json`, `i18n/locales/en.json` |
| `origin/claude/final-build-ts9a` | `1444bd5c` | `.env.example`, `db/src/contract.ts` |

- The other 55 branches change none of the files. Among them are all tracks of part 41 (TADB, TADF,
  TADG, TADK, TADL, TADN, TADT, TADW, TADY); TADY and TADW will add lines to `features.ts` and the
  staff lists when they build.
- `origin/claude/coord` (`1bd62ced`) shares no history with `main`; it holds only `README.md` and
  `state.json`.
- Compared with the spec's table: TSCH2 no longer changes the connector files; T11E now also changes
  `fleet/alerts.ts`, `health.ts`, `index.ts` and `tick.ts`, and T11F `fleet/tick.ts`, so TADHS15 adds
  its alert rule as lines only.
- `connectors/registry.ts` and `connectors/call.ts`, which this track never edits, are changed by
  TINB2 (both) and TINT (`call.ts`).
