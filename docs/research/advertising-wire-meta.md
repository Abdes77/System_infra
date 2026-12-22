# What goes to Meta and what comes back

Track TADF. The fixtures and the code of `packages/ads-wire-meta` are written from this document. The part on
reading, the error codes and the tables were read on 22 December 2026 (TADFS01a), for version v27.0.

How to read it:

- **Confirmed: yes** means a page of developers.facebook.com, opened on the day named, shows the path and the
  fields. What that page does not show stands under **Not confirmed**, also when Confirmed is yes.
- **Page differs** names a place where Meta's page says something else than the spec or the plan. The page wins.
- The text of each page is in `.tmp/meta-pages/` (git-ignored, gone with the container); the file is named after the
  address. Several reference pages show `v25.0` in their example; the path is the same in v27.0.
- All ids, names and amounts in the examples are invented.
- Nothing here comes from Meta's SDK, and no request was sent to Meta.

## Existing code this track uses

| Needed | Used |
| --- | --- |
| Package shape, import test | `packages/stock` |
| SHA-256, HMAC | `@noble/hashes` 2.4.0 (MIT, in the catalog), as in `packages/settings-registry/src/hash.ts` |
| Limits and placeholders of a request | `packages/egress/src/request.ts` (read only) |
| JSON tables in code | `with { type: 'json' }`, as in `packages/config/src/design/registry.ts` |
| Digits of a currency | the table of `packages/money/src/currencies.ts`, as data held equal by a test (the contract forbids the import) |
| Zones, local days | `Intl.DateTimeFormat`; country of a zone: `/usr/share/zoneinfo/zone.tab` |
| Requests and answers of Meta | written here: Meta's SDK opens connections and its licence is not allowed |

## Reading

Holds for all reads:

| Point | What the page says | Page |
| --- | --- | --- |
| List | `{ "data": [...], "paging": { "cursors": { "before", "after" }, "next"? } }`. The next page is asked with `after`. **The end is the absence of `next`**, not a short or empty page: a page may be empty and still have `next` | https://developers.facebook.com/docs/graph-api/results (`paging.txt`) |
| Cursors | must not be stored; they become invalid when objects are added or deleted. An invalid one at `insights` is code 2642 | same; https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/insights (`account-insights.txt`) |
| Largest `limit` | **Found nowhere** for accounts, Pages, campaigns, ad sets, ads, `insights`, leads, forms, datasets. The paging page only says that some edges have a maximum. Known elsewhere: 100 for the posts of a Page (`page-feed.txt`); the search page uses 1000 and has a default of 8 | same; https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/targeting-search (`targeting-search.txt`) |
| Times | text such as `2018-02-28T08:49:14+0000` (offset without a colon). **`date_format` must not be sent**: from v26.0 it gives an error, although the page of the ad set still shows it | https://developers.facebook.com/documentation/development/graph-api/changelog/version26.0 (`v26.txt`) |
| Closed to new apps since 4 November 2026 | several ids in one request (`ids=`), `date_format`, `method=`, field aliases (`.as()`), `callback`, asynchronous batches. None is used here | https://developers.facebook.com/blog/post/2026/11/04/introducing-graph-api-v27-and-marketing-api-v27/ (`v27-blog.txt`) |
| `appsecret_proof` | HMAC-SHA256 of the token with the app secret as key, sent as a parameter | https://developers.facebook.com/docs/graph-api/guides/secure-requests (`secure-requests.txt`) |
| Fields inside fields | `edge.limit(n){field}` works, but "most of Marketing API" cannot use it "on some or all connections" | https://developers.facebook.com/docs/graph-api/guides/field-expansion (`field-expansion.txt`) |
| Ids | "numeric string" in the reference; examples also show bare numbers (lead notification, `region_id`). Both forms must be read | the pages of each operation |

The token goes in the header `Authorization: Bearer` in Meta's own examples too (`mm-send.txt`, one example of the
marketing messages). Everything else in those pages uses `access_token` as a parameter; we do not.

### listAccounts

- Method and path: `GET /me/adaccounts`
- Fields:
  - `fields=account_id,name,currency,timezone_name,account_status,business,funding_source,spend_cap,amount_spent,user_tasks`
  - `limit`: integer, no maximum found; `after`: the cursor
  - `account_id` numeric string (digits only; `id` is the same with `act_` before it)
  - `name`, `currency` (ISO 4217), `timezone_name`: strings; `business`: object with `id`
  - `account_status` integer: 1 ACTIVE, 2 DISABLED, 3 UNSETTLED, 7 PENDING_RISK_REVIEW, 8 PENDING_SETTLEMENT, 9 IN_GRACE_PERIOD, 100 PENDING_CLOSURE, 101 CLOSED, 201 ANY_ACTIVE, 202 ANY_CLOSED
  - `funding_source` numeric string: the id of the payment method; not there for a disabled account
  - `spend_cap`, `amount_spent` numeric strings, see getAccount for the unit
  - `user_tasks` list of strings, without a description on the page
- Answer: `{"data":[{"id":"act_1001","account_id":"1001","name":"Example Plumbing","currency":"USD","timezone_name":"America/New_York","account_status":1,"business":{"id":"2001","name":"Example"},"spend_cap":"0","amount_spent":"12345","user_tasks":["ADVERTISE","ANALYZE"]}],"paging":{"cursors":{"before":"QQ","after":"Qg"},"next":"https://graph.facebook.com/v27.0/me/adaccounts?after=Qg"}}`
- Errors: not listed for this edge. For the account itself: 100, 190, 200, 368, 613, 1150, 2500, 2635, 3018, 80004
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/overview/versioning (`overview-versioning.txt`, shows `GET /v27.0/me/adaccounts`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account (`ad-account.txt`, the fields); https://developers.facebook.com/docs/marketing-api/reference/v2.8 (`marketing-reference-v28.txt`, old: "All ad accounts associated with this person"); https://developers.facebook.com/documentation/ads-commerce/marketing-api/asyncrequests (`asyncrequests.txt`, shows the beginning of an answer)
- Read: 2026-12-22
- Confirmed: yes
- Page differs: the current reference of the User (`user.txt`) does not list `adaccounts`, and the page `/docs/graph-api/reference/user/adaccounts/` does not exist (404). Two current guides still use the edge. For a system user there is also `/{system-user}/assigned_ad_accounts` (https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/system-user/assigned_ad_accounts, `systemuser-adaccounts.txt`), with `tasks` in each node
- Not confirmed:
  - a whole answer of this edge; the largest `limit`
  - the values of `user_tasks`. The tasks of an account elsewhere are `MANAGE`, `ADVERTISE`, `ANALYZE`, `DRAFT`, `AA_ANALYZE` (`adaccount-assigned.txt`)
  - that `timezone_name` is an IANA name: the page only says "Name for the time zone"

### getAccount

- Method and path: `GET /act_<account id>`
- Fields: `fields=` as in listAccounts, same types and limits; no other parameter
- Answer:
  - one object as in the list, without `data`
  - `spend_cap`: **read in the smallest unit** ("basic unit of the currency", cents for USD). `"0"` means no cap
  - `amount_spent`: "with respect to spend_cap", or the whole amount when there is no cap
  - `{"id":"act_1001","account_id":"1001","name":"Example Plumbing","currency":"USD","timezone_name":"America/New_York","account_status":1,"spend_cap":"235000","amount_spent":"12345"}` is a cap of 2,350.00 USD of which 123.45 USD are used
- Errors: 100, 190, 200, 368, 613, 1150, 2500, 2635, 3018, 80004
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account (`ad-account.txt`); numeric strings since v2.3: https://developers.facebook.com/documentation/development/graph-api/changelog/version2.3 (`v2-3.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Page differs:
  - the unit when read (cents) and when written (`23.50`) differ on the same page, as the spec says; both are on the page
  - the spec calls an account with status 8 not payable. The page counts ads of an account with status 1, 8 or 9 as running or in review, so 8 is an account whose payment is on its way, not one that cannot pay. Status 3 is not among them
- Not confirmed:
  - **the unit of `amount_spent`**: the reference names none. A selected answer in Meta's own forum, by a user, shows both fields in cents of a BRL account (https://developers.facebook.com/community/threads/325786402174571/, `forum-account-balance.txt`: `"amount_spent":"5120944"`, `"spend_cap":"5304148"`). It fits "with respect to spend_cap". For the live check
  - whether `spend_cap` is absent or `"0"` when no cap was ever set: read both as none
  - whether `amount_spent` starts again after a new cap (TADFS01b)

### listIdentities

- Method and path: `GET /me/accounts`
- Fields:
  - `fields=id,name,tasks`; `limit`, `after`
  - further filters: `is_promotable` boolean, `is_place` boolean, `ad_id`
  - `tasks` list of enum, default field: the tasks of the person at the Page, among them `MANAGE`, `CREATE_CONTENT`, `MODERATE`, `MESSAGING`, `ADVERTISE`, `ANALYZE`, `MANAGE_LEADS`
  - never ask for `access_token`: this edge gives the Page's token, a credential
- Answer: `{"data":[{"id":"3001","name":"Example Plumbing","tasks":["ADVERTISE","ANALYZE"]}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`
- Errors: 100, 190, 200, 283, 368, 459, 483, 2500, 80001, 80002
- Page: https://developers.facebook.com/docs/graph-api/reference/user/accounts/ (`user-accounts.txt`); tasks: https://developers.facebook.com/documentation/pages-api/overview (`page-tasks.txt`) and https://developers.facebook.com/docs/graph-api/reference/page/ (`page.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Not confirmed:
  - the largest `limit`
  - whether Pages of the new kind answer `PROFILE_PLUS_ADVERTISE` or `PROFILE_PLUS_FULL_CONTROL` instead of `ADVERTISE`. Both names stand in the list of tasks one can assign (`page.txt`). A Page with only those would be left out by the rule "only `ADVERTISE`"

### listObjects

- Method and path: `GET /act_<account id>/campaigns`, `/adsets`, `/ads`; under a parent `GET /<campaign>/adsets`, `GET /<campaign>/ads`, `GET /<ad set>/ads`
- Fields:
  - campaign: `fields=id,name,status,effective_status,daily_budget,lifetime_budget,stop_time,issues_info`
  - ad set: `fields=id,name,campaign_id,status,effective_status,daily_budget,lifetime_budget,end_time,issues_info`
  - ad: `fields=id,name,adset_id,status,effective_status,ad_review_feedback,issues_info,creative{object_story_spec}`
  - `effective_status`: list; without it only objects that are neither archived nor deleted. `limit`, `after`
  - `status` enum: ACTIVE, PAUSED, DELETED, ARCHIVED (all three kinds)
  - `effective_status` of a campaign: ACTIVE, PAUSED, DELETED, ARCHIVED, IN_PROCESS, WITH_ISSUES
  - of an ad set: the same and CAMPAIGN_PAUSED
  - of an ad: the same and PENDING_REVIEW, DISAPPROVED, PREAPPROVED, PENDING_BILLING_INFO, ADSET_PAUSED
  - `daily_budget`, `lifetime_budget` numeric strings in the smallest unit of the account's currency by Meta's table (whole yen, cents of USD). The guide says this of the amounts one sets (https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/overview/budgets, `budgets.txt`); see Not confirmed for reading
  - `stop_time` (campaign) and `end_time` (ad set): datetime
  - `issues_info` list of `{ error_code, error_message, error_summary, error_type, level }`; `error_type` HARD_ERROR or SOFT_ERROR; `level` in the example `AD_SET`
  - `ad_review_feedback` `{ "global": { "<reason>": "<description>" }, "placement_specific": ... }`; `global` is a map from reason to text
  - the link of an ad: `creative.object_story_spec.link_data.link`, or `creative.object_story_spec.video_data.call_to_action.value.link`. An ad with several texts, made by someone else, has its links in `creative.asset_feed_spec.link_urls[].website_url` instead (`multi-language-ads.txt`). `creative.link_url` is **not** the destination: it names a tab of the Page (`adcreative.txt`), so it is not asked for
- Answer:
  - campaign: `{"data":[{"id":"4001","name":"Spring [abc]","status":"PAUSED","effective_status":"PAUSED","daily_budget":"2000","stop_time":"2027-01-31T23:59:59-0500"}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`
  - ad set: `{"data":[{"id":"5001","name":"Spring [abc]","campaign_id":"4001","status":"ACTIVE","effective_status":"CAMPAIGN_PAUSED","end_time":"2027-01-31T23:59:59-0500"}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`
  - ad: `{"data":[{"id":"6001","name":"Spring [abc]","adset_id":"5001","status":"ACTIVE","effective_status":"DISAPPROVED","ad_review_feedback":{"global":{"Reason":"Text of the reason"}},"creative":{"id":"7001","object_story_spec":{"page_id":"3001","link_data":{"link":"https://example.com/l/abc"}}}}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`
- Errors: 100, 104, 190, 200, 368, 613, 2500, 2635, 3018, 80004
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/campaigns (`account-campaigns.txt`), https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets (`account-adsets.txt`), https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/ads (`account-ads.txt`), `/reference/ad-campaign-group/adsets` and `/ads` (`campaign-adsets.txt`, `campaign-ads.txt`), `/reference/ad-campaign/ads` (`adset-ads.txt`); fields: `/reference/ad-campaign-group` (`campaign.txt`), `/reference/ad-campaign` (`adset.txt`), `/reference/adgroup` (`ad.txt`); https://developers.facebook.com/docs/marketing-api/reference/adgroup-review-feedback/ (`review-feedback.txt`), https://developers.facebook.com/docs/marketing-api/reference/adgroup-issues-info/ (`issues-info.txt`), https://developers.facebook.com/docs/marketing-api/reference/ad-creative-link-data/ (`link-data.txt`); states: https://developers.facebook.com/documentation/ads-commerce/marketing-api/best-practices/manage-your-ad-object-status (`object-status.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Page differs:
  - `end_time` is described as "in UTC UNIX timestamp" while its type is datetime; the format for reading is settled by v26.0: text, never a chosen format. Read ISO text with `+0000` and `-0500`
  - objects under a campaign that is `WITH_ISSUES`, paused, archived or deleted take over its state in `effective_status`. So `WITH_ISSUES` on an ad can be the campaign's trouble, not the ad's own (`issues_info[].level` says whose); and an approved or waiting ad in a paused campaign reads `CAMPAIGN_PAUSED`, and nothing about its review can be told from the status alone
  - the page on states also names `CREDIT_CARD_NEEDED`, `DISABLED` and `PENDING_PROCESS`, which are in no enum of the reference. Read an unknown state without an error
- Not confirmed:
  - the unit of a budget when it is **read**: the reference only says "defined in your account currency". Taken to be the unit it is set in. `spend_cap` shows that Meta can use two units, so it belongs in the live check
  - **how a missing budget reads.** No page shows it. When creating, one of the two must be greater than 0, so `"0"` and absent both mean "no budget here"
  - **what `stop_time` means exactly**: "Merging of stop_times for the ad sets belonging to this campaign, if available", read only. Not said: whether the latest or the earliest end counts, and what stands there when one ad set has no end. Never treat it as proof that every ad set ends
  - an ad set without an end: absent, or a time of 0. Read both as none (0 is what Meta takes for "no end" when writing)
  - the keys of `placement_specific`; the largest `limit`

### getObject

- Method and path: `GET /<object id>` for campaign, ad set and ad alike
- Fields: `fields=` of the same kind as in listObjects; no other parameter
- Answer: one object as in listObjects, without `data`. Archived **and deleted** objects are still answered by their own id, with `status` `ARCHIVED` or `DELETED`
- Errors: 100, 104, 190, 200, 270 (ads only: the app has development access only), 613, 2500, 2635, 3018, 80004; for an id Meta does not know, see 803 and 100/33 under "Error codes"
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign-group (`campaign.txt`), https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign (`adset.txt`), https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/adgroup (`ad.txt`), https://developers.facebook.com/documentation/ads-commerce/marketing-api/best-practices/manage-your-ad-object-status (`object-status.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Not confirmed: which of 803 and 100/33 comes back for a campaign, ad set or ad that never existed. The answer to an id does not say its kind, so asking for a campaign with the id of an ad set would be refused only because of an unknown field, or not at all

### findByMarker

- Method and path: as listObjects, on the account or the parent
- Fields:
  - as listObjects, and `effective_status` with **every value except `DELETED`**, so that archived objects come too: `["ACTIVE","PAUSED","PENDING_REVIEW","DISAPPROVED","PREAPPROVED","PENDING_BILLING_INFO","CAMPAIGN_PAUSED","ADSET_PAUSED","IN_PROCESS","WITH_ISSUES","ARCHIVED"]`
  - these eleven and `DELETED` are the twelve values the parameter takes on `campaigns`, `adsets` and `<campaign>/adsets`; on `ads` it is "list of strings"
  - `limit`, `after`. No documented parameter searches by name, so `parse` compares
- Answer: as listObjects; a page without a hit is normal and its cursor counts
- Errors: as listObjects. **`DELETED` in this filter is an error**, not an empty answer
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/best-practices/manage-your-ad-object-status (`object-status.txt`, table "Query as edges with status filter"); https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/campaigns (`account-campaigns.txt`), `/adsets` (`account-adsets.txt`), `/ads` (`account-ads.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Page differs: the enum of the parameter lists `DELETED`; the page on states says it gives an error. A deleted object can therefore not be found again by its marker, only by its id
- Not confirmed: the code of that error; a filter on the name (`filtering` with `name`) stands on none of these pages and must not be relied on

### findTargets

- Method and path: `GET /search`
- Fields:
  - places: `type=adgeolocation`, `location_types=["country","region","city","zip"]`, `q` text, `country_code` two letters (optional), `limit` (default 8)
  - interests: `type=adinterest`, `q` text, `limit`; `locale` such as `en_US` for the language of the names
- Answer:
  - country: `{"key":"US","name":"United States","type":"country","supports_city":true,"supports_region":true}`
  - region: `{"key":"3847","name":"California","type":"region","country_code":"US","country_name":"United States"}`
  - city: `{"key":"2430536","name":"Orlando","type":"city","country_code":"US","country_name":"United States","region":"Florida","region_id":3852}`; `region_id` is a bare number
  - zip: `{"key":"US:94304","name":"94304","type":"zip","country_code":"US","country_name":"United States","region":"California","region_id":3847,"primary_city":"Palo Alto"}`; the key already holds the country, so our id is `zip:` and the key
  - interest: `{"id":"6003107902433","name":"Baseball","path":["Interests"]}`
- Errors: none listed on the page. Expected: 100, 190, 200, 613 and the rate codes
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/targeting-search (`targeting-search.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Page differs: a search for cities can also answer with other `type` values, for example `subcity` with `geo_hierarchy_level` (Meta's own example: Manhattan in New York). Our place ids know only country, region, city and zip, so any other type must be left out, never passed on as a city
- Not confirmed: the example answer of `adinterest` itself (the page shows `id`, `name`, `path` as fields, and an example only for the suggestions); the largest `limit`; whether `country_code` also narrows a search with several kinds of place

### readFigures

- Method and path: `GET /act_<account id>/insights`
- Fields:
  - `level`: `account`, `campaign`, `adset`, `ad`
  - `time_range={"since":"2026-12-01","until":"2026-12-07"}`: whole days in the account's zone, `until` included; the start at most 37 months back (else 3018)
  - `time_increment=1`: one row a day (1 to 90, `monthly`, `all_days`)
  - `action_attribution_windows=["7d_click","1d_view"]`
  - `fields=account_id,campaign_id,adset_id,ad_id,spend,impressions,inline_link_clicks,actions,action_values`: only the ids of the level
  - below the account: `filtering=[{"field":"ad.effective_status","operator":"IN","value":[...]}]`, see the named questions
  - `limit` integer, no maximum found; `after`
- Answer:
  - `{"data":[{"account_id":"1001","campaign_id":"4001","date_start":"2026-12-01","date_stop":"2026-12-01","spend":"12.34","impressions":"1000","inline_link_clicks":"25","actions":[{"action_type":"lead","value":"3","7d_click":"2","1d_view":"1"}],"action_values":[{"action_type":"omni_purchase","value":"250.00","7d_click":"250.00"}]}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`
  - `date_start`, `date_stop` and the ids come without asking ("default")
  - `spend`: numeric string in **whole units** of the account's currency; the page's examples are `"5339.5"` and `"100.50"`, so the number of decimals varies. "Estimated"
  - `inline_link_clicks`: always counted with a window of one day after the click, whatever windows are asked
  - `lead`: "All offsite leads plus all On-Facebook leads", so it is never added to `leadgen_grouped`, `onsite_conversion.lead_grouped` or `offsite_conversion.fb_pixel_lead`
  - purchases: the page names `omni_purchase` ("Purchases", a grouped type), `offsite_conversion.fb_pixel_purchase` and `onsite_conversion.purchase`. Take the grouped one, never a sum: the parts are inside it
- Errors: 80000/2446079 (the rate code of `insights`); 100, 104, 105, 190, 200, 613, 2500, 2635, 2642, 3001, 3018; 100/1487534 too much data; 100/1504018 and 2/1504038 timed out; 4/1504022 and 4/1504039 too many requests; 100/3191001 no right; 2/1504041, 2/1504042 fault in the request; 2/1504043, 2/1504044 Meta's fault
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/insights (`account-insights.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights (`insights-api.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/best-practices (`insights-bp.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/error-codes (`insights-errors.txt`); https://developers.facebook.com/docs/marketing-api/reference/ads-action-stats/ (`ads-action-stats.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/best-practices/manage-your-ad-object-status (`object-status.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Named questions:
  - **Does the account's row include all children without a filter?** Yes: "the response includes the stats of all children objects, no matter if the child is active, archived, or deleted". So no filter at level `account`
  - **Do lower levels?** No. A list with `level` holds neither archived nor deleted objects by default; archived ones come with a filter on their state
  - **What is the filter called?** The page names `ad.effective_status`. `campaign.effective_status` and `adset.effective_status` follow Meta's prefixes `campaign.`, `adset.`, `ad.` for this very field in the rules for ads (https://developers.facebook.com/documentation/ads-commerce/marketing-api/ad-rules/overview/evaluation-spec, `rules-evaluation.txt`, and `rules-eval-filters.txt`), not a page of `insights`: not confirmed. Each level uses its own prefix. Values: all of the level's `effective_status` values in listObjects except `DELETED`
  - **May `DELETED` stand in it?** The page contradicts itself: its text says that insights of deleted objects can be asked with `ad.effective_status`, its table says "No" for them in a list with a filter, and for the lists of objects it says error. So never send it
- Page differs:
  - left out, `action_attribution_windows` means `["7d_click","1d_view"]` on the page for reading; the older research said 7-day click only. We always name them
  - since 10 June 2025 the attribution setting of the **ad set** decides what is attributed; `use_unified_attribution_setting` and `action_report_time` are ignored. The same page still advises to set the former. We send neither
  - the kind of a number: "numeric string" in the reference, bare numbers in an example of the video guide (`"value": 9898`, `video-guide.txt`). Read both
- Not confirmed:
  - what `value` holds when windows are named: "Metric value of default attribution window". Whether it equals `7d_click` plus `1d_view` is not said. `value` is the one number to read
  - that `purchase` without a prefix exists as an action type (it is on no page opened)
  - whether a day without delivery gives a row; no row must not be taken as an error, and not as proof of 0 before Meta has reported the day
  - decimals of `spend` for currencies Meta counts in whole units; the largest `limit`; figures refresh about every 15 minutes and are final after 28 days (`insights-bp.txt`)

### videoState

- Method and path: `GET /<video id>`
- Fields: `fields=status`
- Answer:
  - `{"status":{"video_status":"processing","uploading_phase":{"status":"complete"},"processing_phase":{"status":"in_progress"},"publishing_phase":{"status":"not_started"}},"id":"8001"}`
  - `video_status`: `ready` (uploaded, encoded, stills made), `processing`, `error`; the guide adds `expired`
  - `processing_progress`: 0 to 100, in the reference of the state
- Errors: none listed; expected 100, 190, 200 and the codes of an unknown id
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/videoads/fbvideoads (`fbvideoads.txt`, request and answer); https://developers.facebook.com/docs/graph-api/reference/video-status/ (`video-status.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Page differs: the spec knows `ready`, `error` and "else running". The page has a fourth state `expired`, an end from which no video comes; as `running` it would be waited for without end. It is `failed`
- Not confirmed: that a video made by `file_url` on `/advideos` shows the same states (the guide shows them for its upload in steps); the reference of the Video (`video.txt`) does not list the field `status`

### listLeadForms

- Method and path: `GET /<page id>/leadgen_forms`, with the **Page's token**
- Fields:
  - `fields=id,name,status`; `limit`, `after`
  - `status`: `ACTIVE` or `ARCHIVED`, the two values the guide names for changing a form
- Answer: `{"data":[{"id":"9001","name":"Quote [abc]","status":"ACTIVE"}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`
- Errors: for the edge (listed under creating): 100, 105, 190, 192, 200, 368, 80005
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/create (`leads-creating.txt`, "Get a List of Forms", with `fields=name,id`); https://developers.facebook.com/docs/graph-api/reference/page/leadgen_forms/ (`page-leadgen-forms.txt`)
- Read: 2026-12-22
- Confirmed: no
- Page differs: the reference of the edge says under Reading "You can't perform this operation on this endpoint". The guide (updated 26 March 2026) shows the request with version v27.0, and the reference of the Page lists the edge. We follow the guide
- Not confirmed:
  - that `status` can be read, and further values. The guide only sends it. An unknown or absent value should not count as active
  - whether archived forms are in the list; the largest `limit`
  - the reference of the form itself is gone (404 for `lead-gen-data`, `leadgen-form`)

### listLeads

- Method and path: `GET /<form id>/leads`
- Fields:
  - `fields=id,created_time,ad_id,adset_id,campaign_id,form_id,field_data,is_organic`
  - `filtering=[{"field":"time_created","operator":"GREATER_THAN_OR_EQUAL","value":1767225600}]`: whole seconds, a number; operators LESS_THAN, GREATER_THAN, GREATER_THAN_OR_EQUAL
  - `limit`, `after`
- Answer: `{"data":[{"created_time":"2026-12-20T08:49:14+0000","id":"9100000000000001","ad_id":"6001","form_id":"9001","field_data":[{"name":"full_name","values":["Joe Example"]},{"name":"email","values":["joe@example.com"]}]}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`; `values` is a list
- Errors: 80005 for lead forms; more calls in 24 hours than 200 x 24 x the Page's leads of the last 90 days give an error; else 100, 190, 200
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/retrieving (`leads-retrieving.txt`); rate codes: https://developers.facebook.com/docs/graph-api/overview/rate-limiting/ (`graph-rate-limiting.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Not confirmed:
  - the filter is shown on `/<ad id>/leads`, not on a form
  - `campaign_id` is named in the text as a field of the ad ("such as ad_id or campaign_id"), `is_organic` only for the file one can download, `adset_id` nowhere. Their absence is no error: null
  - **the shape of a test lead.** The guide says: at most one per form, filled with dummy data, organic, tied to no ad, and read with `GET /<form id>/test_leads` (Page's token; https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/testing-troubleshooting, `leads-testing.txt`). No field marks a lead as a test, and no page shows its text. An organic lead also has no ad, so a missing `ad_id` proves nothing. For the live check
  - whether test leads also stand in `/leads`; that leads can be read for 90 days only (Meta's help page, not opened here)

### getLead

- Method and path: `GET /<lead id>`
- Fields: `fields=` as in listLeads
- Answer: one object as in listLeads, without `data`. A lead id has 15 to 17 digits, which can be too long for a JavaScript number when it comes bare
- Errors: 100, 190, 200, 80005; for an unknown or deleted lead see 803 and 100/33. An app in development mode cannot read leads
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/retrieving (`leads-retrieving.txt`); length of the id: https://developers.facebook.com/documentation/ads-commerce/conversions-api/conversion-leads-integration/crm-integration/1-connecting-your-crm-with-lead-ads (`leads-crm.txt`); development mode: https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads (`leads-main.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Not confirmed: which code an unknown lead gives; the same three fields as in listLeads; the mark of a test lead

### listConversions

- Method and path: `GET /act_<account id>/adspixels`
- Fields: `fields=id,name`; `limit`, `after`. `id` numeric string, `name` string; also readable: `is_unavailable` boolean
- Answer: `{"data":[{"id":"7700001","name":"Example website"}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`
- Errors: 100, 190, 200, 80004
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adspixels (`account-adspixels.txt`); fields: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ads-pixel (`adspixel.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Not confirmed: the largest `limit`; whether a dataset that was made at the business and only shared with the account is in the list

### findAccounts

- Method and path: `GET /<business id>/owned_ad_accounts`
- Fields: `fields=` as in listAccounts; `search_query` string (no description); `limit`, `after`
- Answer: a list of accounts as in listAccounts. `summary.total_count` on request
- Errors: 100, 104, 190, 200, 368, 2500, 2635, 80004
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/business/owned_ad_accounts (`business-adaccounts.txt`); https://developers.facebook.com/docs/business-management-apis/business-asset-management/guides/ad-accounts (`bm-adaccounts.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Named question: **`/{business}/owned_ad_accounts` can be read.** Both pages show the `GET`. (`/{business}/ad_accounts` cannot; it only deletes)
- Not confirmed: that `search_query` looks in the name, so `parse` compares the marker; the largest `limit`; whether an account just made stands in the list at once

### identityState

- Method and path: `GET /<business id>` with the two lists inside
- Fields: `fields=client_pages.limit(100){id},pending_client_pages.limit(100)`
- Answer:
  - `{"client_pages":{"data":[{"id":"3001"}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}},"id":"2001"}`
  - `client_pages`: "This business has access to these client-owned pages", nodes of kind Page, so `id` is the Page's id
  - `pending_client_pages`: Pages the business asked for that wait for the client, nodes of kind BusinessPageRequest with `permitted_tasks`
- Errors: 100, 104, 190, 200, 368 (`client_pages`); 100, 190 (`pending_client_pages`)
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/business/client_pages (`business-client-pages-m.txt`), https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/business/pending_client_pages (`business-pending-client-pages-m.txt`), https://developers.facebook.com/docs/graph-api/guides/field-expansion (`field-expansion.txt`), https://developers.facebook.com/docs/business-management-apis/business-asset-management/guides/pages (`bm-pages.txt`)
- Read: 2026-12-22
- Confirmed: no
- Not confirmed:
  - **that both lists can be read inside one request.** Each edge is shown on its own (`GET /<business>/client_pages`, `GET /<business>/pending_client_pages`); the page on nested fields warns that most of the Marketing API cannot do it on some connections
  - **the fields of a BusinessPageRequest.** No page shows them (404), nor an example. Its own `id` is that of the request, not necessarily of the Page. `parse` must accept the Page's id only where it is plainly the Page's (`page.id`), and answer an entry it cannot read with class `unknown`, never with `none`
  - how an empty list reads inside: absent, or with empty `data`. Absent must not become an error, because then `none` could never be said
  - which token: the guide asks for the token of an Admin system user for the pending list

## Error codes

The shape (`error-handling.txt`, `error-reference.txt`, `adset.txt`):

`{"error":{"message":"Invalid parameter","type":"OAuthException","code":100,"error_subcode":1885272,"error_data":{"blame_field_specs":[["daily_budget"]]},"is_transient":false,"error_user_title":"...","error_user_msg":"...","fbtrace_id":"..."}}`

- `error_subcode`, `error_data`, `is_transient`, `error_user_title` and `error_user_msg` can be missing.
- **`error_data` comes as an object or as text that holds JSON.** The error reference shows an object, the page of the
  ad set shows `"error_data": "{\"blame_field_specs\":[[\"dsa_payor\"]]}"`. Both must be read.
- `blame_field_specs` is a list of lists: `["targeting_spec","interested_in"]` is one field inside another.
- Many numbers of the error reference (1487xxx, 1885xxx, 2446xxx ...) stand there without saying whether they are a
  code or a subcode. Its own example has `"code":1487901`. So these are compared with **both** `code` and
  `error_subcode`.
- Meta says that only the numbers may be used, not the text of the message.

| Code | Subcode | Meaning | Class | Page |
| --- | --- | --- | --- | --- |
| 102 | | session key invalid | `auth` | `error-reference.txt` |
| 104 | | incorrect signature | `auth` | `error-reference.txt` |
| 457 | | the session has an invalid origin | `auth` | `ad-account.txt`, `business-adaccount-m.txt` |
| 190 | none, 458, 459, 460, 463, 464, 467, 492 | token invalid: app removed, check of the person, password changed, expired, not confirmed, invalid, no role at the Page | `auth` | `error-handling.txt` |
| 459, 483 | | as a code of their own on `/me/accounts`: session invalid | `auth` | `user-accounts.txt` |
| 17 | 1885172 | account cap changed more than 10 times a day | `quota` | `rate-limiting.txt` |
| 3979 | | no more ad accounts allowed for this business | `quota`, code `account_limit` | `business-adaccounts.txt` |
| 4 | none or any; 1504022, 1504039 | too many calls by the app; the two subcodes from `insights` | `rate` | `rate-limiting.txt`, `insights-errors.txt` |
| 17 | none, or any but 1885172 | too many calls by the user of the token | `rate` | `error-handling.txt`, `graph-rate-limiting.txt` |
| 17 | 2446079 | too many calls for the account. Blocked 300 s in the limited tier, 60 s in the full one | `rate` | `rate-limiting.txt` |
| 32 | | too many calls to a Page with a person's token | `rate` | `graph-rate-limiting.txt` |
| 341 | | application limit reached | `rate` | `error-handling.txt` |
| 613 | none | too many calls; without subcode it is Meta's guard against abuse | `rate` | `rate-limiting.txt` |
| 613 | 1487742 | too many calls from this account | `rate` | `rate-limiting.txt` |
| 613 | 5044001 | over 100 changes a second | `rate` | `rate-limiting.txt` |
| 613 | 4841018 | same object changed again within 30 s | `rate`, wait 30 s | `rate-limiting.txt` |
| 613 | 1487632 | an ad set's budget changed more than 4 times an hour | `rate`, wait 1 h | `rate-limiting.txt` |
| 613 | 1487225 | too many ads made for the daily spending limit | `rate` | `rate-limiting.txt` |
| 613 | 1996, or any other | the app's number of requests changed in an unusual way (1996) | `rate` | `graph-rate-limiting.txt` |
| 80000 | 2446079 | `insights` | `rate` | `graph-rate-limiting.txt` |
| 80001, 80002 | | Page calls; Instagram | `rate` | same |
| 80003, 80004 | 2446079 | custom audiences; ads management | `rate` | same |
| 80005 | | **lead forms** | `rate` | same, `page-leadgen-forms.txt` |
| 80006, 80008, 80009, 80014 | | Messenger; WhatsApp; catalogue; catalogue batch | `rate` | same |
| 80007, 80010 to 80013 | | on no page; `rate` by the spec's range | `rate` | none |
| 3 | | the app lacks the ability | `permission` | `error-handling.txt` |
| 10, 200 to 299 | | right missing or taken away; 270 the app has development access only; 294 `ads_management` missing | `permission` | `error-handling.txt`, `ad.txt`, `error-reference.txt` |
| 200 | 5258001 to 5258007, 5258009 | our app was blocked or put to sleep by Meta | `permission` | `error-reference.txt` |
| 100 | 3191001 | `insights` refused for lack of rights | `permission` | `insights-errors.txt` |
| 415 | | second factor needed | `permission` | `business-adaccounts.txt` |
| 1815694, 1815199, 2708008 | | no right for this action; no access to the Instagram account; not cleared for political ads | `permission` | `error-reference.txt` |
| 3980 | | an account of our business is in bad standing | `permission` | `business-adaccounts.txt` |
| 368 | | blocked for breaking the rules, or "deemed abusive" | `policy` | `error-handling.txt`, `ad-account.txt` |
| 500 | | the message contains banned content (creating an ad) | `policy` | `account-ads.txt` |
| 1404078, 2859015 | | temporarily blocked from this action | `policy` | `error-reference.txt` |
| 1404163 | | no longer allowed to advertise | `policy` | `error-reference.txt` |
| 2490427, 2490468 | | the ad was rejected in review; a new ad is needed | `policy` | `error-reference.txt` |
| 23007 | | the credit card cannot be the account's main payment method (creating an account) | `billing` | `ad-account.txt`, `business-adaccount-m.txt` |
| 803 | | "Some of the aliases you requested do not exist: <id>" | `notFound` | `commerce-orders.txt` |
| 100 | 33 | "Unsupported ... request": not there, no right, or not possible here | `notFound` | `error-reference.txt`, `access-verification.txt` |
| 506 | | the same post twice | `conflict` | `error-handling.txt` |
| 3936, 3944 | | asked for already; our business has it already | `conflict` | `business-adaccounts.txt`, `business-owned-pages-m.txt` |
| 6200, 6202 | | the account has a dataset already | `conflict` | `account-adspixels.txt` |
| 1 | none, or any but 99 | unknown, perhaps for a short time | `transient` | `error-handling.txt` |
| 1 | 99 | wrong `level` in a request for figures | `invalid` | `error-reference.txt` |
| 3902 | | technical fault, the new ad account was not created; try again | `transient` | `ad-account.txt`, `business-adaccount-m.txt` |
| 2 | none, 1504038, 1504043, 1504044, or any but the two below | service down; `insights` timed out (ask for fewer days when repeating), passing fault, unknown fault | `transient` | `error-handling.txt`, `insights-errors.txt` |
| 2 | 1504041, 1504042 | breakdown or own metric that does not fit | `invalid` | `insights-errors.txt` |
| below 0 | | faults inside Meta; the subcode says more. -2/2490547 and -3/1504045 only for asynchronous reports | `transient` | `error-reference.txt`, `insights-errors.txt` |
| 100 | 1487534 | **too much data**: fewer days or objects | `invalid`, code `100/1487534` | `insights-bp.txt` |
| 100 | 1504018 | `insights` timed out: fewer days | `invalid`, code `100/1504018` | `insights-errors.txt` |
| 100 | 1349016 | the key against repeats is malformed, or was used with other contents | `invalid` | `idempotent.txt` |
| 100 | 3858079, 3858081 | payor or beneficiary missing (European Union) | `invalid` | `adset.txt` |
| 3858152, 3858634, 3858636 | | payer or beneficiary missing: the ad's ad set (3858152); Thailand, Australia, Malaysia, Brazil, securities in the US (the other two) | `invalid` | `error-reference.txt`, `adset.txt` |
| 100 | other | a field is wrong | `invalid` | `error-reference.txt` |
| 105, 2500, 2635, 2642, 3001, 3018 | | too many parameters; request cannot be read; version no longer served; cursor invalid; query invalid; start over 37 months ago | `invalid` | `account-insights.txt` |
| 1885272, 1885650, 1487901, 2238055 | | budget too low | `invalid` | `error-reference.txt` |
| 1885621 | | budget on campaign and ad set at once | `invalid` | `error-reference.txt` |
| 1487007, 1487033 | | the ad set has ended; the end is not in the future | `invalid` | `error-reference.txt` |
| 1487056, 1487566, 1885088 | | ad set or campaign deleted, ad archived: only the name can change | `invalid` | `error-reference.txt` |
| 1487990 | | too many archived ads | `invalid` | `error-reference.txt` |
| 194, 2607, 2641, 2695 | | required field missing; currency not usable for ads; place restricted; limit of ad sets in an iOS 14 campaign | `invalid` | `account-ads.txt`, `error-reference.txt`, `account-adsets.txt` |
| 300 | | "Edit failure", no cause named | `unknown` | `campaign.txt` |
| 1150, 5000, 3910001 | | "unknown"; "experiencing some trouble" | `unknown` | `ad-account.txt`, `error-reference.txt` |
| any other | | a code in no row above, with status 4xx (the spec's rule) | `invalid` | none |

Pages of the table: `error-reference.txt` https://developers.facebook.com/documentation/ads-commerce/marketing-api/error-reference;
`error-handling.txt` https://developers.facebook.com/docs/graph-api/guides/error-handling/;
`rate-limiting.txt` https://developers.facebook.com/documentation/ads-commerce/marketing-api/overview/rate-limiting;
`graph-rate-limiting.txt` https://developers.facebook.com/docs/graph-api/overview/rate-limiting/;
`insights-errors.txt` https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/error-codes;
`access-verification.txt` https://developers.facebook.com/documentation/development/release/access-verification (kept by Meta for reference only, see 100/33);
`commerce-orders.txt` https://developers.facebook.com/documentation/ads-commerce/commerce-platform/best-practices/orders;
`idempotent.txt` https://developers.facebook.com/documentation/ads-commerce/marketing-api/idempotent-requests. The others are named at
their operation. The classes are our reading of the meanings, not Meta's words. Read on 2026-12-22.

Named questions:

- **Can 4, 17, 32, 613 and 80000 to 80014 carry `is_transient` true?** Not confirmed, and not excluded. The page on
  troubleshooting describes the mark in general and names no code
  (https://developers.facebook.com/documentation/ads-commerce/marketing-api/troubleshooting, `troubleshooting.txt`). The only full example of
  a rate error (80001, `graph-rate-limiting.txt`) has no such member. The error guide calls 4, 17 and 341 "temporary", so
  the mark would not be surprising. The settled order (the named codes first) is right in both cases.
- **What exactly does 803 mean?** Found on one page only, for an id in the path of an order interface: Meta could not
  resolve the id or alias. No page says it for a campaign, a lead or an account, and none says that it can never mean
  a missing right. That it "certainly" means absence is the plan's reading.
- **What exactly does 100/33 mean?** Three things at once: not there, no right, or not possible here. The error reference
  explains it with a missing right (token not assigned to the account). The full text, "does not exist, cannot be loaded due to missing
  permissions, or does not support this operation", stands on the page on access verification, for code 100 without a
  subcode. **The cause named there is gone:** the page says at its top that Access Verification is no longer required and that the
  rest is kept for reference; since October 2026 calls are no longer refused for it
  (https://developers.facebook.com/blog/post/2026/10/09/retiring-access-verification-for-tech-provider-apps, `access-verification-retired.txt`). Business
  Verification and App Review are still needed. So 100/33 never proves absence, and our Tech Provider status does not explain it.
- **Payment subcodes.** No subcode, but one code: **23007** on creating an ad account (`ad-account.txt`,
  `business-adaccount-m.txt`), a credit card that cannot be the main payment method. No page gives a payment error for campaigns,
  ad sets, ads or reading. Ads can be made without a payment method, they are only not
  delivered (`ad-account.txt`, field `funding_source`). A payment problem is read from the account (`account_status`
  3, 8, 9; `disable_reason` 3 RISK_PAYMENT; no `funding_source`) and from an ad (`PENDING_BILLING_INFO`). The codes 2300011
  (payment method missing) and 2300058 (prepaid balance used up) belong to the marketing messages in Messenger (`ig-mm-ref.txt`), another
  interface. No other payment code must be invented.
- **Policy subcodes.** 368, 500 and the five long numbers above. A rejected ad is not an error of a request: it is read later from
  `effective_status` `DISAPPROVED` and `ad_review_feedback`.
- **Codes of lead forms.** 80005 for the rate; 100, 105, 190, 192 (phone number), 200, 368 on the edge. The limit for
  reading leads per Page and day has no code of its own on the page.
- **The unit of `estimated_time_to_regain_access`** is **minutes** (`graph-rate-limiting.txt`, twice). The header is
  `X-Business-Use-Case-Usage` in the description and the example; other passages shorten it to `X-Business-Use-Case`. Its value is
  JSON: `{"<business object id>":[{"type":"ads_management","call_count":95,"total_cputime":20,"total_time":20,"estimated_time_to_regain_access":19,"ads_api_access_tier":"standard_access"}]}`,
  up to 32 objects. `X-Ad-Account-Usage` has `reset_time_duration` in **seconds**: another unit, never to be mixed up.

Page differs:

- The spec takes every 100 except 100/33 as `invalid`; 100/3191001 is a missing right.
- The spec takes every 1 and 2 as `transient`; 1/99, 2/1504041 and 2/1504042 are faults in the request and stay wrong
  however often they are repeated.
- `-1` alone is in the spec; the page speaks of all numbers below 0.

Not confirmed: the HTTP status that belongs to each code (no page says it); the code for a wrong `appsecret_proof`.

## Tables

| Table | Page | Read |
| --- | --- | --- |
| Currencies | https://developers.facebook.com/documentation/ads-commerce/marketing-api/currencies (`currencies.txt`) | 2026-12-22 |
| Time zones | https://developers.facebook.com/docs/marketing-api/reference/ad-account/timezone-ids (`timezones.txt`) | 2026-12-22 |
| Languages | no page holds the list; single numbers stand on the pages named below | 2026-12-22 |

- **Currencies.** 66 rows of name, code and offset. Offset 1 (whole units): CLP, COP, CRC, HUF, ISK, IDR, JPY, KRW, PYG,
  TWD, VND, the same eleven as in the spec. All 55 others have offset 100, BHD and JOD too, although they have three decimals
  (KWD is not on the page). The page still lists codes that are no longer money (BGN, HRK, LTL, LVL, SKK, VEF) and
  FBZ ("credits"), which is no currency at all.
- **Time zones.** 480 rows, numbers 0 to 479, each once. **The number follows the name**: `TZ_AMERICA_NEW_YORK` 7,
  `TZ_AMERICA_CHICAGO` 6, `TZ_AMERICA_LOS_ANGELES` 1, `TZ_EUROPE_LONDON` 58.
  - Left out by the plan: `TZ_UNKNOWN` (0) and the zones that are no place (`TZ_ETC_*`, `TZ_UTC`, `TZ_GMT`, `TZ_CET`, `TZ_EST5EDT` and like).
  - Some places have two numbers, an old and a new name: Kolkata 71 and Calcutta 476, Kathmandu 145 and Katmandu 477,
    Buenos Aires 10 and 479, Nuuk 478 and Godthab 226, Indianapolis 233 and 241, Istanbul 134 (Europe) and 321 (Asia),
    Nicosia 45 (Asia) and 413 (Europe). The page does not say which one Meta prefers.
  - Only under an old name: Kyiv (`TZ_EUROPE_KIEV` 137), Kanton (`TZ_PACIFIC_ENDERBURY` 445).
  - Places of `zone.tab` that Meta does not have at all: `America/Ciudad_Juarez`, `America/Coyhaique`.
  - `_` in Meta's names stands for `/`, `_` and `-` alike, so the names are matched against a list of IANA names, not
    turned back by a rule. `Intl.supportedValuesOf('timeZone')` in Node gives old names for some (`Asia/Calcutta`), so it is no complete list.
- **Languages.** Meta says to look the numbers up with `GET /search?type=adlocale` (`targeting-search.txt`). On a page stand only:

  | Number | Language | Page |
  | --- | --- | --- |
  | 6 | English (US) | `targeting-search.txt`; https://developers.facebook.com/documentation/ads-commerce/marketing-api/multi-language-ads (`multi-language-ads.txt`) |
  | 24 | English (UK) | the same two |
  | 51 | English (Upside Down), a joke language, never to be used | `targeting-search.txt` |
  | 5 | German | https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/advanced-targeting (`languages.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding-and-optimization/bid-multiplier (`bid-multiplier.txt`) |
  | 9, 44 | French: in an example the two stand together under the label "french"; which is which is not said | `multi-language-ads.txt` |

  Not on any page: Spanish, Italian, Portuguese and every other language. The limit of languages in one ad set is 50 on
  `languages.txt` and "90 (50 recommended)" on `targeting-restr.txt`; 50 satisfies both.

## Notification

### Lead notification

- Method and path: Meta sends `POST` with JSON to our address
- Body:
  - `{"object":"page","entry":[{"id":153125381133,"time":1438292065,"changes":[{"field":"leadgen","value":{"leadgen_id":123123123123,"page_id":123123123,"form_id":12312312312,"adgroup_id":12312312312,"ad_id":12312312312,"created_time":1440120384}}]}]}` (Meta's own example)
  - `entry` holds several Pages, `changes` several leads; up to 1,000 updates in one notification, not guaranteed
  - `entry[].id` is the id of the Page, `value.page_id` too; ids can be bare numbers or strings. A lead id has 15 to 17 digits, so the body must be read without losing digits
  - `created_time` and `time` are whole seconds; `time` is when the notification was sent
  - `adgroup_id` is "The ID of the ad group that the lead is part of"; there is no answer of the person in the notification
- Header: `X-Hub-Signature-256: sha256=<hex>`; HMAC-SHA256 of the body with the app secret, lower-case hexadecimal digits. Meta makes it over the text it sends, in which other letters are escaped (`\u00e4`): so over the raw bytes, never over a body that was read and written again
- Answer: status 200. Else Meta sends again at once and with growing gaps for 36 hours; the same lead can come twice
- Errors: a notification without a valid signature is not from Meta
- Page: https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-leadgen/ (`webhooks-leadgen.txt`), https://developers.facebook.com/docs/graph-api/webhooks/getting-started/ (`webhooks-start.txt`), https://developers.facebook.com/docs/graph-api/webhooks/reference/page/ (`webhooks-page.txt`), https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks (`webhooks-security.txt`: lower-case digits, escaped text)
- Read: 2026-12-22
- Confirmed: yes
- Not confirmed: that `entry[].id` and `value.page_id` are always equal (in Meta's example they differ, but its numbers are invented; the entry's id is the one the notification is about); whether a test lead is marked; the note on escaped text stands on the page of Messenger, not on that of Pages
