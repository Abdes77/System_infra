# Advertising APIs: search, local and marketplace platforms

Research of 21 December 2026 for the module that runs each tenant's paid advertising. It covers Google Ads, Microsoft Advertising, Yelp, Nextdoor, Amazon Ads, Apple Ads, and the Google Business Profile and Local Services APIs. Meta, TikTok, LinkedIn, Pinterest, Snapchat, X and Reddit are in another document.

## How far to trust each fact

This session's network blocked `developers.google.com`, `support.google.com`, `learn.microsoft.com`, and the Yelp, Nextdoor and Amazon documentation sites. So every fact carries a mark:

| Mark | Meaning |
| --- | --- |
| **[A]** | Read directly in the vendor's own source: Microsoft's documentation repository on GitHub, Apple's documentation site, Google's published API definition files (protos), or the package registry |
| **[B]** | The vendor's own page, but seen only as extracts through a web search. The page was not opened. Read it before you code against the detail |
| **[C]** | Third parties only (trade press, tool makers). Treat as a lead, not as a fact |
| **not confirmed** | Looked for and not found, or the sources disagree |

"Our reading" marks a conclusion of this document, not a vendor statement.

## Summary in plain language

- **Google Ads** can be automated almost fully for Search, Performance Max and Demand Gen. Ordinary video campaigns can only be read. New Smart campaigns can no longer be made. Access is by application and tied to one Google Cloud project.
- **Microsoft Advertising** is the easiest good platform. One developer token serves every advertiser. The old SOAP interface ends on 31 January 2027, so build on REST only. There is no official Node library.
- **Yelp** ads can be created and edited by API, but only by a contracted Yelp advertising partner.
- **Nextdoor** has a real ads API. Access is decided case by case and needs a signed agreement.
- **Amazon Ads** is open to tool makers through its partner network. It only matters for tenants who sell on Amazon.
- **Apple Ads** is new: since August 2026 one API covers the App Store and ads for local businesses on Apple Maps. The old API stops on 26 January 2027.
- **Google Business Profile** does not run ads. **Local Services Ads** are managed and read through the Google Ads API.

### What would surprise a designer

1. Google developer tokens are gone (sunset 9 September 2026). Access now belongs to the Google Cloud project that owns the OAuth client.
2. New Google integrations cannot upload offline conversions through the Google Ads API. They must use a second API, the Data Manager API, with its own OAuth scope and its own quota.
3. Google's developer policy of 31 August 2026 bans "programmatic proxies". A product that only passes Google Ads functions on to other businesses is not allowed. This needs a careful legal reading before we build (section 1.6).
4. Google Ads API access without a daily limit (Standard) needs a manual audit, and it switches on the Required Minimum Functionality rules.
5. Google now makes two API releases a month. Each major version still lives about one year, so we must move up at least once a year.
6. Google leads expire after 60 days. Fetch them early and keep them ourselves.
7. Google no longer says that budget or target changes restart learning. Many guides still say so.
8. Microsoft and Google both reject or lose conversions uploaded too soon after a goal is created (2 hours and 6 hours).
9. Refresh tokens can die for reasons we do not control on every platform. "Reconnect your account" must be a normal screen, not an error page.

### Suggested order (our reading)

Google Ads first, then Microsoft Advertising. Apply early for Yelp, Nextdoor and Amazon, because approval takes calendar time we cannot control. Apple Maps ads are worth a small trial for local tenants in the United States and Canada.

## 1. Google Ads API

### 1.1 Name, version and rhythm
- Newest version: **v26.3, released 9 December 2026**, a minor release with no breaking changes [B]: <https://developers.google.com/google-ads/api/docs/release-notes>. Google's own Python library confirms the v26.3 release [A]: <https://raw.githubusercontent.com/googleads/google-ads-python/main/ChangeLog>.
- Live major versions in December 2026: **v23, v24, v25, v26**. The definition files of all four are published and v27 is not [A]: <https://github.com/googleapis/googleapis/tree/master/google/ads/googleads>.
- Planned sunsets: v23 in February 2027, v24 in May 2027, v25 in August 2027, v26 in November 2027 [B]. Google calls these estimates. <https://developers.google.com/ads/blog/posts/2026/10/google-ads-api-release-and-sunset>
- Rhythm since v26: **two releases a month**, of which **four a year are major**. Minor releases only add things and end on the same date as their major version. A major version lives about one year [B, same page].
- v27 is planned for January 2027 and v28 for April 2027 [C; the v28 date is also in B].
- After sunset, every call to that version fails [B]: <https://developers.google.com/google-ads/api/docs/sunset-dates>
- Some changes hit every version at once ("unversioned changes"). Watch this page as well as the release notes [B]: <https://developers.google.com/google-ads/api/docs/deprecations>

### 1.2 Transport, objects and what can be managed
- Transport: gRPC, with REST offered for the same methods. The definition files map each method to a REST address such as `POST /v26/customers/{customer_id}:uploadClickConversions` [A]: <https://github.com/googleapis/googleapis/blob/master/google/ads/googleads/v26/services/conversion_upload_service.proto>
- Hierarchy: manager account, customer (the advertiser), campaign budget and campaign, ad group, ad and keyword (an "ad group criterion"). Bidding strategies, audiences and assets are separate objects that are linked in. Performance Max uses **asset groups** in place of ad groups and ads.
- Objects are made, changed and removed with "mutate" calls. Pause and resume are status changes on the campaign, ad group or ad.

| Campaign type | Through the API |
| --- | --- |
| Search | Create, change, pause, remove |
| Performance Max | Create, change, pause, remove. At least 1 and at most 100 asset groups per campaign. For non-retail campaigns, the asset group and its assets must be created together in one request [B]: <https://developers.google.com/google-ads/api/performance-max/asset-groups> |
| Demand Gen (includes YouTube video ads) | A named campaign type in v26 [A, `advertising_channel_type.proto`]. Creation and management are supported according to a developer analysis [C] and implied by Google's enforcement of a minimum budget on create and update [B, 1.9] |
| Video (`VIDEO`) | **Read only.** Creating, pausing and editing are refused; reports work [B, API forum]: <https://groups.google.com/g/adwords-api/c/tl6cfUEVB3g>. Use Demand Gen for new video ads |
| Smart campaigns | **No new ones since 23 September 2026.** Existing ones can still be updated and keep serving [B]: <https://developers.google.com/ads/blog/posts/2026/06/changes-to-support-for-smart-campaigns>. Google points to Performance Max |
| Local Services (standalone) | Read, change status, budget, bidding strategy, schedule, locations and service types. **Cannot be created or removed.** Ad groups and ads cannot be managed [B]: <https://developers.google.com/google-ads/api/docs/campaigns/local-service-campaigns> |
| Local Services inside Performance Max | Since v26 can be created with `local_services_enabled = true` [B, same page]. That flag cannot be changed later [A, `campaign.proto`] |

- **Call-only ads** cannot be created since January 2026 and stop serving in February 2027. Use responsive search ads with **call assets** [B]: <https://developers.google.com/ads/blog/posts/2025/10/upgrade-your-call-only-ads-to>
- **Lead form assets** are assets. The advertiser's webhook address and secret are fields of the asset, so our app can fill them in [A, `WebhookDelivery` in `asset_types.proto`]: <https://github.com/googleapis/googleapis/blob/master/google/ads/googleads/v26/common/asset_types.proto>

### 1.3 Reporting
- Query language: GAQL, a SQL-like language. Two methods: `Search` (pages) and `SearchStream` (one stream) [A, `google_ads_service.proto`].
- Metrics include impressions, clicks, cost (in millionths of the account's currency), conversions and conversion value. Query each client account on its own; a manager account returns no metrics [B, API forum].
- Rows with zero impressions disappear when the query is split by date or another segment [B, API forum]: <https://groups.google.com/g/adwords-api/c/nIs4ufgBnHI>
- Time grain: hour, day, week, month, quarter, year.
- **Keeping time (new since 1 June 2026):** hourly, daily and weekly data for 37 months; monthly, quarterly and yearly data for 11 years [B]: <https://developers.google.com/ads/blog/posts/2026/05/new-data-retention-policy-for-google>
- Delay: conversions about 3 hours with last-click attribution and 15 hours with other models. Impression-share figures update daily. For clicks and cost, one Google page says 1 hour and an older one says under 3 hours [B]: <https://support.google.com/google-ads/answer/2544985>
- Conversion window: 1 to 90 days after the click, 30 days by default [B]: <https://support.google.com/google-ads/answer/3123169>. So recent days keep changing. Re-read at least the last 30 days, or the tenant's own window if longer (our reading).

### 1.4 Lead forms
- **Polling:** read `lead_form_submission_data` with GAQL. The API gives up to **60 days** of leads, in near real time [B]: <https://support.google.com/google-ads/answer/12080108>
- Fields: id, asset, campaign, ad group, ad, `gclid`, submission time, the standard answers and the custom questions and answers [A]: <https://github.com/googleapis/googleapis/blob/master/google/ads/googleads/v26/resources/lead_form_submission_data.proto>
- Standard answer types include name, email, phone, street address, city, region, postcode, country, company, job title, work email and work phone [A, `lead_form_field_user_input_type.proto`].
- **Webhook:** Google sends JSON with `lead_id`, `user_column_data`, `campaign_id`, `gcl_id`, `google_key` and more. Check `google_key`, remove doubles by `lead_id`, ignore unknown fields. A 4XX answer is not retried [B]: <https://developers.google.com/google-ads/webhook/docs/implementation>. Whether and how long 5XX answers are retried: not confirmed.
- Our reading: use the webhook for speed and a poll every few hours as the safety net.

### 1.5 Offline conversions

**The path changed in 2026.** Since **15 June 2026** the Google Ads API accepts no new users for offline conversion imports, enhanced conversions for leads included. An integration with no uploads between 17 December 2025 and 15 June 2026 gets `CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE` [B]: <https://developers.google.com/ads/blog/posts/2026/05/changes-to-offline-click-conversion> and <https://developers.google.com/google-ads/api/docs/deprecations>. The same page restricts Customer Match uploads since 1 April 2026.

We are a new integration, so we use the **Data Manager API**:

| Point | Fact |
| --- | --- |
| Method | `IngestEvents` (`events:ingest`), version v1 [A, package definition files; B]: <https://developers.google.com/data-manager/api/devguides/events/send-events> |
| Target | A Google Ads conversion action of type `UPLOAD_CLICKS` [B, same page] |
| Matching | `gclid`, `gbraid`, `wbraid`, or user data [A, `event.proto` in `@google-ads/datamanager` 1.7.1] |
| Consent | `ad_user_data` and `ad_personalization`, each granted or denied, for the EU Digital Markets Act. The fields are formally optional [A, `consent.proto`]. The exact EEA rule: not confirmed. Our reading: store and send both every time |
| Order id | `transaction_id` is optional for offline conversions [B]. Send it anyway to avoid doubles |
| Size limits | 2,000 events per request, 10 user identifiers per event [B]: <https://developers.google.com/data-manager/api/devguides/limits> |
| Rate limits | 100,000 requests a day and 300 a minute per Cloud project [B, same page; older page versions split the figure by service] |
| Bad data | One guide says one bad event rejects the whole request [C]. `validate_only` exists for testing [A] |
| OAuth scope | `https://www.googleapis.com/auth/datamanager`, separate from the ads scope [A, `ingestion_service.proto`] |

Time limits that Google documents for click uploads:

- Google keeps a click id for **90 days** [B]: <https://support.google.com/google-ads/answer/13321563>
- A conversion action that was just made, and a click less than **6 hours** old, are refused with "try again in 6 hours" [A, `conversion_upload_error.proto`]. This is written for the Google Ads API. That the Data Manager API behaves the same: not confirmed.
- The often quoted 63-day limit for enhanced conversions for leads: not confirmed.

### 1.6 Auth and account model
- OAuth 2, authorization code flow with offline access. Scope: `https://www.googleapis.com/auth/adwords` [A, service definition files].
- Refresh tokens die when: the user revokes access; they are unused for **six months**; the same Google account has more than **100** live tokens for one client id (the oldest dies silently); or the consent screen is still in "Testing", where they die after **7 days** [B]: <https://developers.google.com/identity/protocols/oauth2>. Access tokens last about one hour (general knowledge, not checked here).
- Two ways to reach a tenant's account [B]: <https://developers.google.com/google-ads/api/docs/oauth/access-model>
  1. **The user grants OAuth.** We act with that person's rights. `ListAccessibleCustomers` returns only the accounts they reach directly. For accounts below a manager, send the manager's id in `login-customer-id`.
  2. **Manager account link.** Our manager account (MCC) invites the tenant's account and the tenant accepts. We then use our own credentials. It survives when an employee leaves.
- Recommendation: start with option 1, because it is one click and matches "connect your account". Offer option 2 later for tenants who want a link that does not depend on one person.
- **One app for thousands of advertisers:** one Cloud project, one production OAuth client, one access level on that project. Tenants do not need their own. This follows from the access-level rules [B], but see the proxy rule below.
- **The proxy rule.** The Google Ads Developer Policies define a "programmatic proxy" as a service that wraps or re-exposes Google Ads programmatic functions as a layer in between. Hosted interfaces, secondary APIs and MCP servers are named as examples. Shared proxies that route automated requests for several independent businesses are barred. A company's own automated use of the API is not restricted [B]: <https://support.google.com/adspolicy/answer/6169371>. The date (31 August 2026) and the "own Cloud project per integration" rule are reported by the trade press [C]: <https://ppc.land/google-bans-programmatic-proxies-from-ads-api-access/>
- Our reading: a full product with its own screens, decisions and reports is a classic third-party tool and not a mere proxy. But the wording is broad and could be read against us. Never expose raw Google Ads calls to tenants, their scripts or their AI agents. **Before building, someone must read the full policy text and, if in doubt, ask Google's API compliance team in writing.**

### 1.7 Access and approval
- **Developer tokens were sunset on 9 September 2026.** Access levels moved to Google Cloud projects [B]: <https://developers.google.com/google-ads/api/docs/api-policy/developer-token>. The v26 error lists mark the token errors as deprecated and add `CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION` [A, `authorization_error.proto`].

| Level | Accounts | Operations a day | How to get it |
| --- | --- | --- | --- |
| Test | Test accounts only | 15,000 | Default |
| Explorer | Test and real | 2,880 on real accounts, 15,000 on test accounts | Automatic. No account creation, user management or keyword planning |
| Basic | Test and real | 15,000 | Application after brand verification |
| Standard | Test and real | No daily limit for most services | Application with a manual audit, about 10 business days |

Source of the table [B]: <https://developers.google.com/google-ads/api/docs/api-policy/access-levels>. **Brand verification** of the Cloud project is required before applying for Basic [B]: <https://developers.google.com/google-ads/api/docs/api-policy/brand-verification>. That it is also required for Standard is reported by third parties only [C]. Apply on the "Google Ads API Overview" page of the Cloud Console [C; the address is also in the v26 error texts, A]. Whether the ads scope also needs Google's sensitive-scope review was not confirmed; plan for it (privacy policy, home page, demo video).

- Our arithmetic: 15,000 operations a day across 3,000 tenants is 5 each. Basic is enough for a pilot, not for the full product.
- **Required Minimum Functionality (RMF)** applies only at **Standard** level. A "full-service" tool must offer all required creation and management features and show all required reports with their columns. A tool for only one campaign type, such as Performance Max, needs only what fits that type. Google decides which kind we are [B]: <https://developers.google.com/google-ads/api/docs/api-policy/rmf>. The complete list of items could not be read; only "C.10 Create campaign: required" was seen. **Read the list before the campaign screens are designed.**
- After an audit finds gaps there are 30 days to fix them. Then fees of 1,000 to 25,000 US dollars per billing period, at most 50,000 per review cycle, and possibly a lower access level [B]: <https://developers.google.com/google-ads/api/docs/api-policy/non-compliance-fee>
- Using the API is free at every level [B, access levels page].
- **Rules for selling to advertisers** (third-party policy) [B]: <https://support.google.com/adspolicy/answer/16489093>
  - When we show Google cost, show the exact amount Google charged, without our fee.
  - If we charge a fee on top, say so in writing before the first sale and on invoices.
  - Give customers easy access to their cost and performance figures.
- Rules on mixing Google data with other platforms' data: not confirmed. Our reading: always label Google figures as Google's.

### 1.8 Quotas and errors
- 10,000 operations per mutate request (`TOO_MANY_MUTATE_OPERATIONS`). A report query counts as one operation; each changed object counts as one [B]: <https://developers.google.com/google-ads/api/docs/best-practices/quotas>
- Requests per second are limited, and Google publishes no fixed number that we could find.

| Class | Error | What to do |
| --- | --- | --- |
| Too fast | `RESOURCE_TEMPORARILY_EXHAUSTED` | Wait longer each time, with a random part [B] |
| Day quota used up | `RESOURCE_EXHAUSTED` | Stop until the quota returns. Do not hammer |
| Too heavy a query | `EXCESSIVE_SHORT_TERM_QUERY_RESOURCE_CONSUMPTION` and its long-term twin | Make the query smaller, slow down |
| Login lost | `OAUTH_TOKEN_REVOKED`, `OAUTH_TOKEN_EXPIRED`, `TWO_STEP_VERIFICATION_NOT_ENROLLED` | Ask the tenant to reconnect |
| No rights | `USER_PERMISSION_DENIED`, `CUSTOMER_NOT_ENABLED`, `ACTION_NOT_PERMITTED_FOR_SUSPENDED_ACCOUNT` | Tell the tenant; do not retry |
| Our app | `CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION`, `MISSING_TOS`, `PROJECT_DISABLED` | Alert staff at once |
| Policy | `PolicyFindingError` | Show the topic; change the text |

Error names are from the v26 definition files [A]: <https://github.com/googleapis/googleapis/tree/master/google/ads/googleads/v26/errors>

### 1.9 Test accounts
- Test accounts never serve ads and never cost money. Their metrics are empty. Up to 50 test accounts per test manager. Unused ones are deleted after a year [B]: <https://developers.google.com/google-ads/api/docs/best-practices/test-accounts>
- So reports and optimisation rules need recorded sample data, or a small real account.
- `validate_only` checks a request without carrying it out [A].
- On a real account, a campaign created as paused does not spend.

### 1.10 Policy, budgets and learning
- Each ad has a policy summary with a review status, an approval status and a list of policy topics. Approval is `APPROVED`, `APPROVED_LIMITED`, `AREA_OF_INTEREST_ONLY` or `DISAPPROVED` [A, `policy_approval_status.proto`; B]: <https://developers.google.com/google-ads/api/reference/rpc/v26/AdGroupAdPolicySummary>. No push message was found, so poll it.
- **Advertiser verification:** if the tenant misses the deadline, the account is paused and the deadline cannot be extended. Review takes up to 5 business days [B]: <https://support.google.com/adspolicy/answer/15588490>. The API has an `IdentityVerificationService` to start and read verification [A]. Show the deadline early.
- Restricted categories (health, finance, housing, jobs, credit) have extra rules; the exact texts were not read.
- **Minimum budget:** Demand Gen needs at least 5 US dollars a day or the local equal since 1 April 2026 [B]: <https://developers.google.com/ads/blog/posts/2026/02/minimum-budget-requirement-for-demand>. The error is `BUDGET_BELOW_PER_DAY_MINIMUM`; the minimum per currency is a readable field, `demand_gen_info.minimum_budget_per_day_micros` [A]. No general minimum for Search was found.
- **Learning:** the status now lasts at most **7 days**. Changes to budget, target, creative or targeting **do not** trigger it, and take effect in the next auction. Results settle within one to two conversion cycles [B]: <https://support.google.com/google-ads/answer/13020501>. The API still lists older states such as `LEARNING_BUDGET_CHANGE` [A], so read the status and do not assume.
- Our reading: the danger is not "learning" any more but judging too early. Change a target at most once per conversion cycle. For most tenants that means every one to two weeks. An emergency pause or spending cap may act at any time.

### 1.11 Node libraries
| Package | Licence | Last release | Official |
| --- | --- | --- | --- |
| `google-ads-api` (Opteo) | MIT | 26.1.0, 9 Nov 2026 | No. Its README calls itself unofficial. Needs Node 22.12 |
| `google-ads-node` (Opteo) | MIT | 26.1.0, 9 Nov 2026 | No. The lower layer of the one above |
| `@google-ads/datamanager` | Apache-2.0 | 1.7.1, 17 Dec 2026 | **Yes**, Google. For offline conversions |
| `google-auth-library` | Apache-2.0 | 11.4.1, 14 Dec 2026 | **Yes**, Google. For OAuth |

All from the npm registry [A]: <https://registry.npmjs.org/google-ads-api>, <https://registry.npmjs.org/@google-ads%2fdatamanager>. No official Google Ads library for Node was found on npm. Opteo's packages are current to v26.1, while Google is at v26.3.

## 2. Microsoft Advertising API (Bing Ads)

Microsoft's documentation source is public, so most of this section was read directly. Base address: <https://github.com/MicrosoftDocs/Advertising/tree/main/advertising/bingads-13>.

### 2.1 Name, version and rhythm
- "Bing Ads API", **version 13**, the only version in the documentation. Changes ship inside it, about monthly. Newest interface revision: **2026-11-09** [A]: <https://learn.microsoft.com/en-us/advertising/guides/release-notes?view=bingads-13>
- **SOAP is fully deprecated on 31 January 2027.** Until then it still gets new features [A]: <https://learn.microsoft.com/en-us/advertising/guides/migrate-to-rest?view=bingads-13>. Use REST from the first line.

### 2.2 Transport, objects and what can be managed
- REST with JSON. Separate services: Campaign Management, Bulk, Reporting, Customer Management, Customer Billing, Ad Insight.
- Hierarchy: customer (also called manager account), account, campaign, ad group, ad and keyword. Performance Max uses asset groups. Extensions carry phone numbers, locations and links.
- Campaign types: Search, Shopping, Audience (also video), Hotel, Performance Max, App, and the new Objective Based. Dynamic Search Ads is no longer a type of its own [A]: <https://learn.microsoft.com/en-us/advertising/campaign-management-service/campaigntype?view=bingads-13>
- Campaigns can be added, updated, set to `Active` or `Paused`, and deleted. 100 campaigns per add request; 10,000 per account [A]: <https://learn.microsoft.com/en-us/advertising/guides/entity-hierarchy-limits?view=bingads-13>
- Performance Max: at most 300 per account and 100 asset groups each. No shared budgets. It needs a UET website tag or an offline conversion goal [A]: <https://learn.microsoft.com/en-us/advertising/guides/performance-max?view=bingads-13>
- The API can import from Google Ads: import options for Google campaigns exist in the Campaign Management service [A, release notes, `GoogleImportOption`]. That could be a cheap way to start a tenant on Microsoft.
- Not in the campaign type list, so not manageable as such: Microsoft's own "Smart" or multi-platform campaigns. A clear statement on them: not confirmed.
- Political campaigns are refused (`PoliticalCampaignsAreNotSupported`) [A, Campaign object].

### 2.3 Reporting
- Asynchronous: submit a report request, poll its status, download a zipped CSV, TSV or XML file [A]: <https://learn.microsoft.com/en-us/advertising/guides/reports?view=bingads-13>
- Metrics: impressions, clicks, spend, conversions, revenue, impression share and more. Grain: hour, day, week, month, year, summary.
- Delay: clicks up to 2 hours, conversions up to 3 hours. Data counts as complete **3 hours** after the day ends. Invalid-click corrections can come a week or more later [A, same page].
- Set `ReturnOnlyCompleteData` to get final figures only. If they are not ready, the error is 2004.
- The hours in reports are UTC. The meaning of "yesterday" defaults to US Pacific time, so always send a time zone [A, same page].
- Kept for 36 months in most reports, hourly data 6 months, call details 6 months [A]: <https://learn.microsoft.com/en-us/advertising/guides/report-data-retention-time-periods?view=bingads-13>
- Conversion window: set per goal in minutes, 30 days by default [A]: <https://learn.microsoft.com/en-us/advertising/campaign-management-service/offlineconversiongoal?view=bingads-13>

### 2.4 Lead forms
- **Do not plan on it.** Microsoft's Python library removed the lead form extension and the lead delivery objects in the 14 September 2026 revision [A]: <https://github.com/BingAds/BingAds-Python-SDK/blob/main/HISTORY.rst>. No page on fetching leads was found. The reason and the state in the web interface: not confirmed.
- Use the tenant's website form and keep the click id `MSCLKID` with the lead.

### 2.5 Offline conversions
- `ApplyOfflineConversions`, up to **1,000 per request** [A]: <https://learn.microsoft.com/en-us/advertising/campaign-management-service/applyofflineconversions?view=bingads-13>
- Match by `MSCLKID`. With **enhanced conversions**, a SHA-256 hash of the email or phone (E.164 form) can replace it [A]: <https://learn.microsoft.com/en-us/advertising/campaign-management-service/offlineconversion?view=bingads-13>
- The conversion must lie within the **last 90 days**, after the click, and inside the goal's window.
- Create the goal, then **wait two hours**. Results show within six hours. The same click id and time is counted once.
- Click tagging must be on: account property `MSCLKIDAutoTaggingEnabled`.
- Enhanced conversions may first need a goal set up in the web interface with the terms ticked [B].
- The conversion object has **no consent field** [A]. So we must check consent ourselves before sending.

### 2.6 Auth and account model
- OAuth 2 with Microsoft identity. Users can also sign in with Google [A, release notes]. Scope `msads.manage`; multi-factor sign-in is required [A]: <https://learn.microsoft.com/en-us/advertising/guides/authentication-oauth-mfa?view=bingads-13>
- Access tokens last about one hour. Refresh tokens have **no promised lifetime**; 90 days is given only as an example. They die when the password changes, the permission is removed, or Microsoft decides so. Each refresh may return a new token: store it and drop the old one [A]: <https://learn.microsoft.com/en-us/advertising/guides/authentication-oauth-get-tokens?view=bingads-13>
- Every call carries the developer token, the user's token, the customer id and the account id.
- A manager account can link client accounts by invitation. There is no limit on the number, but manager links go at most 5 levels deep. The link also says who pays [A]: <https://learn.microsoft.com/en-us/advertising/guides/account-hierarchy-permissions?view=bingads-13>
- **One app for thousands:** one **universal** developer token works with any Microsoft Advertising user who gives consent [A]: <https://learn.microsoft.com/en-us/advertising/guides/get-started?view=bingads-13>

### 2.7 Access and approval
- A Super Admin user clicks "Request Token" in the developer portal. The guide describes no audit and no access levels [A, get-started page]. This is the lowest barrier of all platforms here.
- No fee was found in the documentation. No counterpart to Google's required functions was found.

### 2.8 Quotas and errors
- Limits are per user and per minute, and **Microsoft does not publish the numbers** ("internal and subject to change") [A]: <https://learn.microsoft.com/en-us/advertising/guides/services-protocol?view=bingads-13>

| Class | Error | What to do |
| --- | --- | --- |
| Too fast | 117 `CallRateExceeded` | Wait 60 seconds |
| Too many reports at once | `ConcurrentRequestOverLimit` | Wait until earlier reports finish |
| No rights | 106 | Tell the tenant |
| Login lost | `invalid_grant` | Ask the tenant to reconnect |
| Text refused | `CampaignServiceEditorialValidationError` with a reason code | Show the reason, change the text |
| Budget too low | 4912 `CampaignServiceBudgetAmountIsBelowLimit` | Raise the budget |
| Microsoft's fault | `InternalError` | Retry later |

### 2.9 Test environment
- A real **sandbox** with its own accounts and a shared token, `BBD37VB98`. Ads never serve and no payment data is needed. It only accepts outlook.com accounts. It can be down without notice. Not every service exists there [A]: <https://learn.microsoft.com/en-us/advertising/guides/sandbox?view=bingads-13>
- Offline conversions can be uploaded there, but they never show in reports [A].

### 2.10 Policy, budgets and learning
- Ads have an editorial status: `Active`, `ActiveLimited`, `Disapproved` or `Inactive` (under review). `GetEditorialReasonsByIds` gives the reasons and says whether an appeal is possible [A]: <https://learn.microsoft.com/en-us/advertising/campaign-management-service/geteditorialreasonsbyids?view=bingads-13>
- Advertiser identity verification exists, and failing it can suspend the account. Seen only in Microsoft's question forum [B].
- The daily budget is a target. Microsoft usually keeps overspend below 100% above the daily limit, which means a day can cost up to **twice** the budget. Budget changes take effect in about an hour [A]: <https://learn.microsoft.com/en-us/advertising/guides/budget-bid-strategies?view=bingads-13>
- A learning period or a safe rate of change: not confirmed. Our reading: use the same calm rhythm as for Google.
- A maximum click price can no longer be added to automatic bidding outside portfolio strategies [A, release notes].

### 2.11 Node libraries
- Official SDKs exist for .NET, Java, PHP and Python only [A]: <https://learn.microsoft.com/en-us/advertising/guides/client-libraries?view=bingads-13>. Python (`msads` 13.0.31, 11 Nov 2026) is MIT.
- **No official Node package.** npm has young community packages such as `@adport/provider-microsoft` (Apache-2.0, 0.20.3, 15 Dec 2026). We did not review them.
- Recommendation: a small REST client of our own. The API is plain JSON over HTTP.

## 3. Yelp Ads

### 3.1 Name, version and rhythm
- Not one API but several [B]: <https://docs.developer.yelp.com/docs/yelp-partner-apis>. **Ads API** (create and edit ads), **Reporting API**, **Leads API**, **Conversions API**, and the public **Places API** (formerly Fusion), which has nothing to do with ads.
- Versions are mixed: `/v1` at `partner-api.yelp.com` for ads, `/v3` at `api.yelp.com` for leads and conversions. Reporting v2 is deprecated in favour of a newer one [B]: <https://docs.developer.yelp.com/docs/reporting-api-v2-deprecated>. A fixed release and sunset rhythm: not confirmed.

### 3.2 Transport, objects and what can be managed
- REST. The model is simple: business and **program** (for example a CPC program with a monthly budget). There are no ad groups or keywords to manage as on Google. Negative keywords: not confirmed.
- Create a program (CPC needs a budget and `is_autobid`), edit it, end it, all as jobs whose status is polled until `COMPLETED` or `REJECTED` [B]: <https://docs.developer.yelp.com/docs/getting-started-with-the-ads-api>
- Pause and resume exist but need a special setting from Yelp [B]: <https://docs.developer.yelp.com/reference/resume_reseller_program_v1>
- Traps [B]: <https://docs.developer.yelp.com/docs/campaign-management-behavior-nuances>
  - Every create call makes a **new** program, even if one is running. Guard against doubles.
  - We cannot see or change programs that others sold to the same business.
  - Programs belong to the **partner's payment account**. So the money may flow through us, which is a business decision and not only a technical one.
  - The owner does not see such programs in their own Yelp screen unless Yelp allows it.

### 3.3 Reporting
- Ask for a daily report for a list of businesses, then fetch it by id. Daily data goes back **89 days**, so store it ourselves. Metrics: billed impressions, billed clicks, cost in cents, calls, bookmarks and other actions [B]: <https://docs.developer.yelp.com/docs/reporting-api>
- Businesses per request, delay until final, attribution window: not confirmed.

### 3.4 Lead forms
- Leads API. Webhooks announce new events; up to 50 business ids per subscription [B]: <https://docs.developer.yelp.com/reference/subscribe_to_webhooks>
- `GET /v3/leads/{id}` returns the project, the customer's display name and masked email or phone. The real phone number comes only when the customer gives it [B]: <https://docs.developer.yelp.com/docs/partner-integration-guide>
- How long leads are kept: not confirmed.

### 3.5 Offline conversions
- Conversions API at `/v3/conversion/events`, single or bulk. Access through the assigned Yelp representative [B]: <https://docs.developer.yelp.com/docs/conversions-api>. One third party says results are only offered to businesses with 10 or more locations [C]. That would exclude most of our tenants.
- Upload window and consent fields: not confirmed.

### 3.6 Auth and account model
- Ads API: user name and password issued by Yelp to the partner (HTTP Basic). Leads API: OAuth with the business owner's consent.
- The newer token version 4 (OAuth 2.1): access token 1 hour, refresh token **90 days**, replaced on every use [B]: <https://docs.developer.yelp.com/docs/moving-to-oauth-2-1-and-token-v4>. Older pages say 365 days or no expiry.

### 3.7 Access and approval
- **Partner only.** Off by default and kept for contracted Yelp advertising partners. Ask the Yelp account team [B]: <https://docs.developer.yelp.com/docs/ads-api>
- Leads API access is said to be limited to advertising and listing partners [C].
- The public Places API costs from 229 US dollars a month [B]: <https://business.yelp.com/data/products/fusion/>. We do not need it for ads.

### 3.8 Quotas and errors
- Leads API: 5 requests a second per endpoint and 500 a day by default; Yelp can raise it [B, partner integration guide]. After 429, wait longer each time. Ads API limits: not confirmed.

### 3.9 Test environment
- Yelp issues test credentials and test business ids after the access request, and live ones after checking the integration [B, onboarding guide].

### 3.10 Policy, budgets and learning
- The daily budget is an average, not a cap; the monthly maximum holds [B, Yelp help]. Minimum budget: not confirmed (guides say 150 US dollars a month [C]).
- Policy reporting through the API and learning periods: not confirmed.

### 3.11 Node libraries
- No library for the Ads, Reporting or Leads APIs was found on npm. `yelp-fusion` (MIT, 3.0.0, April 2019) is old and covers only search. Write a small client.

## 4. Nextdoor Ads API

### 4.1 Name, version and rhythm
- Nextdoor Ads API, **version 3** in the current reference (`/api/v3/advertisers/...`) [B]: <https://developer.nextdoor.com/docs/advertising-overview>. An older GraphQL guide still floats around; ignore it. Release date of v3 and sunset rules: not confirmed.

### 4.2 Transport, objects and what can be managed
- REST at `https://ads.nextdoor.com/api/v3/`. Objects: profile, advertiser, campaign, ad group, ad, creative, media, audience, report [B, overview].
- Create and update campaigns, ad groups and ads; change status; create advertiser accounts. Order: campaign, ad group, creative, ad [B]: <https://developer.nextdoor.com/reference/advertising-end-to-end-examples>
- Some basic steps, such as the first sign-up, are only possible in Nextdoor Ads Manager.

### 4.3 Reporting
- Statistics per object for a time window, one-off reports, and scheduled reports by email [B]: <https://developer.nextdoor.com/reference/get_api-v3-advertisers-advertiserid-adgroups-adgroupid-stats>. A connector maker warns that the documented report path differs from the working one [C].
- Delay, windows, history: not confirmed.

### 4.4 Lead forms
- No way to fetch leads by API was found: not confirmed. Plan for the tenant's website form.

### 4.5 Offline conversions
- Conversions API at `https://ads.nextdoor.com/v2/api/conversions/track`. Nextdoor advises sending events **within one hour** [B]: <https://developer.nextdoor.com/reference/conversion-getting-started>. So it suits website events better than sales closed weeks later. The agreement is signed per advertiser. Consent fields and upload window: not confirmed.

### 4.6 Auth and account model
- A token created in Ads Manager, one per user, valid for **one year**. It acts for all advertisers tied to that Ads Manager account [B]: <https://developer.nextdoor.com/reference/advertising-authentication>
- No "connect your account" OAuth flow for unrelated advertisers was found. Ask Nextdoor how a platform should serve many advertisers. Remind before the yearly expiry.

### 4.7 Access and approval
- Application form, **case by case, not guaranteed**, for advertisers and the agencies and platforms working for them. Needs an API agreement [B]: <https://developer.nextdoor.com/reference/applying-for-access>. Fees: none found.

### 4.8 Quotas and errors
- 100 requests a minute per token, then 429 [B]: <https://developer.nextdoor.com/reference/advertising-rate-limiting>. Conversions: 100 a minute per advertiser.

### 4.9 Test environment
- No sandbox was found: not confirmed.

### 4.10 Policy, budgets and learning
- Disapproval reporting, minimum budgets and learning periods: not confirmed.

### 4.11 Node libraries
- None official and none worth using was found on npm. Write a small REST client.

## 5. Amazon Ads API

Only useful for tenants who sell on Amazon. The official site could not be opened, so many facts below are [C].

### 5.1 Name, version and rhythm
- Amazon Ads API. Amazon is moving from one API per product (Sponsored Products v3, Sponsored Brands v4 and others) to a common **Amazon Ads API v1** [C]: <https://ppc.land/amazon-gives-ai-coding-tools-a-map-from-its-old-ad-apis-to-v1/>
- Reporting v3 stops on **30 June 2027** and is replaced by reporting v1 [C]: <https://www.kuudo.com/guides/amazon-ads-reporting-v3-deprecation/>. No sunset date for Sponsored Products v3 campaign management was found. Build new work on v1.

### 5.2 Transport, objects and what can be managed
- REST with JSON. Profile (one per seller and country), campaign, ad group, product ad, keyword or target, negative keyword, budget.
- Sponsored Products, Brands, Display and TV can be created and edited. Small sellers mostly need Sponsored Products.

### 5.3 Reporting
- Asynchronous reports. History in v3: 95 days for Sponsored Products, 65 for Display, 60 for Brands [C]. Store it ourselves.
- Attribution window: 7 days for Sponsored Products sellers and 14 for Display [C, a connector's documentation]; an Amazon help page seems to say 14 for Sponsored Products [B]. Not confirmed. Always store the window's name with the figure.
- Delay until final: not confirmed.

### 5.4 Lead forms
- Not relevant to seller ads. None found.

### 5.5 Offline conversions
- Not needed: the sale happens on Amazon and is counted there. A conversions interface in v1 exists for brands that sell elsewhere [C].

### 5.6 Auth and account model
- Login with Amazon (OAuth 2). Scope `advertising::campaign_management`. Access tokens last 60 minutes. Refresh tokens issued since **30 July 2026 die after 365 days**, however much they are used [C, two sources]: <https://www.lukaswojcik.com/blog/en/digital-marketing/amazon-ads-refresh-tokens-the-365-day-limit-and-reliable-expiry-monitoring/>. So plan a yearly "reconnect".
- One approved app serves many sellers, each giving consent.

### 5.7 Access and approval
- Three steps: make a Login with Amazon app, apply, assign the access to the app. **Tool makers apply as partners** in the Amazon Ads Partner Network, not as direct advertisers. Amazon's guide [B]: <https://m.media-amazon.com/images/G/01/decassets/Amazon_Ads_API_onboarding_guide.pdf>
- Review is said to take about a business day [C]. Linking to an app cannot be undone, so choose the right app. The API is free of charge [C]. Licence terms on data use: not read.

### 5.8 Quotas and errors
- No published numbers. 429, sometimes with `Retry-After`. Wait longer each time with a random part [C].

### 5.9 Test environment
- Test accounts seem possible for allow-listed apps with an extra scope [C]. Not confirmed.

### 5.10 Policy, budgets and learning
- Minimum daily budget for Sponsored Products: 1 US dollar; Amazon advises at least 10. The seller needs an active professional account and new products in allowed categories. Adult, used and refurbished goods are out [B]: <https://advertising.amazon.com/resources/faq>
- How the API reports refused ads, and learning periods: not confirmed.

### 5.11 Node libraries
- No official Node SDK was found. Community packages on npm [A]:
  - `@openpromo/amazon-ads`: MIT, 0.13.0, 17 Aug 2026, but built for the old v3.
  - `@scaleleap/amazon-advertising-api-sdk`: MIT, December 2022, stale.
  - `amazon-ads-api`: **GPL-3.0, not allowed for us**.
- Official Postman collections are MIT-0 [A]: <https://github.com/amzn/ads-advanced-tools-docs>. Write our own client.

## 6. Apple Ads

### 6.1 Name, version and rhythm
- **Apple Ads Platform API 1.1**, December 2026. Version 1.0 came out in August 2026 [A]: <https://developer.apple.com/documentation/apple-ads-platform-api/changelog-apple-ads-platform-api>
- The old "Campaign Management API 5" **stops on 26 January 2027** [A, same page]. Do not use it, nor any library made for it.

### 6.2 Transport, objects and what can be managed
- REST at `https://api.ads.apple.com/v1`. Organisation, ad account, campaign, ad group, keyword, ad, creative, asset, location group [A]: <https://developer.apple.com/documentation/apple-ads-platform-api>
- Two products: App Store ads for apps, and **Apple Maps ads for local businesses**. For Maps, the business needs an Apple Ads profile and a validated brand, and the ad account needs the feature `BUSINESS_BRAND_MANUAL` [A]: <https://developer.apple.com/documentation/apple-ads-platform-api/journey-apple-maps-brand-ads>
- Maps ads run in the United States and Canada. Businesses with five or fewer locations are sent to a simpler self-serve route in Apple Business [C]: <https://www.techrepublic.com/article/news-apple-maps-ads-us-canada-businesses/>. Whether such small accounts can use the API: **not confirmed, and it decides the value for us**.

### 6.3 Reporting
- Direct queries for campaigns, ad groups, ads, keywords and search terms. Hourly (at most 7 days per query), daily (at most 90 days), weekly, monthly. Up to 5,000 rows a page [A]: <https://developer.apple.com/documentation/apple-ads-platform-api/reports>
- Maps reports count visibility and map actions, not sales. Delay until final: not confirmed.

### 6.4 Lead forms
- None in the API's documented topics [A].

### 6.5 Offline conversions
- None in the API's documented topics [A].

### 6.6 Auth and account model
- **Not the usual "connect" button.** The advertiser invites an API user, who uploads a public key. We sign a client secret and get a token valid for one hour, scope `searchadsorg` [A]: <https://developer.apple.com/documentation/apple-ads-platform-api/implementing-oauth-for-the-apple-ads-platform-api>. In the old API's guide the secret may live less than 180 days [A].
- Each tenant would have to invite our API user. A model for one platform with thousands of advertisers: not confirmed.

### 6.7 Access and approval
- No application, developer token or fee is described [A]. The invitation is the gate.

### 6.8 Quotas and errors
- Every answer carries `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset`; a 429 adds `Retry-After` [A]: <https://developer.apple.com/documentation/apple-ads-platform-api/rate-limits>

### 6.9 Test environment
- None described.

### 6.10 Policy, budgets and learning
- Brands and image assets must reach the state `ELIGIBLE` before use [A]. Minimum budget and learning: not confirmed.

### 6.11 Node libraries
- `@apple/apple-ads-platform`: **MIT, official, by Apple**, 1.125.1, 18 Dec 2026 [A]: <https://github.com/apple/apple-ads-platform-api-node>

## 7. Google Business Profile API and Local Services

### 7.1 Name, version and rhythm
- **Business Profile APIs:** several small APIs with their own versions and a sunset page [B]: <https://developers.google.com/my-business/content/sunset-dates>
- **Local Services API** (`localservices.googleapis.com/v1`): account reports and detailed lead reports. The **detailed lead report is deprecated**; Google points to the Google Ads API [B]: <https://developers.google.com/local-services-ads/guides/reporting>. A switch-off date: not confirmed. Do not build on it.

### 7.2 Transport, objects and what can be managed
- REST. The Business Profile APIs manage locations, reviews and posts. **They cannot create ads.** For ads, the profile only supplies addresses and phone numbers as location assets in Google Ads.
- Local Services campaigns: see section 1.2.
- **Local Services Ads are moving into Performance Max.** Chosen United States accounts since August 2026, more through 2027. Old performance reports do not move along [B, Google Ads community]: <https://support.google.com/google-ads/thread/456909801>. Export a tenant's history before their move.

### 7.3 Reporting
- Local Services cost and results come from the Google Ads API (GAQL), like other campaigns.

### 7.4 Lead forms
- Local Services leads: resource `local_services_lead` in the Google Ads API, by polling. Fields: type (message, phone call, booking, coupon), status, category, service, creation time, customer name, phone number with extension, whether the lead was charged, credit state, and campaign [A]: <https://github.com/googleapis/googleapis/blob/master/google/ads/googleads/v26/resources/local_services_lead.proto>
- **The email address is no longer there** (removed around v25) [A, Python library change log].
- Creation time is in the account's time zone, not UTC. Convert it.
- Conversations are in `local_services_lead_conversation`. We may add a message and rate a lead (`AppendLeadConversation`, `ProvideLeadFeedback`) [A, `local_services_lead_service.proto`].
- Webhook and retention time: none found, not confirmed.

### 7.5 Offline conversions
- Not in these APIs. `ProvideLeadFeedback` is the nearest thing: it tells Google which leads were good.

### 7.6 Auth and account model
- Local Services through Google Ads: same OAuth scope and link as section 1.6. Business Profile uses its own scope, so ask for it only when needed.

### 7.7 Access and approval
- Business Profile: a new project has a quota of 0 until Google approves "basic API access". The applicant needs a verified profile that has been active for 60 days and a website [C]. Google's answer takes from days to weeks.

### 7.8 Quotas and errors
- After approval 300 requests a minute, and 10 edits a minute per profile [C]. Local Services through Google Ads: section 1.8.

### 7.9 Test environment
- None found for Business Profile. Local Services leads only return data for an account with a Local Services campaign [B, API forum].

### 7.10 Policy, budgets and learning
- Local Services needs checks of the business, its licence and insurance. The API can read their state (verification resources exist in v26) [A].

### 7.11 Node libraries
- `googleapis`: Apache-2.0, official, 191.0.0, 3 Dec 2026 [A]. For leads use the Google Ads library of section 1.11.

## 8. Comparison

| Platform | Create campaigns | Reporting | Lead retrieval | Offline conversions | Access | Node library and licence |
| --- | --- | --- | --- | --- | --- | --- |
| Google Ads | Yes: Search, Performance Max, Demand Gen, Local Services in Performance Max. No: Video, new Smart | Live queries (GAQL), daily data 37 months | Webhook and polling, 60 days | Yes, through the Data Manager API | Application; audit for Standard | `google-ads-api`, MIT, unofficial; `@google-ads/datamanager`, Apache-2.0, official |
| Microsoft Advertising | Yes | Report jobs, 36 months | No | Yes, 90 days, click id or hashed data | **Easy** | None official; own REST client |
| Yelp Ads | Yes, simple programs | Report jobs, 89 days | Leads API, webhooks | Yes, likely only for larger businesses | **Partner only** | None |
| Nextdoor | Yes | Statistics and scheduled reports | Not found | Yes, but within about an hour | Application, case by case | None |
| Amazon Ads | Yes, seller ads | Report jobs, 60 to 95 days | Not relevant | Not relevant for sellers | Application as partner | Community only, mostly for the old version |
| Apple Ads | Yes, App Store and Maps | Live queries | No | No | Easy, but each advertiser must invite us by hand | `@apple/apple-ads-platform`, MIT, official |
| Business Profile | No ads | Not for ads | No | No | Application | `googleapis`, Apache-2.0, official |
| Local Services | Only inside Performance Max | Through Google Ads | Polling through Google Ads | Lead rating only | Same as Google Ads | Same as Google Ads |

## 9. What this means for the design (our reading)

- **Write one adapter per platform behind a list of abilities.** Not every platform has leads, pause or conversions. The screens must ask the adapter what it can do.
- **Keep our own copy** of reports and leads. Yelp keeps 89 days, Amazon 60 to 95, Google leads 60.
- **Treat recent figures as provisional.** Store when each figure was read and overwrite it until its window has passed.
- **Store click ids with each lead** from day one: `gclid`, `gbraid`, `wbraid`, `msclkid`, plus both consent answers. Without them sales cannot be reported back.
- **Ask for the Google Ads and Data Manager scopes together** on first connect, to avoid a second consent round.
- **A queue per platform and account** with day budgets, because Google's quota belongs to our whole project. One busy tenant must not use up everyone's share.
- **A connection state per tenant:** connected, will expire soon, must reconnect, account suspended, verification needed.
- **Create paused, check, then switch on.** Send a create only once; keep our own key per request, since Yelp makes a new program on each call.
- **Hard spending limits on our side.** A day on Microsoft can cost twice the daily budget.

## 10. Still open

1. The full text of Google's proxy rule, and whether our product is safe under it.
2. The full Required Minimum Functionality list. It shapes the screens.
3. Whether the Google ads scope needs a sensitive-scope review, and how long it takes.
4. How Nextdoor and Apple want a platform with thousands of advertisers to connect.
5. Whether Yelp accepts us as an advertising partner, and who pays Yelp.
6. Amazon's own pages on deprecations, token life, attribution and data use.
7. Every [B] fact we code against must be read on the vendor's page first.
