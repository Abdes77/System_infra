# What goes to Meta and what comes back

Track TADF. The fixtures and the code of `packages/ads-wire-meta` are written from this document. The part on
reading, the error codes and the tables were read on 22 December 2026 (TADFS01a), the part on changing and the open
points on the same day (TADFS01b), for version v27.0.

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
  - whether `amount_spent` starts again when an account gets its **first** cap. When a cap is changed it does not ("Open points")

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

## Changing

Read on 2026-12-22 (TADFS01b), for v27.0. Holds for all changes:

| Point | What the page says | Page |
| --- | --- | --- |
| Address, token | as for reading: `https://graph.facebook.com/v27.0/...`, and only this host | the pages of each operation |
| Body | Meta's references show form fields (`-F`), the guides on lead ads, call ads and leads show JSON with `Content-Type: application/json`. **JSON is shown for `campaigns`, `adsets`, `ads`, `adcreatives` and `leadgen_forms`**; for the other changes it is not shown | https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/create (`leads-creating.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/call-ads (`call-ads.txt`) |
| Key against repeats | header `X-Client-Idempotent-Key`: 1 to 128 characters of `a-z A-Z 0-9 - _`, kept 7 days, one key per request **in the whole account** (a campaign and its ad set need two keys). Only for `POST` to `/campaigns`, `/adsets`, `/ads`, `/adcreatives`; every other change ignores it, batches must not have it | https://developers.facebook.com/documentation/ads-commerce/marketing-api/idempotent-requests (`idempotent.txt`) |
| What a repeat gives | the first answer, or only the id; if the first one failed and made nothing, it is tried as new; **if the first one failed with an error that is not transient but did make the object, the repeat gives the same error**, so an error on a repeat does not prove that nothing exists; the same key with other contents: 100/1349016, nothing is made. Two at the same time: one can fail, repeat it | same |
| Budget and bid, unit | the smallest unit of the account's currency (cents of USD, whole yen), as a whole number | https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/overview/budgets (`budgets.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets (`account-adsets.txt`, `bid_amount`) |
| **Account cap, unit** | **whole units with decimals (`23.50`): another unit than budgets and bids** | https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account (`ad-account.txt`) |
| Success | creating: `{"id":"..."}`; changing: `{"success":true}`. The references of creating also name a member `success`, no example shows it | the pages of each operation |

### createCampaign

- Method and path: `POST /act_<account id>/campaigns`
- Fields:
  - `name` string; no greatest length on the page
  - `objective` enum: `OUTCOME_LEADS`, `OUTCOME_TRAFFIC` (also `_APP_PROMOTION`, `_AWARENESS`, `_ENGAGEMENT`, `_SALES`). The old names without `OUTCOME_` are deprecated since v17.0, though still in examples
  - `status` enum: only `ACTIVE` and `PAUSED` when creating. No default is named, so always sent
  - `buying_type` string: `AUCTION` (default) or `RESERVED`
  - `special_ad_categories` list, **required**: `NONE`, `EMPLOYMENT`, `HOUSING`, `FINANCIAL_PRODUCTS_SERVICES` (since 14 January 2025 in place of `CREDIT`), `ISSUES_ELECTIONS_POLITICS`, `ONLINE_GAMBLING_AND_GAMING`; an empty list also means none
  - `special_ad_category_country` list of two-letter codes; must be set with any category; left out, Meta takes the tax country of the account for housing, employment and finance
  - `daily_budget` int64, smallest unit; on the campaign or on the ad sets, never both
  - `bid_strategy` enum: `LOWEST_COST_WITHOUT_CAP`, `LOWEST_COST_WITH_BID_CAP`, `COST_CAP`, `LOWEST_COST_WITH_MIN_ROAS`. **Always sent: the page calls `LOWEST_COST_WITH_BID_CAP` the default when none is named**
  - limits: at most 200 ad sets in a campaign; above 70 the bid strategy cannot be changed any more
  - `is_adset_budget_sharing_enabled` boolean: required since v24.0 when the budget is on the ad sets, not needed with a budget on the campaign; the reference's own example sends `0`
  - header `X-Client-Idempotent-Key`
- Answer: `{"id":"4001"}`
- Errors: 100, 190, 200, 300, 613, 2635, 80004; 100/1349016 (key); 2238055 (budget too low for all ad sets); 4834002, 4834005, 4834011 (budget sharing: together with a campaign budget, without a bid strategy, not named); 2708008 (not cleared for politics)
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/campaigns (`account-campaigns.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign-group (`campaign-md.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category (`special-ad-category.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/guides/advantage-campaign-budget (`adset-budget.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/guides/adset-budget-sharing (`adset-sharing.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/idempotent-requests (`idempotent.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Page differs:
  - `start_time` and `stop_time` stand in the list of fields one can send, but the same page says of both that they are read only on a campaign. So they are not sent, as the spec says
  - a day may cost up to **75 %** more than the daily budget since v24.0 (a week from Sunday to Saturday never more than 7 times); the page on budgets still says 25 % (https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version24.0, `v24-m.txt`). The design's 1.75 is right
- Not confirmed: the greatest length of `name`; that Meta takes a budget on the campaign together with `is_adset_budget_sharing_enabled` 0 (only `true` is refused by a named code)

### createAdGroup

- Method and path: `POST /act_<account id>/adsets`
- Fields:
  - `name` string, at most 400 characters, required; `campaign_id`; `status` `ACTIVE` or `PAUSED`
  - `billing_event` `IMPRESSIONS` (allowed for every goal below)
  - goal, with `destination_type`, `optimization_goal`, `promoted_object`:

    | Our goal | Objective | `destination_type` | `optimization_goal` | `promoted_object` |
    | --- | --- | --- | --- | --- |
    | leads | `OUTCOME_LEADS` | `ON_AD` | `LEAD_GENERATION` | `{"page_id":"3001"}`, required |
    | calls | `OUTCOME_LEADS` | `PHONE_CALL` | `QUALITY_CALL` | `{"page_id":"3001"}` |
    | sales, visits | `OUTCOME_TRAFFIC` | `WEBSITE` | `LINK_CLICKS` | none |

  - `bid_amount` integer, smallest unit; **required** when the campaign's strategy is `LOWEST_COST_WITH_BID_CAP` or `COST_CAP`; at least 2 US cents (or of like value) with `IMPRESSIONS`. **For one result (one click, one lead), not for 1,000 impressions**: see "Page differs"
  - `end_time`, `start_time` datetime with offset, such as `2015-03-12 23:59:59-07:00`; the example of a change has `2013-10-02T00:00:00-0700`. **`end_time` 0 means no end: never sent**
  - `targeting`, required, with at least one place:
    - `geo_locations`: `countries` `["US"]`; `regions` `[{"key":"3847"}]` (at most 200); `cities` `[{"key":"2430536"}]` (at most 250; `radius` 17 to 80 km with `distance_unit`); `zips` `[{"key":"US:94304"}]` (at most 50,000); `custom_locations` `[{"latitude":36,"longitude":-121,"radius":5,"distance_unit":"kilometer"}]` (at most 200; 1 to 80 km). **The unit is miles unless named**
    - `excluded_geo_locations`: the same members
    - `age_min` from 13, default 18; `age_max` at most 65, which means 65 and older; `genders` `[1]` men, `[2]` women, left out for all
    - `locales`: list of Meta's numbers, at most 50; `flexible_spec` `[{"interests":[{"id":"6003107902433"}]}]`
    - `targeting_automation` `{"advantage_audience":0}`: must be named since v23.0
    - `user_age_unknown` boolean: people on WhatsApp whose age Meta does not know; **left out it counts as true** where the place "WhatsApp Status" is included
    - `location_types` must **not** be sent (1870199); the only meaning left is people who live in or were recently in the place
  - `dsa_payor`, `dsa_beneficiary` strings, at most 512 characters, see "Open points"
  - `regional_regulated_categories`, `regional_regulation_identities`: the like for Taiwan, Singapore, Thailand, Australia, Malaysia, Brazil and securities in the US, see "Open points"
  - header `X-Client-Idempotent-Key`
- Answer: `{"id":"5001"}`
- Errors: 100, 190, 200, 368, 900, 2635, 2641 (place restricted), 2695, 80004; 100/1349016 (key); 100/3858079, 100/3858081, 3858634, 3858636 (payor or beneficiary); 100/1815946 (`radius` with several places); 1870199 (`location_types`); 1487033 (end not in the future); 1885204 (a bid where it must be automatic); 1885621 (budget on both)
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets (`account-adsets.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign (`adset-md.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign-group (`campaign-md.txt`, the table of goals); https://developers.facebook.com/documentation/ads-commerce/marketing-api/call-ads (`call-ads.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/create (`leads-creating.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/basic-targeting (`basic-targeting-md.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/targeting-expansion/advantage-audience (`adv-audience.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/overview/billing-events (`billing-events.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/error-reference (`error-ref-md.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Page differs:
  - **what `bid_amount` counts.** The reference says two things in one field: the most one pays "for a result based on your `optimization_goal`", and that with `IMPRESSIONS` as billing event the amount is "per 1,000 occurrences" (`account-adsets.txt`, `adset-md.txt`). The guide on exactly our case, `IMPRESSIONS` with `LINK_CLICKS` and `bid_amount=150`, calls it the "value you place on the optimization goal, specified in cents" (https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/guides/optimized-cost-per-mille, `ocpm.txt`); the guide on bid strategies has a cap of 3 USD as `300`, without saying for what (`bid-strategy.txt`). We follow the first guide: the amount for one click goes out as it is, never times 1,000. For the live check
  - **the shop is not opted out here.** The spec does it on the ad set; Meta's switch `destination_spec` stands on the creative (see createAd and "Tables")
  - `PHONE_CALL` is not in the reference's list of `destination_type`, but in the guide on call ads and in the table of goals. The table names `page_id` for calls under leads and sales, and nothing under traffic; the guide on call ads sends no `promoted_object` at all. We send the Page
  - the guides on lead ads and call ads call `bid_amount` required; the reference requires it only with a cap or target
  - the page warns that `radius` with several places can give 100/1815946 and advises one ad for each place
- Not confirmed:
  - a city without `radius`: the page says to name `key`, `radius` and `distance_unit`, and shows no example without
  - `WEBSITE` with `OUTCOME_TRAFFIC` and `LINK_CLICKS`: the table of goals has the pair with `destination_type` empty and an app as promoted object; the restrictions on the ad set's page name "Website" for traffic
  - the shortest run: a daily budget **on the ad set** needs more than 24 hours between start and end; for a budget on the campaign nothing is said
  - whether interests are widened for link clicks although nothing asks for it: v19.0 says `targeting_optimization` is no longer accepted there and speaks of goals with no way out (https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version19.0, `v19-m.txt`); the page on detailed targeting says it is off by default (`adv-detailed.txt`)
  - whether `COST_CAP` works with `QUALITY_CALL`: the table of bid strategies only has the old objectives (https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/overview/bid-strategy, `bid-strategy.txt`)

### createAd

- Method and path: `POST /act_<account id>/ads`, with the creative inside
- Fields:
  - `name` string, required; `adset_id`; `status` `ACTIVE` or `PAUSED` (the guide on Advantage+ says left out means `PAUSED`; always sent)
  - `creative` object, required: a `creative_id`, or the whole creative as here
  - `creative.name` at most 100 characters
  - image ad: `creative.object_story_spec` `{"page_id":"3001","link_data":{"link":"https://example.com/l/abc","message":"Main text","name":"Headline","description":"Short text","image_hash":"<hash>","call_to_action":{"type":"LEARN_MORE","value":{"link":"https://example.com/l/abc"}}}}`. `link` must be the same as the button's
  - video ad: `{"page_id":"3001","video_data":{"video_id":"8001","image_hash":"<hash>","title":"Headline","message":"Main text","link_description":"Short text","call_to_action":{"type":"LEARN_MORE","value":{"link":"https://example.com/l/abc"}}}}`. The still is `image_hash` or `image_url`; `link_description` needs a button
  - lead form: `link_data.link` `https://fb.me/` and `call_to_action` `{"type":"SIGN_UP","value":{"lead_gen_form_id":"9001"}}`; allowed buttons `APPLY_NOW`, `DOWNLOAD`, `GET_QUOTE`, `LEARN_MORE`, `SIGN_UP`, `SUBSCRIBE`. With a video the button's `value` holds `link` and `lead_gen_form_id`
  - call: `call_to_action` `{"type":"CALL_NOW","value":{"link":"tel:+16505551212"}}`; `link_data.link` is a page of the business. **The number must be of the country the ad is shown in**
  - buttons of `callToAction`: `LEARN_MORE`, `CONTACT_US`, `GET_QUOTE`, `BOOK_NOW`, `CALL_NOW`, `SHOP_NOW`, `SIGN_UP`: all in the reference's list
  - a link has at most 1,000 characters. The lengths of title (25) and text (90) on the page are advice
  - `creative.degrees_of_freedom_spec.creative_features_spec`: one entry per change by Meta, `{"enroll_status":"OPT_OUT"}`; names in "Tables"
  - `creative.contextual_multi_ads` `{"enroll_status":"OPT_OUT"}`: left out, the ad is shown together with other advertisers' ads
  - `creative.destination_spec` `{"destination_type":"WEBSITE_AND_SHOP_OPT_OUT"}`: left out, people can be sent to the shop
  - header `X-Client-Idempotent-Key`
- Answer: `{"id":"6001"}`; the ad then waits for Meta's review
- Errors: 100, 105, 190, 194, 200, 368, 500, 613, 2635, 80004; 100/1349016 (key); 3858152 (the ad set lacks beneficiary or payer); 1373054 (button); 1885029 (another Page than the ad set's); 2446383 (link missing); 613/1487225 (too many ads for the daily limit)
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/ads (`account-ads-md.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/adgroup (`adgroup-md.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-creative (`adcreative-md.txt`); https://developers.facebook.com/docs/marketing-api/reference/ad-creative-link-data/ (`link-data.txt`); https://developers.facebook.com/docs/marketing-api/reference/ad-creative-video-data/ (`video-data.txt`); https://developers.facebook.com/docs/marketing-api/reference/ad-creative-link-data-call-to-action/ (`link-data-cta.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/create (`leads-creating.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/call-ads (`call-ads.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/creative/advantage-creative/get-started (`creative-adv-start.txt`, an ad with the creative and its switches inside); https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version26.0 (`v26-m.txt`) and version27.0 (`v27-m.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Page differs:
  - for leads the text says the link can only be `https://fb.me/`; the examples beside it send `http://fb.me/`. We follow the text
  - `link` must equal the button's link, but the guide on call ads has a web page in one and `tel:` in the other
- Not confirmed:
  - **that one space as description stops Meta from taking a text from the website, in `link_data` and `video_data`.** Meta says it for ads with several texts only: a missing description is taken from the link, and a single space is the way to leave it blank (https://developers.facebook.com/documentation/ads-commerce/marketing-api/ad-creative/asset-feed-spec/options, `creative-options.txt`). The references of `link_data` and `video_data` say nothing about it
  - that `destination_spec` is taken inside `POST /ads`: the change log names only `/adcreatives`, and the reference of the creative does not list the field
  - that every name in "Tables" is accepted as `OPT_OUT`; the reference of creating lists only seven names (`account-adcreatives-md.txt`)
  - whether `CALL_NOW` is shown in Facebook Stories: the page says it is not supported there, not what happens
  - on Instagram: without an Instagram account in the creative Meta may use the Page's (track TADF2)

### uploadImage

- Method and path: `POST /act_<account id>/adimages`
- Fields:
  - `bytes`: the image as base64 text; or `copy_from` with another account and hash. No link
  - `name`: **not in the list of fields**; the page only says that the file name must have an ending such as `sample.jpg`. A stored name has at most 100 characters
  - greatest size: found nowhere for this path; 8 MB for an image inside a creative (`image_file`)
- Answer: `{"images":{"photo.jpg":{"hash":"02bee5277ec507b6fd0f9b9ff2f22d9c","url":"https://example.com/i","name":"photo.jpg","width":1200,"height":1200}}}`: a map with one member; its key is not explained. `url_256_height` and `url_256_width` come as text
- Errors: 100, 190, 200, 368, 613, 80004
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adimages (`adimages.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-image (`adimages-ref.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Page differs: the spec sends `name`; the page does not list it. Its example with `bytes` sends nothing else
- Not confirmed: that `name` is accepted or needed; JSON as body (the example is a form); which key the map has when only `bytes` is sent; that the same picture gives the same hash (the page says the hash identifies the image, so a repeat should do no harm)

### uploadVideo

- Method and path: `POST /act_<account id>/advideos`
- Fields: `file_url` string (no description on this page); `name` string, the name in the library; `title` less than 255 characters. The guide says of a link: http or https, public, no sign-in
- Answer: `{"id":"8001"}`. The reference's list has `id`, `video_id`, `success`, `upload_session_id` and more: read `id`, else `video_id`
- Errors: 100, 190, 200; 389 (the file cannot be fetched from the link), 351, 352 (format not supported), 382 (too small), 6000, 6001 (try again), 222
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/advideos (`advideos-md.txt`); host: https://developers.facebook.com/docs/video-api/overview (`video-overview.txt`); the guide: https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/videoads/fbvideoads (`fbvideoads-md.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Page differs: Meta's present guide for video ads uses another way in three steps: `POST /act_<id>/video_ads?upload_phase=start`, then a request to `rupload.facebook.com` with `file_url` as a header, then `upload_phase=finish`. The reference still has `/advideos` with `file_url`, in one request. We keep it: one operation is one request, and no second host is needed
- Not confirmed: a whole example of `/advideos` with `file_url` and its answer (none is shown on a page still online); how long Meta needs the link to stay open; that `/advideos` stays, now that the guide has left it

### setStatus

- Method and path: `POST /<campaign id>`, `POST /<ad set id>`, `POST /<ad id>`
- Fields: `status` enum `ACTIVE`, `PAUSED`, `ARCHIVED`, `DELETED`. At most 100,000 archived campaigns, ad sets and ads each in an account
- Answer: `{"success":true}`
- Errors: campaign: 100, 190, 200, 613, 801, 2635, 80004; for all: 613/4841018 (same object changed within 30 s), 1487990 (too many archived ads), 1487056, 1487566, 1885088 (already archived or deleted), 1487007 (the ad set has ended)
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign-group (`campaign-md.txt`, Updating); https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/manage-campaigns (`manage-campaigns.txt`, `PAUSED`, `ACTIVE`, `ARCHIVED`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/best-practices/manage-your-ad-object-status (`object-status.txt`, `ARCHIVED` for an ad); https://developers.facebook.com/documentation/ads-commerce/marketing-api/creative/advantage-creative/get-started (`creative-adv-start.txt`, `ACTIVE` for an ad)
- Read: 2026-12-22
- Confirmed: yes
- Page differs:
  - the pages of the ad set and the ad still show the old names `campaign_status` and `adgroup_status` in their examples of a change; their lists of fields and the newer guides have `status`
  - one guide says an archived campaign can be set back to `ACTIVE`, the page on states says it can only be deleted. We never set anything back
- Not confirmed: the answer for an ad set and an ad (their pages list no answer of a change; a campaign's does)

### setBudget

- Method and path: `POST /<campaign id>`
- Fields: `daily_budget` int64, smallest unit: `2000` is 20.00 USD, and 2,000 yen
- Answer: `{"success":true}`
- Errors: 100, 190, 200, 613, 801, 2635, 80004; too low: 1885272, 1885650, 2238055, 1487901; 1885621 (budget on campaign and ad set); 613/4841018 (within 30 s)
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign-group (`campaign-md.txt`, Updating); https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/manage-campaigns (`manage-campaigns.txt`, the request); https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/overview/budgets (`budgets.txt`, the unit); https://developers.facebook.com/documentation/ads-commerce/marketing-api/overview/rate-limiting (`rate-limiting.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Not confirmed:
  - whether the limit of 4 changes an hour (613/1487632) also holds for a campaign: the page names ad sets only. Treat it as if it did
  - when lowering, an ad set's new budget must be at least 10 % above what is spent already (https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign, `adset-md.txt`); for a campaign it is not said
  - the least budget: the page gives examples in USD for ad sets (0.50 a day for impressions, twice that in many countries; with a bid cap at least the bid) and says they can change. The account can be asked (`/act_<id>/minimum_budgets`); the wire has no operation for it

### setEndDay

- Method and path: `POST /<ad set id>`
- Fields: `end_time` datetime with offset: `2027-01-31T23:59:59-0500`. 0 takes the end away: never sent
- Answer: `{"success":true}`
- Errors: 100, 190, 200, 80004; 1487033 (the end is not in the future), 1487056 (deleted), 613/4841018
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign (`adset-md.txt`, "To update the `end_time` of an ad set"); read only on the campaign: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign-group (`campaign-md.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Not confirmed: the answer (the page shows the request only); the list of errors is that of creating an ad set. Whether an ad set that has ended runs again with a later end: the error text of 1487007 advises exactly that

### setBid

- Method and path: a new amount: `POST /<ad set id>`; taking the cap away: `POST /<campaign id>`
- Fields:
  - ad set: `bid_amount` integer, smallest unit (`300` is 3.00 USD), for one result and not for 1,000 impressions, although the reference says both: see createAdGroup, "Page differs"
  - campaign: `bid_strategy` `LOWEST_COST_WITHOUT_CAP`
- Answer: `{"success":true}`
- Errors: ad set: 100, 190, 200, 80004, 613/4841018; campaign: 100, 190, 200, 613, 801, 2635, 80004; 1885204 (bid must be automatic); 4834006 (strategy locked by budget sharing)
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign (`adset-md.txt`, Updating, `bid_amount=200`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/overview/bid-strategy (`bid-strategy.txt`, `bid_amount=300` for 3 USD); https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign-group (`campaign-md.txt`, Updating, `bid_strategy`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/guides/advantage-campaign-budget (`adset-budget.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Not confirmed:
  - an example of going from a cap to `LOWEST_COST_WITHOUT_CAP` on a campaign. The guide shows the change between `COST_CAP` and `LOWEST_COST_WITH_BID_CAP`, with the amounts in `adset_bid_amounts` in the same request
  - what becomes of the ad sets' `bid_amount` when the cap is taken away
  - the way back needs `adset_bid_amounts` for every ad set (campaign reference: "required in the process of toggling campaign from autobid to manual bid"). `setBid` does not offer it. A campaign with over 70 ad sets cannot change its strategy

### setAccountCap

- Method and path: `POST /act_<account id>`
- Fields:
  - `spend_cap` **float in whole units** of the currency: "e.g. 23.50 for USD $23.50". Reading the same field gives cents
  - 0 means no cap: never sent
  - `spend_cap_action`: `reset` puts `amount_spent` back to 0, `delete` takes the cap away: never sent
- Answer: `{"success":true}`
- Errors: 100, 190, 200, 368, 80004; **17/1885172** (more than 10 changes a day); 2615 (invalid change of the account)
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account (`ad-account.txt`, Updating); https://developers.facebook.com/documentation/ads-commerce/marketing-api/overview/rate-limiting (`rate-limiting.txt`); help pages, for how it counts: https://www.facebook.com/business/help/764293677236889 (`help-cap-change.txt`), https://www.facebook.com/business/help/351253434981419 (`help-cap-set.txt`), https://www.facebook.com/business/help/1892523930869907 (`help-cap-reset.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Page differs:
  - the spec knows one limit from below, the smallest cap. The help page has a second: **a cap below what is already spent is refused.** "Spent plus more" satisfies it only if `spentMinor` is fresh: money spent between reading and writing can make a small `moreMinor` too small
  - accounts with prepaid money ("available funds") cannot have an account cap at all
- Not confirmed: the number as text (`"23.50"`) in a JSON body; the code for a cap below the spending; the smallest cap and how `amount_spent` counts after a first cap, see "Open points". A change takes about 15 minutes to work

### createLeadForm

- Method and path: `POST /<page id>/leadgen_forms`, with the **Page's token**
- Fields:
  - `name` string, required
  - `questions` list, required: `{"type":"FULL_NAME","key":"full_name"}`; `EMAIL`, `PHONE`, `CITY`, `POST_CODE` or `ZIP`; an open question is `{"type":"CUSTOM","key":"message","label":"..."}`: **the `label` is the text people read**
  - `privacy_policy` `{"url":"https://example.com/privacy","link_text":"..."}`; `link_text` at most 70 characters
  - `context_card` (first page): `{"title":"Headline","style":"PARAGRAPH_STYLE","content":["Description"]}`; `style` `LIST_STYLE` or `PARAGRAPH_STYLE`; `button_text`
  - `thank_you_page`: `title` and `button_type` **required**; `{"title":"...","body":"...","button_type":"VIEW_WEBSITE","button_text":"...","website_url":"https://example.com/thanks"}`
  - `locale` such as `EN_US`, for the built-in questions; `follow_up_action_url`; `block_display_for_non_targeted_viewer` boolean; `is_optimized_for_quality` boolean; `phone_otp_verification_type` `NOT_ENABLED`, `OTP_OPTIONAL`, `OTP_REQUIRED`
- Answer: `{"id":"9001"}`
- Errors: 100, 105, 190, 192 (phone number), 200, 368, 80005; "unknown errors" when the privacy address is invalid or `link_text` too long
- Page: https://developers.facebook.com/docs/graph-api/reference/page/leadgen_forms/ (`page-leadgen-forms.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/create (`leads-creating.txt`); rights: `ads_management`, `pages_manage_ads`, `pages_read_engagement`, `pages_show_list`, and the task `ADVERTISE` on the Page
- Read: 2026-12-22
- Confirmed: yes
- Page differs: the contract gives neither a text for the open question nor a title for the thank-you page, and Meta requires the title and shows the label
- Not confirmed: whether `privacy_policy` is required (the page does not mark it); lengths of name, title, texts and label; which of `POST_CODE` and `ZIP` belongs to which country; whether `key` comes back as `name` in `field_data` of a lead; no key against repeats here, and a form cannot be deleted, only archived

### subscribeLeads

- Method and path: `POST /<page id>/subscribed_apps`, with the **Page's token**
- Fields: `subscribed_fields` list or text, required: `leadgen`
- Answer: `{"success":true}`; Meta's example in the guide is `{"success":"true"}`, as text
- Errors: 100, 102, 104, 190, 200, 210 (user not visible), 80001
- Page: https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps/ (`page-subscribed-apps.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/quickstart/webhooks-integration (`leads-webhooks.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Page differs: the task of the person behind the token is `CREATE_CONTENT`, `MANAGE` or `MODERATE` in the reference, `ADVERTISE` in the guide on leads. We ask a Page only for `ADVERTISE` and `ANALYZE` (requestIdentity)
- Not confirmed: whether the request replaces fields another part of our app subscribed to before. The app itself must also be subscribed to `leadgen` (in Meta's dashboard), or nothing is sent

### createConversion

- Method and path: `POST /act_<account id>/adspixels`
- Fields: `name` string
- Answer: `{"id":"7700001"}`
- Errors: 100, 200, **6200** (the account has one already), **6202** (it has several)
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adspixels (`account-adspixels.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Page differs: for results of leads Meta has a kind of its own. `POST /<business id>/ads_dataset` with `name`, `ad_account_id` and `is_crm` true, which its page calls required for sending CRM events (https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/business/ads_dataset, `business-ads-dataset.txt`; 100/3858522 when the account is not the business's). **That path is only open to apps on a list of Meta's ("Allowlist required"), which one asks a Meta representative for.** `/adspixels` has no such field. A dataset can be converted by hand in Events Manager (https://developers.facebook.com/documentation/ads-commerce/conversions-api/conversion-leads-integration/crm-integration/2-getting-started-with-integration, `capi-crm-start.txt`)
- Not confirmed: that a dataset from `/adspixels` takes the events with `lead_id` and uses them; the greatest length of `name`

### sendResults

- Method and path: `POST /<dataset id>/events`
- Fields:
  - `data` list, required, at most 1,000. In each entry:
  - `event_name` string, required: a standard name (`Lead`, `Purchase`) or an own one
  - `event_time` integer, required: seconds, at most 7 days old. For leads it must be after the lead was made, or it "may be discarded"
  - `event_id` string: with `event_name` the key against doubles, within 48 hours
  - `action_source` required: `email`, `website`, `app`, `phone_call`, `chat`, `physical_store`, `system_generated`, `business_messaging`, `other`. `website` also needs `event_source_url` and `client_user_agent`
  - `user_data` required, at least one of: `em`, `ph` (SHA-256; text or list), `fbc` (not hashed), `lead_id` (integer of 15 to 17 digits, not hashed)
  - `custom_data`: `value` number in whole units and `currency` (ISO 4217), both required for `Purchase`; for leads `event_source` `crm` and `lead_event_source` the name of our tool
  - `test_event_code`: only for trying out, such events count; never sent
- Answer: `{"events_received":2,"messages":[],"fbtrace_id":"A1b2"}`
- Errors: 100, 190, 200. An invalid request gets a status 4xx with few details
- Page: https://developers.facebook.com/documentation/ads-commerce/conversions-api/using-the-api (`capi-using.txt`); https://developers.facebook.com/documentation/ads-commerce/conversions-api/parameters/server-event (`capi-server-event.txt`); https://developers.facebook.com/documentation/ads-commerce/conversions-api/parameters/customer-information-parameters (`capi-customer.txt`); https://developers.facebook.com/documentation/ads-commerce/conversions-api/parameters/custom-data (`capi-custom-data.txt`); https://developers.facebook.com/documentation/ads-commerce/conversions-api/parameters/fbp-and-fbc (`capi-fbp.txt`); https://developers.facebook.com/documentation/ads-commerce/conversions-api/conversion-leads-integration/payload-specification (`capi-crm-payload.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ads-pixel/events (`ads-pixel-events.txt`, the members of the answer); https://developers.facebook.com/documentation/ads-commerce/conversions-api/guides/end-to-end-implementation (`capi-e2e.txt`, example of the answer)
- Read: 2026-12-22
- Confirmed: yes
- Page differs:
  - `fbc` is `fb.1.<milliseconds>.<fbclid>`, where the milliseconds are **when the `fbclid` was first seen**, not when the result happened, as the spec has it. The contract does not hand over that instant
  - for leads Meta wants every stage, from the raw lead on, each when it happens; we send only qualified, won and lost
  - the spec's names, hashes and two examples of a hash are as on the page
- Not confirmed: the largest body; `value` as text (the reference says number, two of Meta's examples have `"142.52"`, two a bare number); `lead_id` as text (all examples have a bare number; 17 digits do not fit a JavaScript number)

### createAccount

- Method and path: `POST /<business id>/adaccount`
- Fields:
  - required: `name` string; `currency` ISO 4217; `timezone_id` whole number (see "Tables"); `end_advertiser`, `media_agency`, `partner`: a Page, an app, or `NONE` or `UNFOUND`
  - `invoice` boolean: puts the account on the business's credit line; `invoice_group_id` numeric string; `funding_id`, `invoicing_emails`, `io`, `po_number`: not used
- Answer: `{"id":"act_1002","account_id":"1002","business_id":"2001","end_advertiser_id":"UNFOUND","media_agency_id":"UNFOUND","partner_id":"NONE"}`
- Errors: 100, 190, 415, 457, **3979** (no more accounts for now), **3980** (an account of ours is in bad standing or in review), 3902 (technical, try again), 23007 (credit card)
- Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account (`ad-account.txt`, Creating); https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/business/adaccount (`business-adaccount-m.txt`); https://developers.facebook.com/docs/business-management-apis/business-asset-management/guides/ad-accounts (`bm-adaccounts.txt`)
- Read: 2026-12-22
- Confirmed: yes
- Page differs:
  - **what `end_advertiser` may be:** Page or app on the reference, a Business ID in the guide. `UNFOUND` is allowed on both, so it does not matter to us
  - `media_agency` and `partner` can also never be changed once they have another value than `NONE` or `UNFOUND`; the spec says it of `end_advertiser` only
  - creating by API is limited to 5 accounts; more must be made by hand
- Not confirmed: that the answer shows `UNFOUND` in `end_advertiser_id` (Meta's example shows `NONE` for the partner); whether currency and time zone can be changed later (the list of fields for a change has neither); no key against repeats, so after an unknown outcome the account must be looked for by its marker

### requestIdentity

- Method and path: `POST /<business id>/client_pages`
- Fields: `page_id`, required; `permitted_tasks` list, required: `["ADVERTISE","ANALYZE"]`
- Answer: `{"access_status":"PENDING"}` while the Page's admin has to agree, `{"access_status":"CONFIRMED"}` when agreed at once. **Neither an id nor `success`**
- Errors: not listed for this path; expected 100, 190, 200, 368, and 3944 (we have it already), as on `/{business}/owned_pages` (`business-owned-pages-m.txt`). 3936 (asked already) is on Meta's pages only for ad accounts (`business-owned-ad-accounts.txt`), so what a second request for the same Page answers is not known
- Page: https://developers.facebook.com/docs/business-management-apis/business-asset-management/guides/pages (`bm-pages.txt`); https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/business/client_pages (`client-pages-md.txt`)
- Read: 2026-12-22
- Confirmed: no
- Page differs:
  - the reference of the path says that creating is not possible; the guide shows the request. We follow the guide, as for lead forms
  - the plan counts on `success` or an id as proof; see Answer
  - the guide says **a business must own the Page**. A customer whose Page is in no business portfolio cannot be asked this way
- Not confirmed: the name `access_status` in this answer: the guide names it for owned Pages, and for client Pages only says "the response is PENDING". The token needs `pages_manage_metadata` and `pages_show_list`. Many requests reported as spam lock our business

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
| 351, 352, 382, 389, 6000 | | uploading a video: faulty file; format; too small; **the file cannot be fetched from the link**; problem with the file | `invalid` | `advideos-md.txt` |
| 6001 | | uploading a video: "Please try again" | `transient` | `advideos-md.txt` |
| 1870199, 1885204 | | `location_types` must not be sent; the bid must be automatic for this goal | `invalid` | `error-ref-md.txt` |
| 100 | 1815946 | `radius` with several places | `invalid` | `basic-targeting-md.txt` |
| 4834002, 4834005, 4834006, 4834011 | | budget sharing between ad sets, and a strategy locked by it | `invalid` | `adset-sharing.txt` |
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
| Switches for Meta's own changes to a creative | https://developers.facebook.com/documentation/ads-commerce/marketing-api/creative/advantage-creative/get-started (`creative-adv-start.txt`); https://developers.facebook.com/docs/marketing-api/reference/ad-creative-features-spec (`features-spec.txt`) | 2026-12-22 |
| Switch for the shop | https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version26.0 (`v26-m.txt`) | 2026-12-22 |
| Places of the European rule | https://www.facebook.com/business/help/605021638170961 (`help-dsa.txt`); the codes under "Open points" | 2026-12-22 |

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
- **Switches for Meta's own changes to a creative.** Each is a member of
  `creative.degrees_of_freedom_spec.creative_features_spec`, value `{"enroll_status":"OPT_OUT"}`. In the reference every member has the kind
  AdCreativeFeatureDetails, whose `enroll_status` "can be OPT_IN or OPT_OUT" (https://developers.facebook.com/docs/marketing-api/reference/ad-creative-feature-details,
  `features-details.txt`). A name Meta does not know could make the whole ad fail, so they are in groups:

  | Group | Names |
  | --- | --- |
  | 1. On a guide of Meta with its switch. Send all 25 | `adapt_to_placement`, `add_text_overlay`, `creative_stickers`, `description_automation`, `enhance_cta`, `image_animation`, `image_background_gen`, `image_brightness_and_contrast`, `image_templates`, `image_text_translation`, `image_touchups`, `image_uncrop`, `inline_comment`, `media_type_automation`, `pac_relaxation`, `product_extensions`, `reveal_details_over_time`, `site_extensions`, `text_generation`, `text_optimizations`, `text_translation`, `translate_voiceover`, `video_auto_crop`, `video_filtering`, `video_uncrop` |
  | 2. Only a name in the reference of v27.0, without a word on what it does or whether it is on by itself. Could change an ad with one picture or video. Send all 19; the live check says whether each is accepted | `ads_with_benefits`, `biz_ai`, `customize_product_recommendation`, `generate_cta`, `hide_price`, `local_store_extension`, `media_order`, `multi_photo_to_video`, `music_generation`, `profile_card`, `profile_extension`, `replace_media_text`, `show_destination_blurbs`, `show_summary`, `text_extraction_for_headline`, `text_extraction_for_tap_target`, `text_overlay_translation`, `video_highlights`, `video_to_image` |
  | 3. Not sent: the old bundle, given up with v22.0; tags for products; messages in WhatsApp | `standard_enhancements`, `standard_enhancements_catalog`; `fb_feed_tag`, `fb_reels_tag`, `fb_story_tag`, `ig_feed_tag`, `ig_reels_tag`, `ig_stream_tag`; `wa_mm_image_filtering`, `wa_mm_text_truncation_length` |

  - **On unless switched off, by a page:** `adapt_to_placement`, `description_automation`, `inline_comment` (`features-spec.txt`);
    `product_extensions`, since v27.0, when Meta finds a matching set of products (`v27-m.txt`). The guide calls the others opt-in.
  - The guide's table and the reference write `image_templates`, the guide's own examples `image_template`. We follow the table.
  - The change log's example adds `"action_metadata":{"type":"MANUAL"}` to `product_extensions`; the guide's examples do too. No
    page calls it required.
  - `site_extensions` is on https://developers.facebook.com/documentation/ads-commerce/marketing-api/creative/advantage-creative/add-site-links (`creative-sitelinks.txt`), `text_generation` on
    https://developers.facebook.com/documentation/ads-commerce/marketing-api/creative/generative-ai-features (`creative-gen.txt`); these two pages show `OPT_IN` only.
  - The reference of creating a creative lists only seven names in capitals, among them `IG_VIDEO_NATIVE_SUBTITLE`, `PRODUCT_BROWSING` and
    `PRODUCT_METADATA_AUTOMATION`, which are on no other page (`account-adcreatives-md.txt`). It also calls `degrees_of_freedom_type`
    required, which no example sends. We follow the examples.
  - Outside this list, on the creative itself: `contextual_multi_ads` `{"enroll_status":"OPT_OUT"}`. **Left out it is on** for every ad
    since 19 August 2024 (https://developers.facebook.com/documentation/ads-commerce/marketing-api/creative/multi-advertiser-ads, `creative-multiadv.txt`).
  - **Music has its own switch, outside this list.** The guide says: "To opt out of the `music` feature, pass the `assest_feed_spec.audios` parameter in as empty" (`creative-adv-start.txt`; the spelling is Meta's, the field is `asset_feed_spec`). It calls music a feature one opts into, and no page says that it is on by itself; the empty form is not shown either. It is not sent, because a wrong form could make every ad fail; the live check reads `asset_feed_spec` of a new ad back. Changes of format (`format_transformation_spec`) are on by
    themselves only for carousels from a catalogue (https://developers.facebook.com/documentation/ads-commerce/marketing-api/creative/format-automation, `creative-format.txt`).
- **Switch for the shop.** `creative.destination_spec` `{"destination_type":"WEBSITE_AND_SHOP_OPT_OUT"}`, since v26.0. Left out, it is
  `WEBSITE_AND_SHOP` for an advertiser whose shop can be paid at outside Facebook. It belongs to the creative; an ad set has no such switch.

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

## Open points

Read on 2026-12-22 (TADFS01b). Help pages are Meta's own, on www.facebook.com.

- **Does a new `spend_cap` count only what is spent after it is set, and does `amount_spent` start again?** Two answers, for two cases:
  - **changing a cap that exists: it does not start again.** The help page on changing says: "The amount you've already spent toward your limit is applied to your new spending limit." So `spend_cap` = spent plus more is right there (https://www.facebook.com/business/help/764293677236889, `help-cap-change.txt`)
  - it starts again only by a reset: `spend_cap_action=reset`, the button in Ads Manager, or a reset on the 1st of each month that an account may be able to switch on (`ad-account.txt`; https://www.facebook.com/business/help/1892523930869907, `help-cap-reset.txt`)
  - **the first cap of an account: not settled.** The reference says that a new cap "only applies to spend AFTER the time at which you set it", and `amount_spent` is the whole amount only as long as there is no cap; so it may fall to 0 then, and "spent plus more" would allow too much by the old amount. The help page on setting says a cap can't be less than what is spent, which speaks for the opposite. Reading the account back after every change stays necessary. For the live check
- **The smallest `spend_cap`: found nowhere**, for no currency. What is found: 0 is no cap; it cannot be less than what is already spent (https://www.facebook.com/business/help/351253434981419, `help-cap-set.txt`). The 100 USD on the pages are the least cap of a **campaign**, another field with another unit (`campaign-md.txt`, 2446307). Unit when written: whole units with decimals (`ad-account.txt`)
- **The host for `/advideos` with `file_url`: `graph.facebook.com`.** Meta's video pages say that `graph-video.facebook.com` is deprecated and name `graph.facebook.com` (https://developers.facebook.com/docs/video-api/overview, `video-overview.txt`; https://developers.facebook.com/docs/video-api/getting-started, `video-start.txt`). `rupload.facebook.com` belongs to the other way, over `/video_ads` (see uploadVideo). `HOSTS` stays as it is
- **`UNFOUND` for `end_advertiser` and `media_agency`:** "If your ad account has an End Advertiser, Media Agency, or Partner, that are not represented on Facebook by Page or app, specify UNFOUND." `NONE` is for an account that has none. Both words can be changed later, any other value never (`ad-account.txt`; `bm-adaccounts.txt` says the same). So `UNFOUND`, `UNFOUND`, `NONE` is right
- **Payor and beneficiary in the European Union:**
  - required for every new or edited ad set that is shown in the places below or worldwide; for other places the values are not saved
  - fields `dsa_payor` and `dsa_beneficiary` of the ad set, each at most 512 characters
  - **the account's defaults are enough**: with `default_dsa_payor` and `default_dsa_beneficiary` on the ad account Meta fills in what is missing. They are set by `POST /act_<id>`, always both together, or by hand in the advertising settings. Only one in the request: the other comes from the defaults, not from its twin
  - refused how: 100/3858079 (payor) or 100/3858081 (beneficiary), with `error_data` naming the field; on the ad 3858152. Nothing is shown without them
  - countries (codes are ours, the names are on the page): AT, BE, BG, HR, CY, CZ, DK, EE, FI, FR, DE, GR, HU, IE, IT, LV, LT, LU, MT, NL, PL, PT, RO, SK, SI, ES, SE, and AX, GF, GP, MF, MQ, RE, YT. The page also names parts of these countries (Azores, Madeira, Canary Islands, Ceuta and Melilla, Heligoland, Büsingen, Livigno, Campione, Mount Athos). Not on it: Norway, Iceland, Liechtenstein, Switzerland, United Kingdom
  - who is who: the beneficiary is the one advertised for, the payor the one who pays. For our managed accounts these are two: the customer and us
  - Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign (`adset-md.txt`); `ad-account.txt`; https://www.facebook.com/business/help/605021638170961 (`help-dsa.txt`)
- **The like outside Europe** (not asked, but the same trap): Singapore, all advertisers since May 2025; Taiwan; Thailand, chosen advertisers since October 2025; Australia, Malaysia, Brazil and securities in the US when Meta asks for it (3858634, 3858636). There the persons must first be verified by Meta, by hand, and are then named by id in `regional_regulation_identities`, or as defaults in the advertising settings (`account-adsets.txt`; https://developers.facebook.com/blog/post/2025/05/07/all-advertisers-delivering-ads-to-audiences-in-singapore-required-to-complete-verification-and-transparency-processes/, `regional-sg.txt`; https://developers.facebook.com/blog/post/2025/10/27/advertiser-verification-transparency-thailand/, `regional-th.txt`)
- **What each change answers on success:**

  | Operations | Proof | Shown on a page |
  | --- | --- | --- |
  | createCampaign, createAdGroup, createAd, createLeadForm | `id` | yes |
  | createConversion | `id` | in the list of members, no example |
  | uploadVideo | `id`, else `video_id` | in the list of members, no example |
  | createAccount | `account_id`, `id` with `act_` | yes |
  | uploadImage | `hash` in the one member of `images` | in the list of members, no example |
  | setStatus, setBudget, setBid (campaign), setAccountCap | `success` true | in the list of members, no example |
  | setEndDay, setBid (ad set), setStatus (ad set, ad) | `success` true | no: only for campaign and account |
  | subscribeLeads | `success` true or `"true"` | yes, as text |
  | requestIdentity | `access_status` `PENDING` or `CONFIRMED` | the words yes, the name of the member for owned Pages only |
  | sendResults | `events_received` | yes |

- **What partly taken results look like: like a failed request.** Meta's main page says that one invalid entry gives an error, "but valid events with an `event_id` are still accepted"; the pages for CRM say the whole batch is thrown away (https://developers.facebook.com/documentation/ads-commerce/conversions-api/using-the-api, `capi-using.txt`; https://developers.facebook.com/documentation/ads-commerce/conversions-api/conversion-leads-integration/crm-integration/3-implementing-the-crm-integration, `capi-crm-impl.txt`). An entry over 7 days old: nothing is processed at all. Nothing in the error says which entries were taken. So after an error every sent result is unknown, and the same batch may be sent again with the same keys. A smaller `events_received` with status 200, and what stands in `messages`: found nowhere
- **The greatest age of a result:** 7 days (`capi-server-event.txt`); 62 days only for `physical_store`; one that is older spoils the whole request
- **Is a value of 0 allowed? Found nowhere.** `Purchase` needs a number that is an amount of money, with a currency (`capi-custom-data.txt`). Sending 0 as an own name without a value stays the safe way
- **Special categories:**
  - none: `["NONE"]` or an empty list; the field itself is always needed
  - with housing, employment or finance: ages 18 to 65+ only; no choice of gender; no excluded place; no zip (nor quarter, metro area, electoral district)
  - **radius at least 25 km (15 miles) in the US and Canada, 15 km in Europe, around "any selected city, address, or dropped pin"**. A city counts too, not only a point on the map
  - interests only from a list Meta approved; no excluded interests
  - a wrong choice is a hard error when saving; found later, it is 2909035 in `issues_info`. 2859024 there means that an admin must first accept Meta's rule against discrimination, by hand
  - required in the US, Canada and Europe; elsewhere the category must be named, the limits can be declined with `NONE`
  - politics: not shown in the European Union at all since 6 October 2025
  - Page: https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category (`special-ad-category.txt`)
- **Names of all switches for Meta's own changes, and for the shop:** in "Tables"
- **Which operations need the Page's token:**
  - **certainly: createLeadForm, listLeadForms, subscribeLeads** (`leads-creating.txt`, `page-subscribed-apps.txt`)
  - listLeads and getLead: "A Page or User access token" of a person who may advertise on both; Meta advises the Page's (https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/retrieving, `leads-retrieving.txt`)
  - the guides on lead ads and call ads use the Page's token also for campaign, ad set and ad. The references of these do not ask for it, and the rest of the Marketing API works with the user's or system user's. For the live check
