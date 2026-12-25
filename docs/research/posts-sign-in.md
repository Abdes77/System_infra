# Sign-in, listing and taking away at the networks for posts

Track TPO1 (part 58): what the sign-ins of Meta, LinkedIn and Google Business Profile really do, for
the steps that connect channels. The form and the common facts (addresses, bodies, answers) are those
of `advertising-sign-in.md`; this page holds what posting needs beyond it. The requests that post are
in the pages of the wires (`posting-meta.md` and its siblings, tracks TPO10 to TPO12).

**How to read the sources.** Every fact ends with a key such as [G1]; the table "Pages" of the same
section gives its page. The keys are this page's own, not those of `advertising-sign-in.md`. **All
pages were read on 24 and 25 December 2026**; "Page dated" is the date the page gives itself (`-` when
it gives none). Only documentation was read: no network was called and nobody signed in. A fact
without a page is **not confirmed** and stands under "For the live check". A forum is only a hint and
is called one. "For us" marks a conclusion, "inference" what no page says.

## Meta

Graph API v27.0, introduced on 4 November 2026.

| Topic | Fact |
| --- | --- |
| Sign-in | `https://www.facebook.com/v27.0/dialog/oauth` with `client_id`, `redirect_uri`, `state` [M5]; `config_id` names the configuration and "has replaced scope (which should not be used)" [M2]. `override_default_response_type` is shown for the JavaScript SDK only: not confirmed for the plain address (41-TADH-2) |
| Kind of token | Chosen in the configuration: "User access token or System-user access token, and the token expiration" [M2]. For us: **system-user token, expiry "never"**. A user token would have to be exchanged for a long-lived one, which nothing builds |
| Whose token | A system-user token belongs to the customer's business portfolio, not to the person; the dialog chooses the pages. A customer without a portfolio must create one [M2] |
| Life | System user: "Defaults to never expire" [M2]. User: long-lived "about 60 days" [M6]. No refresh token |
| Unticking a right | Login for Business: "All permissions that your app asks for during login must be granted by your app user or your app won't be granted any permissions." [M2] The general pages: "They can choose not to grant certain permissions during the login process" [M7] |
| Which rights | Those of design 3.1, and `business_management`: "required" when a business system user calls the Pages API on one page, "may be required" on the other [M3]. Instagram with a role through the Business Manager also needs "one of" `ads_management`, `ads_read` [M4] |
| Reading the rights | `GET /me/permissions`: rows with `permission` and `status` (`granted`, `declined`, `expired`), with `paging` [M8]; "must be made with either a user access token or your app access token" [M7]. With a system-user token: **not confirmed** |
| The other way | `GET /debug_token` names `scopes` and `granular_scopes` with the chosen pages [M9]. It needs an app token, which our door does not send |
| Moved accounts | A user token loses the Pages 30 days after a move to a managed Meta account; "System User access tokens will not be impacted" [M15] [M16] |
| Notices of our app | `business_integration_uninstall`, `business_integration_update` ("When a business asset is either added or removed") [M18]. Not used yet |

| Key | Pages | Page dated |
| --- | --- | --- |
| M1 | <https://developers.facebook.com/docs/graph-api/guides/error-handling> | - |
| M2 | <https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business> | 2026-11-19 |
| M3 | <https://developers.facebook.com/documentation/pages-api/manage-pages> ("required"); <https://developers.facebook.com/docs/graph-api/reference/page> ("may be required") | 2026-06-30; - |
| M4 | <https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/page> | 2024-07-11 |
| M5 | <https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow> | 2026-06-30 |
| M6 | <https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived> | 2026-06-30 |
| M7 | <https://developers.facebook.com/documentation/facebook-login/guides/permissions/request-revoke> | 2026-03-03 |
| M8 | <https://developers.facebook.com/docs/graph-api/reference/user/permissions> | - |
| M9 | <https://developers.facebook.com/docs/graph-api/reference/debug_token> | - |
| M10 | <https://developers.facebook.com/community/threads/672345581624608/> (forum, a hint only) | 2023-09 to 2024-02 |
| M11 | <https://developers.facebook.com/docs/graph-api/reference/user/accounts> | v27.0 |
| M12 | <https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login/business-login-for-instagram> | 2025-05-29 |
| M13 | <https://developers.facebook.com/documentation/pages-api/overview> | 2025-05-05 |
| M14 | <https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/system-user/assigned_pages> | 2022-11-08 |
| M15 | <https://developers.facebook.com/documentation/facebook-login/managed-accounts> | 2026-06-30 |
| M16 | <https://developers.facebook.com/documentation/facebook-login/managed-accounts/faq> | 2026-03-03 |
| M17 | <https://developers.facebook.com/docs/business-management-apis/system-users/install-apps-and-generate-tokens> | - |
| M18 | <https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business/integration-webhooks> | 2025-09-29 |
| M19 | <https://developers.facebook.com/docs/graph-api/results> | - |
| M20 | <https://developers.facebook.com/documentation/development/graph-api/changelog/version27.0> | 2026-10-28 |
| M21 | <https://developers.facebook.com/documentation/instagram-platform/content-publishing> | 2026-10-20 |

## LinkedIn

| Topic | Fact |
| --- | --- |
| Unticking a right | "the user must consent to all of them and may not select the individual scopes" [L1] |
| Signing in again | With a grant in place "the authorization screen is bypassed and the member is immediately redirected" [L1]. For us: whoever is signed in at LinkedIn in that browser is taken without a question |
| Access token | "all access tokens are issued with a 60-day lifespan" [L1] |
| Refresh token | 365 days from the sign-in, not extended by a renewal: "the lifespan … of the refresh token remains the same as specified in the initial OAuth flow" [L2]. `refresh_token_expires_in` names the seconds that remain, at the sign-in and at each renewal |
| The page's sample numbers | 525600 and 439200 "seconds" stand beside "365 days" [L2]: they are wrong. No lower bound may rest on them |
| Who gets one | "all approved Marketing Developer Platform (MDP) partners" [L2]; "available for a limited set of partners" [L1]. **Not promised to us**: without one a sign-in ends after 60 days |
| Rotation | A renewal answers "the refresh token" again [L2]. Store what comes |
| Quota of renewals | A daily one for each app; its size is only in the portal [L6] |
| Early end | "reserves the right to revoke Refresh Tokens or Access Tokens at any time" [L2] |
| Other scopes later | "If you request a different scope than the previously granted scope, all the previous access tokens are invalidated" [L1]. For us: the list is settled before the first customer |
| Scopes | `w_organization_social`, `r_organization_social` [L8]; `w_organization_social_feed`, `r_organization_social_feed` [L9]; `rw_organization_admin` [L4]. All are in the Community Management API; `r_organization_admin` is not [L10] |
| Roles behind them | Posts: ADMINISTRATOR, DIRECT_SPONSORED_CONTENT_POSTER, CONTENT_ADMIN [L8]. Comments: no content admin [L9]. `rw_organization_admin`: "Restricted to … ADMINISTRATOR" [L4]. For us, until the live check: only ADMINISTRATOR is usable |
| Version header | `Linkedin-Version: YYYYMM`, no default; each version lives at least a year [L3]. 202611 is the newest, 202601 ends on 15 January 2027 [L11] |

| Key | Pages | Page dated |
| --- | --- | --- |
| L1 | <https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow> | 2025-11-17 |
| L2 | <https://learn.microsoft.com/en-us/linkedin/shared/authentication/programmatic-refresh-tokens> | 2025-05-31 |
| L3 | <https://learn.microsoft.com/en-us/linkedin/marketing/versioning?view=li-lms-2026-11> | 2026-11-16 |
| L4 | <https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role?view=li-lms-2026-11> | 2026-04-30 |
| L5 | <https://learn.microsoft.com/en-us/linkedin/marketing/community-management/integration-requirements-community-management?view=li-lms-2026-11> | 2026-04-01 |
| L6 | <https://learn.microsoft.com/en-us/linkedin/shared/authentication/developer-portal-tools> | 2025-10-08 |
| L7 | <https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/error-handling> | 2025-03-24 |
| L8 | <https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11> | 2026-05-13 |
| L9 | <https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/comments-api?view=li-lms-2026-11> | 2026-04-30 |
| L10 | <https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access?view=li-lms-2026-11> | 2026-10-19 |
| L11 | <https://learn.microsoft.com/en-us/linkedin/marketing/integrations/recent-changes?view=li-lms-2026-11> | 2026-12-16 |
| L12 | <https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-lookup-api?view=li-lms-2026-11> | 2026-04-30 |
| L13 | <https://learn.microsoft.com/en-us/linkedin/shared/authentication/token-introspection> | 2025-02-05 |
| L14 | <https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/pagination> | 2023-05-08 |

## Google Business Profile

| Topic | Fact |
| --- | --- |
| Scope | `https://www.googleapis.com/auth/business.manage` [G4] |
| Unticking a right | With one scope "users either approve or deny the entire request, and there is no checkbox" [G5] |
| Offline access | `access_type=offline` and `prompt=consent` [G1]. `include_granted_scopes` would put advertising's and posting's rights into one token [G1]. For us: left out |
| API hosts | `mybusinessaccountmanagement.googleapis.com` (accounts [G6]), `mybusinessbusinessinformation.googleapis.com` (places [G7]), `mybusiness.googleapis.com` (posts, v4 [G8]) |
| Refresh token | No fixed end, unless the person grants access for a time: then the answer names `refresh_token_expires_in`, "This value is only set when the user grants time-based access" [G1], and when that time is over a renewal gets `invalid_grant`. Whether a renewal names it again is not said. For us: the end is stored, and a renewal without it keeps it. Else it dies when revoked, after six months without use, when an administrator restricts it, or above 100 for one account and client id: the oldest goes "without warning" [G2] |
| Test mode | While the consent screen is external and in "Testing", "a refresh token expiring in 7 days" [G2] [G3]. For us: publish it before a live check lasts longer than a week |
| Place under review | `metadata.hasVoiceOfMerchant: false`: not in control of the profile, which can also be so during a review [G9]. `metadata.canOperateLocalPost` is "no longer populated" [G9]: never read it |

| Key | Pages | Page dated |
| --- | --- | --- |
| G1 | <https://developers.google.com/identity/protocols/oauth2/web-server> | 2026-12-10 |
| G2 | <https://developers.google.com/identity/protocols/oauth2> | 2026-11-19 |
| G3 | <https://support.google.com/cloud/answer/15549945> | - |
| G4 | <https://developers.google.com/my-business/content/implement-oauth> | 2026-12-09 |
| G5 | <https://developers.google.com/identity/protocols/oauth2/resources/granular-permissions> | 2026-11-19 |
| G6 | <https://developers.google.com/my-business/reference/accountmanagement/rest/v1/accounts/list> | 2026-11-22 |
| G7 | <https://developers.google.com/my-business/reference/businessinformation/rest/v1/accounts.locations/list> | 2026-10-27 |
| G8 | <https://developers.google.com/my-business/content/posts-data> | - |
| G9 | <https://developers.google.com/my-business/reference/businessinformation/rest/v1/accounts.locations> and the page of `getVoiceOfMerchantState` in the reference of verifications | 2026-11-24 |
| G10 | <https://developers.google.com/my-business/content/basic-setup> | 2026-12-09 |
| G11 | <https://developers.google.com/my-business/content/limits> | 2026-12-09 |
| G12 | <https://developers.google.com/identity/protocols/oauth2/native-app> | 2026-12-10 |
| G13 | <https://discuss.google.dev/t/multiple-oauth-clients-in-the-same-google-cloud-project-revoking-each-others-token/293608> (forum, a hint only) | 2025-12 |
| G14 | <https://developers.google.com/my-business/content/known-issues> | 2026-12-09 |

## What was granted

Only Meta is asked (`granted`): a right can be withdrawn or expire later, and a reused `meta_ads` was
made with another configuration. At LinkedIn and Google the scopes asked for are what was given.
`/me/permissions` is paged [M8] and the wire's contract has no next page: ask with a `limit`; when
`paging.next` is there all the same, the answer is unreadable, never "missing".

## Listing

| Network | Fact |
| --- | --- |
| Meta | `GET /me/accounts` with `fields=id,name,tasks,instagram_business_account` [M3] [M11] [M12]. **`access_token` is a default field**: always send `fields`. Posting needs the task `CREATE_CONTENT` [M13]. A Page without `instagram_business_account` has no linked professional account, or we may not see it: the answer does not tell which. With a system-user token: not confirmed; `/{system-user-id}/assigned_pages` exists [M14] |
| Meta, pages of a list | "a page may be empty but contain a next paging link. Stop paging when the next link no longer appears."; "Do not depend on the number of results being fewer than the limit value" [M19] |
| LinkedIn | `GET https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&state=APPROVED`; rows hold `role`, `state` and `organization` **or** `organizationTarget` [L4]. **One page can stand there once per role.** No names: `/rest/organizations?ids=List(…)` answers an administrator, with a 403 per id inside a 200; `/rest/organizationsLookup` gives name and logo without a role [L12] |
| LinkedIn, pages of a list | `start` and `count`, default 10 [L14]. The pages disagree on the end: fewer rows than `count` [L14], or no `rel: next`, which a sample shows beside 4 rows of 10 [L4]. For us: go on while there is a `next`; without one, stop at fewer rows than `count` |
| Google | Accounts first (at most 20 a page [G6]), then the places **of each account** (`readMask` required, at most 100 a page [G7]). A place is named `locations/{id}` without its account, and a post needs both [G7] [G8]: keep the parent. `accounts/-` is one call and hides the parent. Complete only when every account's places were read |
| Google, pages of a list | `nextPageToken`; absent at the end [G6] [G7]. `totalSize` is "approximate" and proves nothing |

**A list that is short proves no loss.** No official page says whether a list can be short for a time;
developers reported Pages missing from Meta's for hours to days (hint [M10]), and Google admits it for
reviews [G14]. A list read by position can skip a row while a role is taken away (inference). For us:
an account that is missing is asked for by its id before anything is concluded.

## Dead sign-in, lost page, missing right

| Network | The sign-in is dead | One page is lost | Neither: nothing is turned |
| --- | --- | --- | --- |
| Meta | 190 with subcode 458, 459, 460, 463, 464, 467 or none; 102 likewise [M1]; 459 and 483 also as codes of their own [M11] | **subcode 492**: "User associated with the Page access token does not have an appropriate role on the Page." [M1] | 10 and 200 to 299: "Permission is either not granted or has been removed"; 1, 2, 4, 17, 341, 368, 80001, 80002: wait [M1] [M11] |
| LinkedIn | 401 [L7]. On a renewal **400 `invalid_request`**, "refresh token is invalid, expired or revoked", not `invalid_grant` [L2] | A row of state REVOKED exists [L4]; whether it is ever answered is not confirmed | 403 a right is missing, 426 the version header is too old, 500 also for a token check that failed on their side [L7] |
| Google | On a renewal `invalid_grant`, or `admin_policy_enforced` [G1] [G2]. On a call 401: not confirmed | Not found | 403 when Business Profile is turned off in the organisation [G10]; 429 with a quota of 0: our project is not approved [G11] |

The page prints 492 among the "Authentication Error Subcodes" and does not print the pair 190/492
itself: live check. Advertising already treats it so (`NO_ROLE` in its `page.ts`). The table "Dead
tokens" of `advertising-sign-in.md` and line 660 of `advertising-wire-meta.md` count 492 as a dead
token: **do not copy that for posting**, where one lost Page would stop every channel of the sign-in.

## Taking a sign-in away

| Vendor | By us | By the person |
| --- | --- | --- |
| Google | `https://oauth2.googleapis.com/revoke`. "Revocation removes all OAuth 2.0 scopes previously granted to a project, invalidating any issued access or refresh tokens for all clients registered under that project." [G1] [G12] So it ends advertising, calendar and posting of that person together, at our other customers too (inference: the project does not know our companies). "it might take some time before the revocation has full effect" [G1]. A forum saw the same [G13] | <https://myaccount.google.com/permissions> [G4] |
| Meta | None we can use: `DELETE /{user-id}/permissions` is for a person's tokens [M7], `GET /oauth/revoke` for one system-user token [M17]; neither page names those of Login for Business | "Business Settings > Integrations > Connected apps and removing your app"; for a user token "Settings & privacy > Settings > Security and login > Business Integrations" [M2]. Posting and advertising are one app: both end |
| LinkedIn | None on [L1], [L2], [L13] | In LinkedIn's privacy settings [L7] |

## Signing in again

It can reach other pages than before: another person, at Meta another choice in the dialog, at LinkedIn
whoever is signed in there. A finished sign-in therefore proves nothing about a page: the list does.

## Differs from the design

This list wins over `docs/design/part-58.md`, and over nothing else.

1. **3.1, Meta's permissions**: `business_management` belongs into the configuration (12.TPO-1). It is
   wanted, never a reason to refuse a channel, until the live check shows that it is needed.
2. **7.3, "it lists only his pages"**: at Meta the list holds the portfolio's pages chosen in the dialog.
3. **7.3, "LinkedIn: 365 days"**: only with a refresh token, which is not promised; else 60 days.
4. **7.3, "Meta's works the same way"** (the revoke): true for removing the app by hand; we have no
   revoke there.
5. **7.3, a sign-in that is refused**: a lost Page role at Meta comes as an error of the sign-in and
   concerns one channel only.

## For the wires

For TPO10 (Meta), TPO11 (LinkedIn) and TPO12 (Google).

- `facts` for **every** network that lists accounts: a question for one account by its id that is refused
  or not found when the page is lost. Without it a lost page is noticed only by a failed call.
- `sign_in` as in the table above; the server's door checks it once more.
- `accounts`: go on after an empty page; one row for each role is fine, the server merges. Give the
  parent. `next` may name another step (names at LinkedIn, places of the next account at Google). A name
  that cannot be read does not remove the page.
- Google's place without control is `blocked: 'not_verified'`; a Page without `CREATE_CONTENT` or a
  LinkedIn role that does not suffice is `role_missing`.
- Seen by the way: since v27.0 Meta takes `is_ai_generated` when a post is edited [M20]; Instagram's page
  names 100 posts in 24 hours [M21]. What LinkedIn asks before its sign-off: [L5].

## For the live check

Not on any page read; 12.TPO-8 settles them.

- Meta: does a system-user token of Login for Business answer `/me/permissions`? `/me/accounts`? Is a list
  short without `business_management`, or an Instagram account missing without `ads_read`?
- Meta: does signing in with the posting configuration change the rights or the pages of an advertising
  sign-in of the same portfolio? **Before a customer with advertising connects posting.**
- Meta: does 492 come with code 190, and with which HTTP status? What answers a lost Page, asked by its id?
- LinkedIn: does the Development tier give refresh tokens? Which roles may post? Does a REVOKED row come?
  Where exactly does a member take the permission away?
- Google: status and code of a dead token on a call; what a lost place answers, asked by its id; is a
  sign-in made right after a revoke hit by it?
