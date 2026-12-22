# Advertising APIs of the social platforms: Meta, TikTok, LinkedIn, Pinterest, Snapchat, X, Reddit

Research date: 21 December 2026. Google, Microsoft, Yelp, Nextdoor, Amazon and Apple are covered in a separate document.

## Summary in plain language

- All seven platforms let software create, change and pause campaigns and read results. None is limited to partners only for basic campaign work.
- Access difficulty differs. Snapchat and Reddit are the easiest to start with. Pinterest and TikTok need a short review. X needs a form. Meta and LinkedIn need the most work: business verification, a review with a video, and proof that the app already works.
- Lead forms are not equal. Meta, TikTok, LinkedIn and Snapchat can push new leads to us. Pinterest can too, but lead forms are a beta that needs an account manager. X only offers an export file. Reddit says its own lead forms stop on "September 21st".
- Leads do not stay long on the platforms: 30 days on Pinterest, 30 or 90 on Snapchat (its pages disagree), 90 on Meta, TikTok and Reddit, 365 on LinkedIn. We must fetch them at once and keep our own copy.
- All seven accept sales results back from our server. Meta, Snapchat and Reddit refuse events older than 7 days. So a sale must be sent when it closes, with the closing time, and not in a monthly batch.
- A true account-wide spending stop that an ordinary small advertiser can use through the API is confirmed only for Meta. Elsewhere we set limits per campaign or ad group, and our own software must also watch the total.
- Two dates are close. TikTok stops creation of most old-style campaigns on 1 January 2027. X retires its old sign-in method (OAuth 1.0a) on 31 March 2027, and new X apps already cannot use it.
- Meta's and LinkedIn's official Node libraries do not have a licence we may use. TikTok's does. The practical choice is a small HTTP client of our own for each platform.

## How far to trust this document

The session's network blocked the vendors' documentation sites. No documentation page on those sites was opened in full. The evidence is therefore of two kinds, marked on each line or paragraph:

- **[read]**: read directly in a file the vendor publishes on GitHub or npm (X documentation source, Pinterest OpenAPI file, TikTok SDK, Meta SDK, licence files).
- **[search]**: taken from a search restricted to the vendor's own sites. The search tool returned extracts and summaries of the linked page. The link is the vendor's page, but the exact words and any newer change must be checked there before code depends on it.
- **not confirmed**: not found, or sources disagree. The text says what the statement is based on.

Open the linked pages once from a machine with normal access before building each connector. Start with the lines that hold numbers.

---

## 1. Meta (Facebook, Instagram, Messenger, WhatsApp click-to-chat)

### API and version
- Name: Marketing API, part of the Graph API. Newest version: **v27.0, released 4 November 2026**. [search] ([v27 announcement][m-v27], [version history][m-versions])
- The Marketing API lives much shorter than the Graph API. Listed end dates: v24.0 (8 October 2025) ended 10 November 2026; v25.0 (18 February 2026) ends 23 February 2027. The end dates of v26.0 and v27.0 were still open. So plan for about 12 to 13 months per version. [search] ([version history][m-versions]) An older copy of the page gives 6 October 2026 for v24.0.
- An older policy page speaks of a 90-day deprecation schedule for the Marketing API and two years for core Graph calls. Calls without a version fail. [search] ([versioning][m-versioning])
- Some changes hit all versions at once, not only the new one. Example: v26.0 changes of 29 July 2026 applied to all live versions from 27 October 2026. [search] ([v26 announcement][m-v26])

### Objects and what the API can change
- Hierarchy: Business, ad account, campaign, ad set, ad, ad creative. Beside them: custom audiences, datasets (the new name for pixels), Pages, lead forms. Budgets sit on the campaign or the ad set; bidding on either.
- Campaigns, ad sets and ads can be created, changed, paused, archived and deleted. Statuses you set: `ACTIVE`, `PAUSED`, `ARCHIVED`, `DELETED`. Current objectives start with `OUTCOME_` (awareness, traffic, engagement, leads, app promotion, sales). [read] ([SDK source][m-sdk])
- Advantage+ is no longer a separate campaign type. The old Advantage+ shopping and app campaigns cannot be created, copied or updated since v25.0, on any version since 19 May 2026. Meta planned to pause the remaining ones around v26.0. [search] ([deprecation post][m-asc])
- To get an Advantage+ campaign now: create a normal sales, app or leads campaign with a campaign budget, Advantage+ audience, and no placement restrictions. The read-only field `advantage_state_info` shows whether it counts as Advantage+. [search] ([guide][m-adv])
- Click-to-WhatsApp and Messenger ads: the ad set's `destination_type` is `WHATSAPP`, `MESSENGER` or a `MESSAGING_*` mix. WhatsApp needs a number linked to the Page. Permissions: `ads_management`, `pages_manage_ads`, `pages_read_engagement`, `pages_show_list`. [search] ([guide][m-ctwa])
- Adding a payment method through the API for an ordinary advertiser: not confirmed. Assume the owner does this in Meta's own screens.

### Reporting
- `insights` edge on the account, campaign, ad set and ad. Metrics include impressions, clicks, spend, actions and action values. [search] ([Insights][m-insights])
- Data refreshes about every 15 minutes and does not change after 28 days. So re-read the last 28 days, not only yesterday. [search] ([best practices][m-insights-bp])
- Large reports: `POST` to `insights` gives a `report_run_id`; poll, then fetch. The id expires after 30 days. A job can take up to an hour. [search] ([best practices][m-insights-bp])
- Attribution: if `action_attribution_windows` is left out, the API uses 7-day click only. The `default` value means 7-day click plus 1-day view. The API default therefore differs from Ads Manager. Ask for the windows by name. [search] ([Insights][m-insights], [action stats][m-actionstats])
- The 7-day and 28-day **view** windows were announced for removal on 12 January 2026. [search] ([metric updates][m-attr])
- How many months back Insights reaches (often quoted as 37): not confirmed.

### Lead forms
- Two ways: a webhook on the Page (`leadgen` field), or bulk reading of the form or ad. The webhook carries only the lead id; a second call fetches the answers. The Page must be subscribed through `/subscribed_apps`. [search] ([retrieving leads][m-leads], [webhook guide][m-leads-hook])
- Leads can be fetched for **90 days** after submission. [search] ([Meta help][m-leads-90])
- Permissions: `leads_retrieval`, which depends on `ads_management`, `ads_read`, `business_management`, `pages_manage_ads`, `pages_read_engagement` and `pages_show_list`. The webhook also needs `pages_manage_metadata`. [search] ([permissions][m-perms], [webhook guide][m-leads-hook])
- An app in development mode cannot read leads. [search] ([v9.0 changelog][m-v9])
- Read limit per Page and 24 hours: 200 x 24 x the leads created in the last 90 days. [search] ([retrieving leads][m-leads])

### Server-side conversions
- Conversions API, sending to a dataset. It takes web, offline and CRM events. [search] ([offline events][m-offline], [CRM guide][m-crm])
- Identifiers: hashed email and phone, `external_id`, `fbc` (built from the `fbclid` click id), `fbp`, IP address with user agent, and Meta's lead id. [read] ([SDK changelog][m-sdk-changelog]) [search] ([CRM guide][m-crm])
- CRM lead stages: `action_source` = `system_generated`, `event_source` = `crm`, `lead_event_source` = our product's name, plus the `lead_id`. Works only with Meta's instant forms. [search] ([implementation][m-crm-impl])
- CRM stage events are worth it for larger advertisers: Meta suggests at least 200 leads a month, a daily upload, and a stage reached within 28 days. Many small businesses are below this. [search] ([CRM guide][m-crm])
- `event_time` may be at most **7 days** old. One older event makes Meta reject the **whole request**. Up to 1,000 events per request. [search] ([using the API][m-capi])
- Exception: physical-store sales may be uploaded within 62 days. [search] ([offline events][m-offline])
- Deduplication: same `event_name` and `event_id` within 48 hours counts once. Offline events deduplicate only against other offline events, within 7 days. [search] ([server event][m-server-event], [offline events][m-offline])

### Sign-in and tokens
- OAuth 2 through Facebook Login for Business. Best fit for us: a **business integration system user token**. The customer's business grants it, it is meant for server-to-server work, it does not expire by default, and only Tech Providers can use it. The customer can revoke it in Business settings. [search] ([Login for Business][m-flb])
- User tokens: long-lived ones last about 60 days and cannot be renewed after they expired. [search] ([long-lived tokens][m-llt])
- System user tokens can also be made with a 60-day life; some businesses are required to use that. Refresh before day 60; the old token works until its own end. [search] ([system user tokens][m-sut])
- Tokens die on password change, removal of the app, or a security event. Meta sends no notice. The next call fails with code 190. [search] ([debugging tokens][m-debug])
- One app can serve any number of advertisers once it has the approvals below.

### Access and approval
There are **two separate ladders**, and Meta renamed one of them. Do not mix them up.

1. Permission level: to touch other people's accounts we need **Advanced Access** to `ads_management` and/or `ads_read` and each Page permission. That means App Review with a screen recording, and Business Verification. [search] ([authorization][m-auth], [access levels][m-levels])
2. Marketing API tier: **Limited** (formerly "development") or **Full** (formerly "standard"). Full gives higher limits. It asks for at least 500 calls in 15 days, with under 15% errors in the last 500. Older pages still say 1,500 calls and under 10%. [search] ([authorization][m-auth], [rate limits][m-rate])

- An app that serves other businesses must also become a **Tech Provider**, with extra questions on data handling. [search] ([Tech Provider note][m-tech])
- No fee for the API was found.

### Limits and errors
- Per ad account and hour for ad management: 300 + 40 x active ads (Limited), 100,000 + 40 x active ads (Full). There is also a score per account: maximum 60 (Limited), 9,000 (Full). [search] ([rate limits][m-rate])
- A Limited app that reaches the score is blocked for 300 seconds. [search] ([rate limits][m-rate])
- **Ad set budget: at most 4 changes per hour.** The next one is blocked for an hour (code 613, subcode 1487632). [search] ([rate limits][m-rate])
- Account spending limit: at most 10 changes per day. [search] ([ad account][m-account])
- Create and edit calls: 100 per second per app and account. [search] ([rate limits][m-rate])
- Headers to read on every answer: `X-Business-Use-Case-Usage` (has `estimated_time_to_regain_access`), `X-Ad-Account-Usage`, `X-FB-Ads-Insights-Throttle`. [search] ([rate limits][m-rate])
- Error classes: 17 and 613 rate; 190 sign-in; 1885650 or 1487506 budget too low; the `is_transient` field marks a retry. [search] ([error codes][m-errors])
- Asynchronous batch requests are closed to new apps since 4 November 2026. Do not design on them. The size limit of a normal batch: not confirmed. [search] ([v27 announcement][m-v27])

### Test environments
- Only one sandbox ad account can be made. It takes production calls, needs no payment method, delivers nothing and shows made-up results. The source is from 2016. [search] ([sandbox][m-sandbox])
- `execution_options: ["validate_only"]` checks a change without making it. With `synchronous_ad_review` it also runs some policy checks. [search] ([ad set][m-adset])
- A real account with everything created as `PAUSED` is the more faithful test.

### Policy and spend guards
- **Special ad categories.** Every campaign must state `special_ad_categories`: `HOUSING`, `EMPLOYMENT`, `FINANCIAL_PRODUCTS_SERVICES`, `ISSUES_ELECTIONS_POLITICS` or `NONE`. [search] ([special categories][m-sac]) The newest SDK also lists `ONLINE_GAMBLING_AND_GAMING`. [read] ([SDK source][m-sdk])
- For housing, employment and finance: age fixed at 18 to 65+, no location exclusion, a radius of at least 15 miles (US and Canada), no zip targeting, no lookalikes, a short approved interest list. [search] ([special categories][m-sac])
- Since v26.0 these ad sets must also set `advantage_audience` to 0 or 1 explicitly. [search] ([v26 announcement][m-v26])
- Review results: `effective_status` (`PENDING_REVIEW`, `DISAPPROVED`, `WITH_ISSUES`), `ad_review_feedback`, `issues_info`. [read] ([SDK source][m-sdk])
- **Learning phase**: about 50 results per ad set per week. Changes to audience, creative or goal, and a pause, restart it. Budget and bid changes restart it when they are large; Meta gives no percentage as a rule. One Meta guide advises at most 20% more budget per day. [search] ([significant edits][m-edit], [budget guide][m-budget20])
- Safe default for our automation: one budget change per ad set per day, at most 20%, and no creative edits inside a running ad (add a new ad instead). This is our reading, not a Meta rule.
- **Hard guards:** `spend_cap` on the ad account stops all delivery when reached. It counts only spending after it is set; 0 means no cap. `spend_cap` on a campaign needs at least about $100. [search] ([ad account][m-account], [campaign][m-campaign]) Ad sets have `daily_spend_cap` and `lifetime_spend_cap`. [read] ([SDK source][m-sdk])
- Minimum daily budget: read `min_daily_budget` from the ad account instead of storing a number. [read] ([SDK source][m-sdk])

### Node libraries
- `facebook-nodejs-business-sdk` 27.0.1, 18 December 2026, official. npm licence field: `Platform License`. [read] ([npm][m-npm])
- The licence text allows use "in connection with the web services and APIs provided by Facebook" and ties use to the platform policy. That limits the field of use, so it is not an open-source licence, and it is not on our list. **Do not add it.** Its dependency `capi-param-builder-nodejs` has the same licence. [read] ([licence][m-licence])

---

## 2. TikTok

### API and version
- Name: TikTok API for Business (Marketing API). Current version: **v1.3**, in the path `/open_api/v1.3/`. [read] ([SDK][t-sdk]) [search] ([Marketing API][t-home])
- A fixed sunset rhythm: not confirmed. Changes arrive inside v1.3 through the "What's New" page. That page must be watched, because a stable version number does not mean stable behaviour. [search] ([What's New][t-new])

### Objects and what the API can change
- Hierarchy: Business Center, advertiser (ad account), campaign, ad group, ad. Beside them: pixels, event sets, audiences, identities.
- Create, update and status endpoints exist for all three levels. A second family, `/smart_plus/...`, does the same for Smart+ campaigns. [read] ([SDK][t-sdk])
- **From 1 January 2027** the ordinary create endpoints no longer accept old manual campaigns (except Search) for Sales, App Promotion and Lead Generation. Ad groups and ads under them cannot be created either. New work must use the **Upgraded Smart+** endpoints. [search] ([What's New][t-new])
- The older "Legacy Smart+" endpoints are also marked for removal. [search] ([Marketing API][t-home])

### Reporting
- Direct report: `GET /report/integrated/get/`. Async: `/report/task/create/`, `check`, `cancel`. [read] ([SDK][t-sdk])
- Default attribution: 7-day click, 1-day view. It is set per ad group and cannot be changed after publishing. [search] ([attribution settings][t-attr])
- Conversions count on the day of the ad contact, not the day of the sale. Past days therefore keep changing. [search] ([differences][t-discrepancy])
- Delay until final: not confirmed. Re-read at least the length of the click window.

### Lead forms
- Two ways: a webhook subscription that sends each lead, or a download task. [search] ([leads documentation][t-leads])
- The webhook sends the lead's data, in batches of up to 1,000. Failed deliveries are retried for 24 hours, so we must drop duplicates. Leads from before the subscription are not sent. [search] ([leads documentation][t-leads])
- Leads are kept **90 days**. [search] ([lead FAQ][t-lead-faq])
- Every lead has a `lead_id`. Keep it: CRM events need it later. The exact permission scope name: not confirmed.

### Server-side conversions
- Events API 2.0, one endpoint for web, app, offline and CRM events (`event_source` = `web`, `app`, `offline` or `crm`). [search] ([report events][t-events])
- Identifiers: the click id `ttclid`, customer data such as email and phone ("advanced matching"), IP address and user agent. CRM events need the `lead` object. [search] ([parameters][t-params])
- CRM events can only be custom events; offline events only standard ones. [search] ([parameters][t-params])
- Deduplication: same event source, event name and `event_id` within 48 hours keeps the first. Within 5 minutes the data is merged. [search] ([deduplication][t-dedup])
- Maximum age of an event: not confirmed. Send events as they happen.

### Sign-in and tokens
- The advertiser approves our app and TikTok returns an `auth_code`: valid one hour, once. We exchange it for a long-term token. [search] ([long-term token][t-token])
- For **ad accounts** the token does not expire. It ends when the advertiser withdraws approval or we revoke it. [search] ([long-term token][t-token])
- Do not confuse this with **creator** tokens for TikTok accounts: 24 hours, with a one-year refresh token. [read] ([SDK][t-sdk])
- One token can cover many ad accounts. `return_advertiser_ids: false` avoids timeouts for very large users. [search] ([long-term token][t-token])

### Access and approval
- Register as a developer (about 3 business days). A company email address is needed; personal ones are refused. [search] ([register][t-register])
- Then create an app and choose permission scopes. Review takes 2 to 3 business days. [search] ([create an app][t-app])
- Since 20 March 2026 the scope "TikTok Accounts" needs an extra application form. [search] ([create an app][t-app])
- No fee was found.

### Limits and errors
| App level | per second | per minute | per day |
| --- | --- | --- | --- |
| Basic (all new apps) | 10 | 600 | 864,000 |
| Advanced | 20 | 1,200 | 1,728,000 |
| Premium | 30 | 1,800 | 2,592,000 |
| Ultimate | 50 | 3,000 | 4,320,000 |

- These are for the **whole app**, shared by all tenants. Some endpoints are lower, for example `/ad/create/` at 5 per second on Basic. [search] ([rate limits][t-rate])
- Error `40100` means throttled. After a per-minute limit wait 5 minutes. The daily limit resets at 00:00 UTC. [search] ([rate limits][t-rate])
- Errors arrive as a `code` in the body. A full class list: not confirmed.

### Test environments
- Sandbox accounts were announced to end **by 1 December 2026**, so assume they are gone. TikTok says to create a test account in production. [search] ([sandbox][t-sandbox])
- Create campaigns and ad groups switched off, through `operation_status`. Its default is `ENABLE`, so leaving the field out can spend money. [read] ([SDK][t-sdk])

### Policy and spend guards
- US and Canada: housing, employment and credit ads must be declared (`special_industries`: `HOUSING`, `EMPLOYMENT`, `CREDIT`). The field is on the campaign. [read] ([SDK][t-sdk])
- The declaration forbids gender, zip code and lookalike targeting and targeting expansion, and age only as 18+. [search] ([restrictions][t-hec])
- Review: `/ad/review_info/` and `/adgroup/review_info/` give status, reason and suggested fix. Appeals have endpoints too. [search] ([API reference][t-ref])
- Minimum budgets: more than $50 per campaign, more than $20 per ad group and day. [search] ([budget][t-budget])
- **Learning phase**: about 50 conversions in a week. TikTok says not to change targeting, bid or budget before it ends. Its pages disagree on later steps: at most 30%, 40% or 50% per change, with waits from half a day to two days. Take the strictest: 30%, every two days. [search] ([budget tips][t-budget-tips], [auction guide][t-auction])
- **Hard guard:** campaign and ad group budgets act as upper limits. `/advertiser/update/` can also change an ad account's budget mode and budget, but TikTok describes this for Business Center ad accounts, with a Business Center permission. Whether an ordinary customer's own account can use it: not confirmed. [search] ([What's New][t-new], [BC finance][t-bc])
- TikTok's automated rules can be managed through `/optimizer/rule/...`, as a second safety net on the platform. [read] ([SDK][t-sdk])

### Node libraries
- `tiktok-business-api-sdk-official` 1.1.3, 27 February 2026, official. npm says `Unlicense`; the GitHub repository's licence file is MIT. Both are allowed. [read] ([npm][t-npm], [licence][t-licence])
- It is generated code with callbacks and Babel as a runtime dependency. The npm version (1.1.3) is behind the repository (1.2.1). A small client of our own is likely better.

---

## 3. LinkedIn

### API and version
- Name: LinkedIn Marketing APIs (Advertising, Lead Sync, Conversions). Versions are named by month and sent in the `LinkedIn-Version` header. [read] ([client source][l-npm])
- A new version comes monthly and lives **at least one year**. [search] ([versioning][l-version])
- Newest with a confirmed change entry: **202610** (October 2026), ending 15 October 2027. Documentation pages labelled 2026-11 also exist, so 202611 is very likely live. 202612: not confirmed. [search] ([recent changes][l-changes])
- Plan a version upgrade at least once a year.

### Objects and what the API can change
- Hierarchy: ad account, campaign group, campaign, creative. Beside them: conversion rules, lead forms, audiences.
- Campaigns can be created, changed, paused, archived and marked for deletion (`PAUSED`, `ARCHIVED`, `PENDING_DELETION`). [search] ([campaigns][l-campaigns])
- The connected person needs a role on the ad account: billing admin, account manager, campaign manager or creative manager. A viewer can only read. [search] ([account users][l-users])
- On the Development tier real ad accounts must be made in LinkedIn's Campaign Manager. [search] ([access][l-access])

### Reporting
- `adAnalytics`. Ask for fields by name; results have no pages and stop at 15,000 rows. [search] ([reporting][l-reporting])
- Daily figures go back 6 months; after that only months. Performance data is kept 10 years, audience breakdowns 2 years. [search] ([reporting][l-reporting])
- Audience breakdowns drop values under 3 events, so sums do not match totals. [search] ([reporting][l-reporting])
- Conversions can take up to 72 hours to show (24 to take in, 48 to report). Delay of clicks and spend: not confirmed. [search] ([conversions FAQ][l-conv-faq])
- Attribution: click window 30 days by default, up to 90, set on the conversion rule. [search] ([conversions schema][l-conv-schema])

### Lead forms
- Lead Sync API: `leadForms`, `leadFormResponses`, `leadNotifications`. The last is a webhook subscription, up to 1,500 of them. [search] ([lead sync][l-leads])
- Permission `r_marketing_leadgen_automation`. This is a separate product to apply for. [search] ([lead sync access][l-leads-access])
- The webhook must use HTTPS, pass LinkedIn's check, and is checked again about every two hours. Since 16 March 2026 only checked webhooks receive leads. Requests are signed in `X-LI-Signature`. Duplicates happen. [search] ([webhooks][l-hooks], [lead sync][l-leads])
- Leads are kept **365 days**. An older LinkedIn blog says 90; the current integration rules say 365. [search] ([requirements][l-leads-req])

### Server-side conversions
- `POST /rest/conversionEvents`, after creating a conversion rule and linking campaigns to it. Scopes `rw_conversions` and `r_ads`. [search] ([conversions API][l-conv])
- Identifiers: `SHA256_EMAIL`, `LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID`, Google advertising id, IP address, and names and company in `userInfo`. [search] ([conversions schema][l-conv-schema])
- That LinkedIn tracking id is the value of the `li_fat_id` click id. This link rests on general knowledge, not on a page seen here.
- `conversionHappenedAt` is in milliseconds. The FAQ implies up to 90 days back, but gives no clear rule. [search] ([conversions FAQ][l-conv-faq])
- `eventId` deduplicates. If the website tag sends the same one, only the tag's event counts. [search] ([use case][l-conv-use])
- Up to 5,000 events per batch, 600 requests per minute and 500,000 per day per member token. [search] ([conversions API][l-conv])

### Sign-in and tokens
- Three-legged OAuth 2, acting for a member. Access token: **60 days**. Refresh token: **365 days**, and using it does not extend it. The customer must sign in again every year. [search] ([refresh tokens][l-refresh])
- Refresh tokens are only for approved partners. Without that approval every customer signs in again every 60 days. [search] ([refresh tokens][l-refresh])
- The link belongs to a **person**. If that person leaves the customer's company or loses the role, it stops.
- Scopes: `rw_ads`, `r_ads`, `r_ads_reporting`. [search] ([FAQ][l-faq])

### Access and approval
- Apply per product in the Developer Portal. LinkedIn checks the verified company Page, legal name, website, business email and use case. Personal email is refused. [search] ([conversions access][l-conv-access])
- **Development tier** (everyone starts here): read any account, but **edit only 5 ad accounts**, and create one test account. [search] ([access][l-access])
- **Standard tier**: no limit on accounts. Needs a working product, a support ticket and a video that shows creating, editing or optimising campaigns. Requests for reporting alone are refused. LinkedIn may say no even when all is met. [search] ([access][l-access], [tiers][l-tiers])
- For us this is the gate: without Standard tier we can manage at most 5 customers.
- Time needed for the review: not confirmed. No fee was found.

### Limits and errors
- Daily limits per app and per member, reset at midnight UTC. LinkedIn does **not publish** the numbers. The Developer Portal shows them per endpoint after a first call. [search] ([rate limits][l-rate])
- Reporting: at most 45 million metric values per 5 minutes. [search] ([reporting][l-reporting])
- 429 means a limit. An email comes at 75% of the app's daily quota. [search] ([rate limits][l-rate])

### Test environments
- Test ad accounts are made only through the API with `test: true`, fixed at creation. Test campaigns need no payment data and cost nothing. [search] ([ad accounts][l-accounts])

### Policy and spend guards
- **Since 15 December 2026** a campaign aimed at the EU without the `politicalIntent` statement is refused (error 400). Our screen must ask for it. [search] ([recent changes][l-changes])
- Housing, employment, education and credit: the advertiser must certify in Campaign Manager before age or gender targeting becomes available. How the API reports this: not confirmed. [search] ([LinkedIn help][l-hec])
- `servingStatuses` on a campaign says why it does not run. Exact list of rejection reasons: not confirmed. [search] ([campaigns][l-campaigns])
- Minimum daily budget: ask the Ad Budget Pricing endpoint. The example shows $10. [search] ([budget pricing][l-pricing])
- Learning phase rules: not confirmed.
- **Hard guard:** `totalBudget` on the **campaign group** limits all campaigns in it (not with the `DYNAMIC` strategy, where it is shared instead). It needs an end date. The strictest of account, group and campaign wins. [search] ([campaign groups][l-groups])
- On a single campaign `totalBudget` is deprecated unless lifetime pacing is used. An API field for an account-wide limit: not confirmed. [search] ([campaigns][l-campaigns])

### Node libraries
- `linkedin-api-client` 0.3.0, 7 February 2023, official. The licence is LinkedIn's own agreement: use only under an API contract, no changing or passing on. **Not allowed for us.** [read] ([licence][l-licence], [npm][l-npm])
- No maintained general ads client with an allowed licence was found.

---

## 4. Pinterest

### API and version
- Name: Pinterest API v5. The path stays `/v5`; the specification counts up in small steps. The public OpenAPI file is 5.32.0 (19 November 2026). [read] ([OpenAPI][p-openapi]) The documentation site shows 5.34.0. [search] ([API reference][p-ref])
- Fixed sunset rhythm: not confirmed. The changelog announces breaking changes. [search] ([changelog][p-changelog])

### Objects and what the API can change
- Hierarchy: ad account, campaign, ad group, ad. An ad always promotes an existing Pin (`pin_id`), so we must be able to create Pins too (`pins:write`, `boards:write`). [read] ([OpenAPI][p-openapi])
- Create and update for campaigns, ad groups and ads, many per call. Statuses: `ACTIVE`, `PAUSED`, `ARCHIVED`, `DRAFT`, `DELETED_DRAFT`. A running campaign is archived, not deleted. [read] ([OpenAPI][p-openapi])
- Objectives are changing: `WEB_CONVERSION` and `CATALOG_SALES` become `SALES` and `LEADS`. The old ones stay until **1 February 2027**. [read] ([OpenAPI][p-openapi])
- Some endpoints and fields are closed beta. The file marks each one. [read] ([OpenAPI][p-openapi])

### Reporting
- Direct analytics per level: up to 90 days back; hourly up to 8 days back, 3 days per call. [read] ([OpenAPI][p-openapi])
- Async reports (`/reports`): up to 914 days back, 186 days per report. The download link works 5 minutes, the report 1 hour. [read] ([OpenAPI][p-openapi])
- Attribution is chosen per call: click 30 days, view 1 day by default. The engagement window no longer returns new data. Conversions count on the day of the ad action unless asked otherwise. [read] ([OpenAPI][p-openapi])
- Delay until final: not confirmed.

### Lead forms
- Webhook subscription per ad account or per form. Data is encrypted with AES-256-GCM; the subscription returns the key. An export job is the other way. [read] ([OpenAPI][p-openapi])
- **Beta:** the ad account must be let in by the Pinterest account team. Most small businesses have no such contact. [read] ([OpenAPI][p-openapi]) [search] ([lead ads][p-leads])
- Leads are deleted after **30 days** and cannot be recovered. [search] ([Pinterest help][p-leads-help])
- Subscribing needs the owner or an admin of the ad account. [read] ([OpenAPI][p-openapi])

### Server-side conversions
- `POST /ad_accounts/{id}/events`, for web, app and offline. [read] ([OpenAPI][p-openapi])
- Identifiers: hashed email, hashed device ids, or IP plus user agent (at least one of these). Also hashed phone, `external_id`, and the click id from `epik`. The click id alone is not enough. [read] ([OpenAPI][p-openapi])
- Deduplication by `event_id`; first kept, 48 hours. Offline events are **never** deduplicated, so we must not send one twice. [read] ([OpenAPI][p-openapi]) [search] ([best practice][p-capi-best])
- Maximum age of an event: not confirmed. Pinterest asks for less than one hour. [search] ([best practice][p-capi-best])
- 5,000 calls per minute per ad account. [read] ([OpenAPI][p-openapi])

### Sign-in and tokens
- OAuth 2 with scopes such as `ads:read` and `ads:write`. [read] ([OpenAPI][p-openapi])
- Access token 30 days. Refresh token **60 days**, renewed on each use, without an end limit. If nobody refreshes for 60 days, the customer must sign in again. [search] ([authentication][p-auth])
- So a scheduled job must refresh every connection, also for customers who do not use it.
- Apps made before 25 September 2025 must send `continuous_refresh=true`. [read] ([OpenAPI][p-openapi])
- `/oauth/conversion_token` makes a long-lived token for conversions only. [read] ([OpenAPI][p-openapi])

### Access and approval
- **Trial** first: 1,000 requests per day in total. **Standard** for production, after a video that shows the full OAuth sign-in and one action. [search] ([access tiers][p-tiers], [rate limits][p-rate])
- Review time: not confirmed. No fee was found.

### Limits and errors
| Group | Trial | Standard |
| --- | --- | --- |
| `ads_read` | 1,000 per day | 1,000 per minute |
| `ads_write` | 300 per day | 400 per minute |

- Standard limits count per user and app; Trial limits count for the whole app. [search] ([rate limits][p-rate])
- 401 sign-in, 403 missing role or scope, 429 rate. [read] ([OpenAPI][p-openapi])
- Calls with many items answer per item, so one can fail while others pass. [read] ([OpenAPI][p-openapi])

### Test environments
- Sandbox at `api-sandbox.pinterest.com/v5`, open to Trial and Standard. The OpenAPI file marks which endpoints work there (`x-sandbox`). Async reports and sending conversions do not. [read] ([OpenAPI][p-openapi]) [search] ([sandbox][p-sandbox])

### Policy and spend guards
- Review: each ad has `review_status`, and `rejected_reasons` from a fixed list. [read] ([OpenAPI][p-openapi])
- Housing, employment and credit rules in the API: not confirmed. The words "housing" and "employment" do not appear in the OpenAPI file. [read] ([OpenAPI][p-openapi])
- **Learning phase**: about two weeks. Pinterest says not to change ads or budgets, nor to pause ads, until the label is gone; later 20 to 30% per step. [search] ([bids][p-bid], [Performance+][p-perf])
- **Hard guard:** `lifetime_spend_cap` or `daily_spend_cap` on the campaign, not both. Only for campaigns with a campaign budget; otherwise the ad group budget is the limit. No account-wide limit is in the ad account object. [read] ([OpenAPI][p-openapi])
- Amounts are in millionths of the currency unit. [read] ([OpenAPI][p-openapi])

### Node libraries
- No official Node package was found. Pinterest's own SDK is for Python (Apache-2.0). [read] ([Python SDK][p-py])
- The official OpenAPI file is MIT. TypeScript types can be generated from it. This is the best start of all seven platforms. [read] ([OpenAPI][p-openapi])

---

## 5. Snapchat

### API and version
- Name: Snapchat Marketing API (Ads API and Conversions API). Path version `/v1`. [search] ([quick start][s-quick])
- No sunset rhythm was found. Changes are dated in the changelog, and some arrive on fixed days. [search] ([changelog][s-changelog])

### Objects and what the API can change
- Hierarchy: organization, ad account, campaign, ad squad (their ad group), ad, creative, media. [search] ([introduction][s-intro])
- Campaigns, ad squads and ads can be created and updated, many per request. [search] ([campaigns][s-campaigns], [ad squads][s-squads])
- Exact delete rules: not confirmed.

### Reporting
- `stats` by hour, day or total, for each level. Updated about every 15 minutes. [search] ([measurement][s-measure])
- The answer has `finalized_data_end_time`: figures before it are final. Snap is the only one of the seven where such a field was found. [search] ([measurement][s-measure])
- Attribution is chosen per request: `swipe_up_attribution_window` and `view_attribution_window`. Example: 28 days and 7 days. The defaults: not confirmed. [search] ([measurement][s-measure])
- Too large a direct request gives error E9001. Then use an async report (CSV or Excel), kept 7 days. [search] ([measurement][s-measure], [changelog][s-changelog])

### Lead forms
- Webhook per lead form, one per form, in real time, signed with an HMAC secret. [search] ([lead generation][s-leads])
- Or an async lead report. [search] ([measurement][s-measure])
- Retention: **the sources disagree**. The developer pages say 30 days, the privacy FAQ says 90. Plan for 30. [search] ([measurement][s-measure], [privacy FAQ][s-privacy])

### Server-side conversions
- Conversions API with web and offline events. App events: not confirmed. [search] ([introduction][s-capi], [offline events][s-offline])
- `event_time` at most **7 days** old. [search] ([parameters][s-params])
- Deduplication by `event_id` or `transaction_id` within 48 hours. One older page says 30 days for purchases. [search] ([deduplication][s-dedup], [offline events][s-offline])
- Hashed email and phone and Snap's click id are the usual keys. The exact name of the click id field (`sc_click_id`): not confirmed.
- A long-lived token for conversions does not expire. Snap advises up to 1,000 requests per second with it. [search] ([using the API][s-using])

### Sign-in and tokens
- OAuth 2 with one scope, `snapchat-marketing-api`. No finer scopes were found. [search] ([authentication][s-auth])
- Access token **60 minutes**. Refresh token does not expire; it stops when the person loses access. [search] ([authentication][s-auth])
- The token has exactly the rights of the person who approved.

### Access and approval
- An organization admin accepts the terms in Ads Manager and creates the OAuth app. No review step was found. [search] ([access][s-access])
- Whether one app may serve thousands of unrelated advertisers without a talk with Snap: not confirmed. Ask before launch.
- No fee was found.

### Limits and errors
- About **20 requests per second for the whole app**, 10 per token. With thousands of tenants this is the tightest shared limit found. Spread the work and use async reports. [search] ([rate limits][s-rate])
- 429 rate, 401 expired token. Batch answers carry `sub_request_status` per item; upper and lower case vary. [search] ([errors][s-errors], [ads][s-ads])

### Test environments
- An ad account with `test` set can never serve live ads. [search] ([ad accounts][s-accounts])

### Policy and spend guards
- Housing, credit and employment: set `regulations` on the ad account and then on the campaign. On the account it **cannot be undone**. Age, gender and postal code targeting lead to rejection. [search] ([ad accounts][s-accounts], [Snap help][s-hec])
- Review: `review_status` (`PENDING`, `APPROVED`, `REJECTED`) and `review_status_reasons`. [search] ([ads][s-ads])
- Minimums: campaign $20 per day, ad squad 5 currency units per day. [search] ([campaigns][s-campaigns], [ad squads][s-squads])
- **Learning phase**: 30 to 50 conversions, about 1 to 7 days. Snap advises no changes in the first 4 days. [search] ([learning phase][s-learn], [FAQ][s-perf-faq])
- **Hard guard:** campaign lifetime spend cap. It can be lowered only to 1.1 times the amount already spent. [search] ([campaigns][s-campaigns])
- The ad account also has `lifetime_spend_cap_micro`, but it can be changed **only for accounts billed by insertion order**. A small business paying by card cannot use it. [search] ([ad accounts][s-accounts])

### Node libraries
- No official Node package was found. `node-snapchat-marketing` (ISC, unofficial) is from 2019. `@openpromo/snapchat` 0.13.0 (MIT, unofficial) first appeared in August 2026. Neither is a safe base. [read] ([npm][s-npm])

---

## 6. X

### API and version
- Name: X Ads API. Newest version: **12**, since 27 October 2022. Version 11 is still listed without an end date. [read] ([versions][x-version])
- The written policy says six months of notice and two live versions. No new version has come since 2022. New products are added inside version 12. [read] ([versions][x-version])

### Objects and what the API can change
- Hierarchy: ads account, funding instrument, campaign, line item (their ad group), promoted post. [read] ([hierarchy][x-hier])
- Campaigns and line items can be created, updated, paused and deleted. Up to 40 per batch, and a batch passes or fails as a whole. [read] ([reference][x-ref])
- **Funding instruments cannot be created** through the API. The customer first adds a card at ads.x.com. [read] ([campaigns][x-campaigns])
- `entity_status` defaults to **`ACTIVE`**. Always send `PAUSED` or `DRAFT`. [read] ([reference][x-ref])
- Limits: 200 active campaigns per account, and paused ones count too. 100 line items per campaign. [read] ([hierarchy][x-hier])
- Promoted Trends are not available. [read] ([campaigns][x-campaigns])

### Reporting
- Direct: 7 days per call. Async: 90 days, or 45 with breakdowns, up to 100 jobs at once per account. By hour, day or total. [read] ([analytics][x-analytics])
- Figures are final after 24 hours, **except spend**, which settles within 3 days and can change for up to 14. [read] ([analytics][x-analytics])
- `active_entities` tells which items changed, so only those need reading. [read] ([analytics][x-analytics])
- Web attribution windows: click and view from 1 to 30 days; X suggests 30 and 1. [search] ([X help][x-attr])

### Lead forms
- The API creates native lead forms and puts them on cards. [read] ([lead generation][x-leads])
- Leads come only through an **export job** (JSON, CSV or XLSX) for one form and time window. The documentation has no webhook. We must poll. [read] ([lead generation][x-leads])
- Only an **account administrator** can export leads. A campaign manager's token is not enough. [read] ([lead generation][x-leads])
- An archived form cannot be exported. Export first, then archive. [read] ([lead generation][x-leads])
- Retention: not stated.

### Server-side conversions
- Conversion API for Web: `POST /12/measurement/conversions/:pixel_id`. The event is first created in X's Events Manager by hand. [read] ([web conversions][x-conv])
- Identifiers: `twclid`, hashed email or hashed phone, at least one. IP address and user agent only together with another. [read] ([web conversions][x-conv])
- Deduplication with the pixel by `conversion_id`. The time window: not stated. [read] ([web conversions][x-conv])
- Maximum age of an event, and events from physical stores: not stated.
- 60,000 events per account per 15 minutes. [read] ([web conversions][x-conv])

### Sign-in and tokens
- **New apps cannot use OAuth 1.0a.** It ends for all on **31 March 2027**. Use OAuth 2.0 with PKCE and the scopes `ads.read`, `ads.write`, `offline.access`. Many X guide pages and most libraries still show the old way. [read] ([requests][x-requests])
- Access token **2 hours**. Refresh token about 6 months, and **single-use**: each refresh returns a new one. [read] ([token exchange][x-exchange])
- So refreshes need a lock per connection, and the new token must be saved before it is used. A lost token means a new sign-in.
- X keeps one active grant per app and user. A second sign-in with the same app ends the first. Stated for X's own MCP server. [read] ([MCP][x-mcp])

### Access and approval
- Developer account, app, then the Ads API access form per app. Review up to 3 business days. [read] ([introduction][x-intro])
- Levels: Conversion Only, or Standard (all). After approval all user tokens must be made again. [read] ([step by step][x-steps])
- Price: X's API price page lists no Ads API price. That it is free is not confirmed. [read] ([pricing][x-pricing])

### Limits and errors
- Writes: 450 per minute. Direct analytics: 250 per 15 minutes. Core reads: 10,000 per 15 minutes per ad account. X does not raise limits. [read] ([rate limits][x-rate])
- Headers: `x-account-rate-limit-*` first; if missing, `x-rate-limit-*`. [read] ([rate limits][x-rate])
- Errors have a fixed text code. Retry: `OVER_CAPACITY`, `SERVICE_UNAVAILABLE` (503). Rate: `TOO_MANY_REQUESTS` (429). Sign-in: `UNAUTHORIZED_ACCESS` (401). No Ads access: `UNAUTHORIZED_CLIENT_APPLICATION` (403). [read] ([errors][x-errors])

### Test environments
- Full sandbox at `ads-api-sandbox.x.com`. It creates test accounts and test funding, and nothing is served. The most complete sandbox of the seven. [read] ([sandbox][x-sandbox])

### Policy and spend guards
- X forbids targeting by sensitive categories, with narrow US exceptions. Special API fields for housing, employment and credit: not confirmed. [search] ([X policy][x-policy])
- Review result: `approval_status` on promoted items. [read] ([reference][x-ref])
- Minimum budgets and learning phase: not confirmed.
- **Hard guard:** `total_budget_amount_local_micro` on campaign and line item, beside the daily one. It is optional, so our software must always send it. No account-wide limit was found. [read] ([reference][x-ref])

### Node libraries
- X lists official SDKs for Python and Ruby only. [read] ([tools][x-tools])
- For Node it lists the community package `twitter-ads` 0.2.1 (MIT), last released in 2017. `x-ads-sdk` 1.0.5 (MIT, unofficial) is from September 2025. Whether either supports OAuth 2.0 was not checked. [read] ([npm][x-npm])

---

## 7. Reddit

Reddit's API reference (`ads-api.reddit.com/docs`) could not be opened or searched. This section rests on Reddit's help pages and, where marked, on third parties. It is the weakest section.

### API and version
- Name: Reddit Ads API. Version **v3**. Based on current community clients and a connector issue, not on Reddit's page. ([connector issue][r-issue])
- v2 was closed on 30 September 2025, except for conversions, according to the same third-party issue. ([connector issue][r-issue])
- A third-party tracker lists an end of v3 on 30 September 2027. Not confirmed; check with Reddit. ([tracker][r-tracker])

### Objects and what the API can change
- Hierarchy: business, ad account, campaign, ad group, ad. [search] ([campaigns][r-campaigns])
- Creating and changing campaigns, ad groups and ads works in v3 according to several community clients. Reddit's own list: not confirmed. ([community client][r-mcp])
- One community client says new ad groups need a `conversion_pixel_id` since 13 July 2026. Not confirmed. ([community client][r-mcp])

### Reporting
- A `/reports` endpoint exists. ([connector note][r-airbyte])
- Impressions, clicks and spend appear within about 30 minutes. Conversions and billing take longer. [search] ([reporting][r-reporting])
- Default attribution: 28-day click, 1-day view. Click can be 1, 7 or 28 days. [search] ([attribution][r-attr])

### Lead forms
- Reddit's help page says its own lead forms are **no longer supported from "September 21st"**. The page gives no year. Lead campaigns then send people to the advertiser's website. [search] ([lead data][r-leads], [lead ads][r-leadads])
- **Do not build a lead fetcher for Reddit.** Use our own web forms and send the result back as a conversion.
- Old leads were deleted after 90 days and left only by download or Zapier. No API for leads was found. [search] ([lead data][r-leads])

### Server-side conversions
- Conversions API for web, app and offline events. Events must arrive within **7 days**. [search] ([conversions][r-capi])
- Identifiers: click id `rdt_cid`, email and others, hashed or plain. [search] ([match keys][r-match], [conversions][r-capi])
- Offline sales use the source `PHYSICAL_STORE` and must **not** carry the click id or device ids. [search] ([conversions][r-capi])
- Deduplication by conversion id and event name, only within the same channel. [search] ([conversions][r-capi])
- A separate conversion access token exists. [search] ([token][r-token])

### Sign-in and tokens
- OAuth 2. Ask for a **permanent** duration to get a refresh token; a temporary one ends after about an hour. [search] ([authenticate][r-auth])
- Scope names (`adsread`, `adsedit`, `adsconversions`): not confirmed. Life of the refresh token: not confirmed.

### Access and approval
- "Open to all developers." A verified business admin creates the app in the Developer Portal and accepts the terms. There is a separate partner programme. [search] ([about the API][r-about], [create an app][r-app])
- No fee was found.

### Limits and errors
- A connector's documentation cites 400 calls per minute for campaigns and ads, and 60 for reports, per endpoint group and per connected user. Not confirmed by Reddit. ([connector note][r-airbyte])
- Error classes: not confirmed.

### Test environments
- No sandbox was found. Create everything paused.

### Policy and spend guards
- Housing, employment and credit: no postal code, age, gender or lookalike targeting, and no custom audiences. The campaign must be marked at the start; it cannot be added later to a campaign plan. [search] ([targeting rules][r-target], [planner][r-planner])
- Minimum: $5 per day per ad group. Reddit advises $50. [search] ([cost][r-cost], [setup][r-campaigns])
- An ad group can overspend its budget by **up to 20%**. The budget type cannot be changed later. [search] ([setup][r-campaigns])
- Learning phase: not confirmed.
- **Hard guard:** an optional spend cap per campaign. That it can be set through the API: not confirmed. No account-wide limit was found. [search] ([setup][r-campaigns])

### Node libraries
- No official Node package was found. `@openpromo/reddit` 0.13.0 (MIT, unofficial) first appeared in August 2026: too young to rely on. [read] ([npm][r-npm])

---

## What this means for the design

1. **One HTTP client of our own per platform.** It avoids two forbidden licences and several dead packages. Pin the version in one place and warn before it ends.
2. **Send "paused" on every create call.** TikTok and X start items as active when the field is missing.
3. **Three layers of spend protection.** The platform's own cap where one exists, a total budget on every campaign, and our own hourly check that pauses everything when the tenant's limit is near. Reddit may pass a budget by 20%, and spend figures arrive late.
4. **A budget governor.** At most one budget change per ad set every two days, at most 20%, and none during learning. This follows the strictest advice found (Meta 20%, TikTok two days). An emergency pause is always allowed.
5. **A token keeper.** One scheduled job refreshes all connections, with a lock per connection. Pinterest dies after 60 idle days, X tokens are single-use, LinkedIn ends each year.
6. **Shared limits need a queue.** TikTok and Snapchat count per app, across all tenants. One busy tenant must not block the others.
7. **Store click ids from the first day** (`fbclid`, `ttclid`, `li_fat_id`, `epik`, `twclid`, `rdt_cid` and Snap's). They cannot be recovered later.
8. **Ask about housing, employment, credit and politics before the first campaign.** The answer changes the targeting, and on Snapchat it is permanent.
9. **Start the Meta and LinkedIn applications early.** Both want proof of a working product and are outside our control.

## Comparison

| Platform | Create campaigns | Reporting | Lead retrieval | Server-side conversions | Hard spend guard through the API | Access difficulty | Node library and licence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Meta | yes | yes, async; final after 28 days | webhook and polling; 90 days | web, offline, CRM stages; 7 days | **yes: account**, campaign (from about $100), ad set | application: review, verification, Tech Provider | official; Meta platform licence, **not allowed** |
| TikTok | yes; Upgraded Smart+ from 1 January 2027 | yes, async | webhook and download; 90 days | web, app, offline, CRM; age limit not confirmed | campaign and ad group budget; account only confirmed for Business Center | application, short: 2 to 3 days per step | official; Unlicense / MIT, allowed |
| LinkedIn | yes; 5 accounts until Standard tier | yes; no async found; conversions up to 72 hours | webhook and polling; 365 days | yes; likely 90 days | campaign group total budget; account not confirmed | application, hard: video, may be refused | official; LinkedIn licence, **not allowed** |
| Pinterest | yes, from Pins | yes, async up to 914 days back | webhook and export, **beta**; 30 days | web, app, offline; age limit not confirmed | campaign spend cap | application, light: video | none for Node; OpenAPI file is MIT |
| Snapchat | yes | yes, async; marks final data | webhook and report; 30 or 90 days | web, offline; 7 days | campaign cap; account cap **only for invoice billing** | easy: self-service | none official |
| X | yes; card must exist | yes, async; spend settles in 3 to 14 days | export only; administrator only | web, app; age limit not stated | campaign and line item total budget | application: form, about 3 days | none official for Node |
| Reddit | yes (third-party evidence) | yes; about 30 minutes delay | **none: lead forms stopped** | web, app, offline; 7 days | campaign spend cap; API use not confirmed | easy: verified business admin | none official |

No platform is "partner only" for campaign management. Pinterest lead forms come closest, because an account manager must open them.

## Open points to check before building

- TikTok, Pinterest, X: the maximum age of a conversion event.
- TikTok: whether a customer's own ad account accepts an account budget through `/advertiser/update/`.
- Snapchat: 30 or 90 days for leads, and permission for one app to serve many advertisers.
- LinkedIn: whether 202612 is live, the review time, and an account-wide limit.
- Reddit: everything marked as third party, read again in Reddit's own reference.
- X: whether the Ads API costs anything.

## Sources

The links above resolve to these pages (m = Meta, t = TikTok, l = LinkedIn, p = Pinterest, s = Snapchat, x = X, r = Reddit).

[m-v27]: https://developers.facebook.com/blog/post/2026/11/04/introducing-graph-api-v27-and-marketing-api-v27/
[m-v26]: https://developers.facebook.com/blog/post/2026/07/29/introducing-graph-api-v26-and-marketing-api-v26/
[m-v9]: https://developers.facebook.com/docs/graph-api/changelog/version9.0
[m-versions]: https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/versions.md
[m-versioning]: https://developers.facebook.com/docs/marketing-api/versions
[m-asc]: https://developers.facebook.com/blog/post/2026/02/13/asc-and-aac-deprecation-mapi-v25/
[m-adv]: https://developers.facebook.com/documentation/ads-commerce/marketing-api/advantage-campaigns
[m-ctwa]: https://developers.facebook.com/documentation/ads-commerce/marketing-api/ad-creative/messaging-ads/click-to-whatsapp
[m-insights]: https://developers.facebook.com/docs/marketing-api/insights/
[m-insights-bp]: https://developers.facebook.com/docs/marketing-api/insights/best-practices/
[m-actionstats]: https://developers.facebook.com/docs/marketing-api/reference/ads-action-stats/
[m-attr]: https://developers.facebook.com/blog/post/2025/10/16/ads-insights-api-metric-availability-updates/
[m-leads]: https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/retrieving
[m-leads-hook]: https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/quickstart/webhooks-integration
[m-leads-90]: https://www.facebook.com/business/help/734933888443065
[m-perms]: https://developers.facebook.com/documentation/development/permissions
[m-crm]: https://developers.facebook.com/documentation/ads-commerce/conversions-api/conversion-leads-integration
[m-crm-impl]: https://developers.facebook.com/documentation/ads-commerce/conversions-api/conversion-leads-integration/crm-integration/3-implementing-the-crm-integration
[m-capi]: https://developers.facebook.com/documentation/ads-commerce/conversions-api/using-the-api
[m-offline]: https://developers.facebook.com/documentation/ads-commerce/conversions-api/offline-events
[m-server-event]: https://developers.secure.facebook.com/documentation/ads-commerce/conversions-api/parameters/server-event
[m-flb]: https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business
[m-llt]: https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived
[m-sut]: https://developers.facebook.com/docs/business-management-apis/system-users/install-apps-and-generate-tokens
[m-debug]: https://developers.facebook.com/docs/facebook-login/access-tokens/debugging-and-error-handling
[m-auth]: https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization
[m-levels]: https://developers.facebook.com/docs/graph-api/overview/access-levels
[m-tech]: https://developers.facebook.com/documentation/business-messaging/messenger-platform/create-an-app
[m-rate]: https://developers.facebook.com/documentation/ads-commerce/marketing-api/overview/rate-limiting
[m-errors]: https://developers.facebook.com/docs/marketing-api/error-reference/
[m-account]: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account
[m-campaign]: https://developers.facebook.com/docs/graph-api/reference/adcampaigngroup/
[m-adset]: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign
[m-sandbox]: https://developers.facebook.com/ads/blog/post/v2/2016/10/19/sandbox-ad-accounts/
[m-sac]: https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category
[m-edit]: https://www.facebook.com/business/help/942374239243867
[m-budget20]: https://developers.secure.facebook.com/documentation/games/acquire/click-to-play-ads/budget
[m-sdk]: https://github.com/facebook/facebook-nodejs-business-sdk/tree/main/src/objects
[m-sdk-changelog]: https://github.com/facebook/facebook-nodejs-business-sdk/blob/main/CHANGELOG.md
[m-licence]: https://github.com/facebook/facebook-nodejs-business-sdk/blob/main/LICENSE
[m-npm]: https://www.npmjs.com/package/facebook-nodejs-business-sdk
[t-home]: https://business-api.tiktok.com/portal/docs/marketing-api/v1.3
[t-new]: https://business-api.tiktok.com/portal/docs/whats-new/v1.3
[t-ref]: https://business-api.tiktok.com/portal/docs/api-reference/v1.3
[t-token]: https://business-api.tiktok.com/portal/docs/obtain-a-long-term-access-token/v1.3
[t-register]: https://business-api.tiktok.com/portal/docs/register-as-a-developer/v1.3
[t-app]: https://business-api.tiktok.com/portal/docs/create-a-developer-app/v1.3
[t-rate]: https://business-api.tiktok.com/portal/docs/rate-limits/v1.3
[t-sandbox]: https://business-api.tiktok.com/portal/docs/sandbox-accounts/v1.3
[t-leads]: https://business-api.tiktok.com/gateway/docs/index?identify_key=c0138ffadd90a955c1f0670a56fe348d1d40680b3c89461e09f78ed26785164b&language=ENGLISH&doc_id=1739289524101122
[t-lead-faq]: https://ads.tiktok.com/help/article/lead-generation-faq?lang=en
[t-events]: https://business-api.tiktok.com/portal/docs/report-app-web-offline-or-crm-events/v1.3
[t-params]: https://business-api.tiktok.com/portal/docs/parameters/v1.3
[t-dedup]: https://business-api.tiktok.com/portal/docs/event-deduplication/v1.3
[t-attr]: https://ads.tiktok.com/help/article/attribution-settings-at-the-ad-group-level?lang=en
[t-discrepancy]: https://ads.tiktok.com/help/article/about-reporting-discrepancies-between-tiktok-ads-manager-and-mmps?lang=en
[t-hec]: https://ads.tiktok.com/help/article/list-of-targeting-restrictions-for-special-ad-categories
[t-budget]: https://ads.tiktok.com/help/article/budget
[t-budget-tips]: https://ads.tiktok.com/help/article/budget-best-practices
[t-auction]: https://ads.tiktok.com/business/library/Web_Auction_Best_Practices_Guide.pdf
[t-bc]: https://business-api.tiktok.com/portal/docs/finance/v1.3
[t-sdk]: https://github.com/tiktok/tiktok-business-api-sdk/tree/main/js_sdk/docs
[t-licence]: https://github.com/tiktok/tiktok-business-api-sdk/blob/main/LICENSE.md
[t-npm]: https://www.npmjs.com/package/tiktok-business-api-sdk-official
[l-version]: https://learn.microsoft.com/en-us/linkedin/marketing/versioning
[l-changes]: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/recent-changes
[l-campaigns]: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns
[l-groups]: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups
[l-accounts]: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts
[l-users]: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-account-users
[l-access]: https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access
[l-tiers]: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/marketing-tiers
[l-faq]: https://learn.microsoft.com/en-us/linkedin/marketing/lms-faq
[l-reporting]: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting
[l-pricing]: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing
[l-leads]: https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync
[l-leads-access]: https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/getting-access-leadsync
[l-leads-req]: https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/marketing-leads-integration-requirements
[l-hooks]: https://learn.microsoft.com/en-us/linkedin/shared/api-guide/webhook-validation
[l-conv]: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api
[l-conv-schema]: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api-schema
[l-conv-faq]: https://learn.microsoft.com/en-us/linkedin/marketing/conversions/conversions-faq
[l-conv-use]: https://learn.microsoft.com/en-us/linkedin/marketing/conversions/conversions-usecase
[l-conv-access]: https://learn.microsoft.com/en-us/linkedin/marketing/conversions/getting-access-conversions
[l-refresh]: https://learn.microsoft.com/en-us/linkedin/shared/authentication/programmatic-refresh-tokens
[l-rate]: https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/rate-limits
[l-hec]: https://www.linkedin.com/help/lms/answer/a416948
[l-licence]: https://github.com/linkedin-developers/linkedin-api-js-client/blob/master/LICENSE.md
[l-npm]: https://www.npmjs.com/package/linkedin-api-client
[p-openapi]: https://github.com/pinterest/api-description/blob/main/v5/openapi.yaml
[p-ref]: https://developers.pinterest.com/docs/api/v5/
[p-changelog]: https://developers.pinterest.com/docs/changelog/changelog/
[p-leads]: https://developers.pinterest.com/docs/work-with-ads/lead-ads/
[p-leads-help]: https://help.pinterest.com/en/business/article/lead-ads
[p-capi-best]: https://developers.pinterest.com/docs/conversions/best/
[p-auth]: https://developers.pinterest.com/docs/getting-started/set-up-authentication-and-authorization/
[p-tiers]: https://developers.pinterest.com/docs/key-concepts/access-tiers/
[p-rate]: https://developers.pinterest.com/docs/reference/rate-limits/
[p-sandbox]: https://developers.pinterest.com/docs/developer-tools/sandbox/
[p-bid]: https://help.pinterest.com/en/business/article/set-your-bid
[p-perf]: https://help.pinterest.com/en/business/article/pinterest-performance-plus
[p-py]: https://github.com/pinterest/pinterest-python-sdk
[s-intro]: https://developers.snap.com/marketing-api/Ads-API/introduction
[s-quick]: https://developers.snap.com/marketing-api/Ads-API/quick-start
[s-changelog]: https://developers.snap.com/marketing-api/Ads-API/changelog
[s-campaigns]: https://developers.snap.com/marketing-api/Ads-API/campaigns
[s-squads]: https://developers.snap.com/marketing-api/Ads-API/ad-squads
[s-ads]: https://developers.snap.com/marketing-api/Ads-API/ads
[s-accounts]: https://developers.snap.com/marketing-api/Ads-API/ad-accounts
[s-measure]: https://developers.snap.com/marketing-api/Ads-API/measurement
[s-leads]: https://developers.snap.com/marketing-api/Ads-API/lead-generation-ads
[s-privacy]: https://businesshelp.snapchat.com/articles/en_US/Knowledge/snap-privacy-faq
[s-capi]: https://developers.snap.com/marketing-api/Conversions-API/Introduction
[s-params]: https://developers.snap.com/marketing-api/Conversions-API/Parameters
[s-dedup]: https://developers.snap.com/marketing-api/Conversions-API/Deduplication
[s-offline]: https://developers.snap.com/marketing-api/Conversions-API/OfflineEvents
[s-using]: https://developers.snap.com/marketing-api/Conversions-API/UsingTheAPI
[s-auth]: https://developers.snap.com/marketing-api/Ads-API/authentication
[s-access]: https://businesshelp.snapchat.com/s/article/api-apply?language=en_US
[s-rate]: https://developers.snap.com/marketing-api/Ads-API/rate-limits
[s-errors]: https://developers.snap.com/marketing-api/Ads-API/errors
[s-hec]: https://businesshelp.snapchat.com/s/article/housing-employment-credit?language=en_US
[s-learn]: https://businesshelp.snapchat.com/s/article/exploration-phase?language=en_US
[s-perf-faq]: https://businesshelp.snapchat.com/s/article/ad-performance-faqs?language=en_US
[s-npm]: https://www.npmjs.com/package/@openpromo/snapchat
[x-intro]: https://docs.x.com/x-ads-api/introduction
[x-version]: https://docs.x.com/x-ads-api/fundamentals/versioning
[x-hier]: https://docs.x.com/x-ads-api/fundamentals/hierarchy-and-terminology
[x-ref]: https://docs.x.com/x-ads-api/campaign-management/reference
[x-campaigns]: https://docs.x.com/x-ads-api/campaign-management
[x-analytics]: https://docs.x.com/x-ads-api/analytics
[x-attr]: https://business.x.com/en/help/campaign-measurement-and-analytics/conversion-tracking-for-websites
[x-leads]: https://docs.x.com/x-ads-api/lead-generation
[x-conv]: https://docs.x.com/x-ads-api/measurement/web-conversions
[x-requests]: https://docs.x.com/x-ads-api/fundamentals/making-authenticated-requests
[x-exchange]: https://docs.x.com/fundamentals/authentication/oauth-2-0/oauth-1-0a-token-exchange
[x-mcp]: https://docs.x.com/x-ads-api/mcp
[x-steps]: https://docs.x.com/x-ads-api/getting-started/step-by-step-guide
[x-pricing]: https://docs.x.com/x-api/getting-started/pricing
[x-rate]: https://docs.x.com/x-ads-api/fundamentals/rate-limiting
[x-errors]: https://docs.x.com/x-ads-api/fundamentals/error-codes-and-responses
[x-sandbox]: https://docs.x.com/x-ads-api/fundamentals/sandbox
[x-policy]: https://business.x.com/en/help/ads-policies/campaign-considerations/targeting-of-sensitive-categories
[x-tools]: https://docs.x.com/x-ads-api/tools-and-libraries
[x-npm]: https://www.npmjs.com/package/twitter-ads
[r-issue]: https://github.com/estuary/connectors/issues/5753
[r-tracker]: https://github.com/Zumpo/platform-api-sunsets
[r-mcp]: https://github.com/mharnett/mcp-reddit-ads
[r-airbyte]: https://github.com/airbytehq/airbyte/pull/87683
[r-campaigns]: https://business.reddithelp.com/s/article/Set-up-a-Reddit-Ads-Campaign
[r-reporting]: https://business.reddithelp.com/s/article/Reddit-Ads-reporting
[r-attr]: https://business.reddithelp.com/s/article/Web-Attribution-Overview
[r-leads]: https://business.reddithelp.com/s/article/manage-lead-generation-data
[r-leadads]: https://business.reddithelp.com/s/article/about-lead-generation-ads
[r-capi]: https://business.reddithelp.com/s/article/Conversions-API
[r-match]: https://business.reddithelp.com/s/article/about-match-keys
[r-token]: https://business.reddithelp.com/s/article/conversion-access-token
[r-auth]: https://business.reddithelp.com/s/article/authenticate-your-developer-application
[r-about]: https://business.reddithelp.com/s/article/Reddit-Ads-API
[r-app]: https://business.reddithelp.com/s/article/Create-a-Reddit-Application
[r-target]: https://business.reddithelp.com/s/article/Reddit-Advertising-Policy-Targeting-Guidelines
[r-planner]: https://business.reddithelp.com/s/article/campaign-planner
[r-cost]: https://business.reddithelp.com/en/categories/billing-payment/how-much-do-reddit-ads-cost
[r-npm]: https://www.npmjs.com/package/@openpromo/reddit
