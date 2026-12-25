# The wire of TikTok: what each operation sends and reads

For the builders of `packages/ads-wire-tiktok` (track TADT). Requirements: `autobuild/SPEC.md`, Q41.901 to
Q41.920. Contract: `autobuild/specs/part-41/wire.ts.txt`.

**How it was read.** Every page named below was read on 22 December 2026, without signing in, as the
JSON text TikTok's own portal loads:
`https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=<id>&language=ENGLISH`
(`data.content`). Tables, notes and examples were read, not a summary of them. A person opens the same page
at the address after "Page". A page can be found by its title in the tree at
`…/gateway/api/doc/client/platform/tree/get/`. **Nothing was tried against TikTok**: no path under
`/open_api/` was called. "Confirmed" here means "TikTok's page says so".

**How to read an entry.** Every path starts with `https://business-api.tiktok.com/open_api/v1.3`. "text" is
a JSON string. Every request carries the header `Access-Token`, every `POST` also
`Content-Type: application/json`. Every answer has `code`, `message`, `request_id` (a log id) and `data`;
only what stands in `data` is listed. Lists have `page_info` with `page`, `page_size`, `total_number`,
`total_page` where nothing else is said. An answer with HTTP 200 and `code` other than 0 is an error
(docs 1737172488964097 and 1749734684478466).

**Version.** `v1.3` since 15 August 2022, "Available until: TBD" (doc 1740578661644289): no end is named.

**Rate limits** (doc 1740029171730433) hold per app and per path, not per account. A new app is on level Basic:
10 requests a second, 600 a minute, 864,000 a day. `/ad/create/` (the old path) has 5 a second and 150 a minute; no
`/smart_plus/` path has a line of its own. So 8 requests a second fit Basic; 4 a second for new ads fit only if the
old path's 150 a minute do not count for `/smart_plus/ad/create/`, which the page does not say.

**Amounts** are numbers in the account's currency, with the precision of doc 1772544628718594. It is coarser
than ISO 4217 for HUF, IDR, TWD and KHR (whole units), BHD and OMR (two decimals, not three); JPY, KRW, VND,
CLP, ISK, PYG, UGX and XAF are whole units as in ISO 4217. An amount TikTok cannot state exactly is
refused (Q41.903).

## What is reused

| Need | Existing code or package | Note |
| --- | --- | --- |
| Shape of a small pure package | `packages/stock`, `packages/ledger` | `package.json`, `tsconfig.json`, `src`, `test`; `test/imports.test.ts` proves the import rule |
| The same test in the browser project and in Node | the pairs `packages/stock/test/plan.test.ts` and `plan.node.test.ts`, with a shared `*-run.ts` | same form for cursors, amounts, answers |
| SHA-256, HMAC | `@noble/hashes` (MIT, in the catalog) | request ids, hashed e-mail and phone, the notification's signature |
| Phone numbers in E.164 | `libphonenumber-js` (MIT, in the catalog) | TikTok's own page recommends this package (doc 1771101303285761) |
| Unpacking the zipped lead file | `fflate` (MIT, in the catalog) | the unpacked size is checked first |
| Reading the CSV lead file | `csv-parse` 7 (new; MIT, no dependency, 7.0.3 on npm) | see below |
| Time zones and days with a clock change | `Intl.DateTimeFormat` | no package |
| Sending, and putting the credential in | the platform's gate `@erp/egress` | named only; this package imports no workspace package |

- **`csv-parse` is the best fit** (one search on the npm registry, 22 December 2026). It has a synchronous
  reader (`csv-parse/sync`) and one built for browsers (`csv-parse/browser/esm/sync`), no dependency, and TADB
  takes the same one. `papaparse` 5.7.2 (MIT, no dependency) would also do, but would be a second CSV
  reader in part 41; `csv-parser` 3.2.1 only streams; `fast-csv` 6.2.3 brings two more packages.
- **`tiktok-business-api-sdk-official` is not used** (1.1.3, Unlicense). It opens its own connections, and
  every call must pass the gate; it needs `superagent` 5 and `@babel/cli` at run time; its npm version is older
  than its repository. Its field names may be read. No file is copied, so `THIRD_PARTY.md` gets no row.
- **The owner's customer-support repository has nothing to port**: it holds no advertising code (design 13.1).

## Operations

### listAccounts

- Page: https://business-api.tiktok.com/portal/docs?id=1737115687501826
- Page: https://business-api.tiktok.com/portal/docs?id=1739432717798401
- Page: https://business-api.tiktok.com/portal/docs?id=1739593083610113
- Page: https://business-api.tiktok.com/portal/docs?id=1739939106470913
- Read: 2026-12-22
- Path: with a manager `GET /advertiser/balance/get/` (see `manager.findAccounts`); without one, in stages: `GET /bc/get/`, `GET /bc/asset/get/`, `GET /advertiser/info/`
- Sends: `/bc/get/`: `page` (number, from 1), `page_size` (number). `/bc/asset/get/`: `bc_id` (text, required), `asset_type` (required, `ADVERTISER`), `page`, `page_size`. `/advertiser/info/`: see `getAccount`.
- Reads: `/bc/get/`: `list[].bc_info.bc_id` (text), `.name`, `.status` (`REVIEWING`, `DENY`, `ENABLE`, `PUNISH`), `.type` (`NORMAL`, `DIRECT`, `AGENCY`, `SELF_SERVICE`, `SELF_SERVICE_AGENCY`), `.currency`; `list[].user_role` (`ADMIN`, `STANDARD`). `/bc/asset/get/`: `list[].asset_id` (text: "If `asset_type` is `ADVERTISER`, this field is the advertiser ID"), `.asset_name`, `.asset_type`, `.advertiser_role`: `ADMIN`, `OPERATOR` (creates and edits campaigns) or `ANALYST` ("View ads and performance data").
- Limits: `page_size` 1 to 50 for both lists, 10 when left out. Without `filtering` the assets are those of the user who gave the authorization code. Errors: the common codes only; the pages name none of their own.
- Open: an account outside every Business Center does not appear here. TikTok names those as `advertiser_ids` in the answer of the sign-in (doc 1739965703387137), unless `return_advertiser_ids` was sent as false. `GET /oauth2/advertiser/get/` (doc 1738455508553729) lists all, but needs the app's `secret` in the query: not used.

### getAccount

- Page: https://business-api.tiktok.com/portal/docs?id=1739593083610113
- Page: https://business-api.tiktok.com/portal/docs?id=1737174886619138
- Read: 2026-12-22
- Path: `GET /advertiser/info/`
- Sends: `advertiser_ids` (list of text as JSON, required; one id). `fields` is left out: then everything comes except `company_name_editable`, `can_use_custom_identity` and `ads_only_mode`.
- Reads: `list[]`: `advertiser_id` (text), `name`, `currency` (ISO 4217), `timezone` (text; "including GMT offset, or time zone name", so `Etc/GMT+8` and `Europe/London` both occur), `display_timezone` ("Region/City"), `status`, `owner_bc_id` (text, only when the user is admin of the owning Business Center and got the right on the account from it), `rejection_reason`, `industry_id`, `advertiser_account_type` (`AUCTION`, `RESERVATION`).
- Limits: `status` is `STATUS_ENABLE` ("Approved") or one of `STATUS_DISABLE` (closed), `STATUS_PENDING_CONFIRM`, `STATUS_PENDING_VERIFIED`, `STATUS_CONFIRM_FAIL`, `STATUS_CONFIRM_FAIL_END`, `STATUS_PENDING_CONFIRM_MODIFY`, `STATUS_CONFIRM_MODIFY_FAIL`, `STATUS_LIMIT` (under punishment), `STATUS_WAIT_FOR_BPM_AUDIT`, `STATUS_WAIT_FOR_PUBLIC_AUTH`, `STATUS_SELF_SERVICE_UNAUDITED`, `STATUS_CONTRACT_PENDING`. Only the first is usable. Errors: 40300 and 40301 for an id that does not exist or does not match; 40119 when the token is not for this account. The page names no largest number of ids.
- Open: whether days in reports follow `timezone` or `display_timezone` when the two differ on days with a clock change (`Etc/GMT+8` has none, `America/Los_Angeles` has); the report page says only "ad account time zone". `can_use_custom_identity` (true or false) needs a request of its own with `fields`, because asking for it hides all other fields: useful to TADT2, not sent here.

### listIdentities

- Page: https://business-api.tiktok.com/portal/docs?id=1740218420781057
- Page: https://business-api.tiktok.com/portal/docs?id=1738958351620097
- Read: 2026-12-22
- Path: `GET /identity/get/`
- Sends: `advertiser_id` (text, required), `identity_type` (`TT_USER`, `BC_AUTH_TT`, `CUSTOMIZED_USER`; `AUTH_CODE` exists and is not asked for), `identity_authorized_bc_id` (text, required when the type is `BC_AUTH_TT`), `page`, `page_size`.
- Reads: `identity_list[]` (not `list`): `identity_id` (text), `identity_type`, `identity_authorized_bc_id` (text or null), `display_name`, `username`, `available_status` (only for `TT_USER` and `BC_AUTH_TT`: `AVAILABLE`, `NO_VALID_BIND_ACCOUNT`, `SCOPE_UNAVAILABLE`, `IS_PRIVATE_ACCOUNT`, `NOT_BUSINESS_ACCOUNT`), `can_push_video` (whether the identity "can create or edit videos"), `is_gpppa` (a government or political account: "cannot be used to create Spark Ads"), `ads_only_mode`.
- Limits: `page_size` 1 to 100, 20 when left out. "Correct pagination info is available only when you have specified `identity_type`", so one stage per type. Errors: common codes only.
- Open: which `available_status` or flag tells that the owner withdrew the right to advertise (our ads need the right to push a video: `can_push_video`).

### listObjects

- Page: https://business-api.tiktok.com/portal/docs?id=1843312818332930
- Page: https://business-api.tiktok.com/portal/docs?id=1843314879617026
- Page: https://business-api.tiktok.com/portal/docs?id=1843317378982914
- Page: https://business-api.tiktok.com/portal/docs?id=1739315828649986
- Page: https://business-api.tiktok.com/portal/docs?id=1739314558673922
- Page: https://business-api.tiktok.com/portal/docs?id=1735735588640770
- Page: https://business-api.tiktok.com/portal/docs?id=1757239620352002
- Page: https://business-api.tiktok.com/portal/docs?id=1854104036724929
- Read: 2026-12-22
- Path: stage one `GET /smart_plus/campaign/get/`, `/smart_plus/adgroup/get/` or `/smart_plus/ad/get/`; stage two `GET /campaign/get/`, `/adgroup/get/` or `/ad/get/`
- Sends: `advertiser_id` (text, required), `page`, `page_size`, `filtering` (object as JSON) with `campaign_ids` or `adgroup_ids` (lists of text, at most 100; the parent) and `primary_status: 'STATUS_ALL'`, because the ad group pages say "The default value is `STATUS_NOT_DELETE`". Stage two may also filter by `campaign_automation_type` (one text: `MANUAL`, `SMART_PLUS`, `UPGRADED_SMART_PLUS`).
- Reads: `list[]`, all ids text.
  - Campaign: `campaign_id`, `campaign_name`, `operation_status` (`ENABLE`, `DISABLE`), `secondary_status`, `budget_mode`, `budget` (number), `budget_auto_adjust_strategy` (`UNSET`, `AUTO_BUDGET_INCREASE`, `SCALE_BUDGET`; Smart+ path only), `current_budget` (only with `AUTO_BUDGET_INCREASE`), `budget_optimize_on`, `smart_plus_adgroup_mode` (`SINGLE`, `MULTIPLE`).
  - Ad group: `adgroup_id`, `campaign_id`, `adgroup_name`, `operation_status` (the ordinary path also has `FROZEN`: "terminated and cannot be enabled"), `secondary_status`, `budget_mode`, `budget`, `schedule_type`, `schedule_end_time` (`YYYY-MM-DD HH:MM:SS`, UTC). Below a campaign budget the example answers `budget: 0` with `budget_mode: 'BUDGET_MODE_INFINITE'`.
  - Ad on the Smart+ path: `smart_plus_ad_id`, `adgroup_id`, `campaign_id`, `ad_name`, `operation_status` (`ENABLE`, `DISABLE`, `FROZEN`), `secondary_status`, `landing_page_url_list[].landing_page_url`, `page_list[].page_id`.
  - Ad on the ordinary path: `ad_id`, `adgroup_id`, `campaign_id`, `ad_name`, `operation_status`, `secondary_status`, `landing_page_url`, `campaign_automation_type`, `smart_plus_ad_id`.
  - **Rows of `/ad/get/` that belong to Smart+ carry `campaign_automation_type: 'UPGRADED_SMART_PLUS_CREATIVE'`**, not `UPGRADED_SMART_PLUS`: without the filter `ad_ids_v2` "you're receiving creative-level data" (doc 1854104036724929). Their `ad_id` is a creative. Both values are dropped.
- Limits: `page_size` 1 to 1,000 on five of the paths, **1 to 100 on `/smart_plus/ad/get/`**; 10 when left out. `/smart_plus/ad/get/` returns only creatives that were chosen by hand. Deleted objects have `CAMPAIGN_STATUS_DELETE`; `ADGROUP_STATUS_DELETE`, `ADGROUP_STATUS_CAMPAIGN_DELETE`; `AD_STATUS_DELETE`, `AD_STATUS_ADGROUP_DELETE`, `AD_STATUS_CAMPAIGN_DELETE`. The Smart+ ad path adds six secondary statuses that the enumeration page lacks: `AD_STATUS_DELIVERY_AND_REAUDIT`, `AD_STATUS_DELIVERY_AND_TRANSCODING_FAIL`, `AD_STATUS_REVIEW_PARTIALLY_APPROVED` (here "Ad in partial review and in delivery"), `AD_STATUS_COLLECTION_TOGGLED_OFF`, `AD_STATUS_PRIVACY_POLICY_REJECTED`, `AD_STATUS_PRIVACY_POLICY_AUDIT`. Doc 1757239620352002 maps every status to a primary one. Errors: common codes only.
- Open: whether `/smart_plus/campaign/get/`, `/smart_plus/ad/get/`, `/campaign/get/` and `/ad/get/` leave deleted objects out by default (only the ad group pages say it): `STATUS_ALL` is right either way. A secondary status says one thing at a time: a paused object (`…_DISABLE`) tells nothing about its review, so its review is `unknown`. The enumeration page prints two values with slips (`CAMPAIGN_STATUS_ADVERT ISER_AUDIT…` with a space, `AD_STAUS_PIXEL_UNBIND`); for the first, doc 1757239620352002 has the right form, the second it repeats.

### getObject

- Page: https://business-api.tiktok.com/portal/docs?id=1843312818332930
- Page: https://business-api.tiktok.com/portal/docs?id=1843314879617026
- Page: https://business-api.tiktok.com/portal/docs?id=1843317378982914
- Read: 2026-12-22
- Path: `GET /smart_plus/campaign/get/`, `/smart_plus/adgroup/get/` or `/smart_plus/ad/get/`
- Sends: `advertiser_id`, `filtering` with one of `campaign_ids`, `adgroup_ids`, `smart_plus_ad_ids` (lists of text, one entry here) and `primary_status: 'STATUS_ALL'`, so that a removed object is read as removed and not as missing.
- Reads: the same rows as `listObjects`, stage one. An empty `list` is "not there".
- Limits: at most 100 ids in a filter. Errors: common codes only.
- Open: whether an unknown id gives an empty list or an error (40007 is "The operation/object does not exist"). An object made by hand outside Smart+ is not found on these paths.

### findByMarker

- Page: https://business-api.tiktok.com/portal/docs?id=1843312818332930
- Page: https://business-api.tiktok.com/portal/docs?id=1843314879617026
- Page: https://business-api.tiktok.com/portal/docs?id=1843317378982914
- Read: 2026-12-22
- Path: `GET /smart_plus/campaign/get/`, `/smart_plus/adgroup/get/` or `/smart_plus/ad/get/`
- Sends: campaign: `filtering.campaign_name` (text; "Fuzzy match is supported"). Ad group: `filtering.campaign_ids`. Ad: `filtering.adgroup_ids`. Always `primary_status: 'STATUS_ALL'`, `page`, `page_size`.
- Reads: as `listObjects`, stage one; the marker is looked for in the name and, for ads, in `landing_page_url_list[].landing_page_url`.
- Limits: `page_size` up to 1,000, ads up to 100. Errors: common codes only.
- Open: how loose the name filter is (whether brackets in ` [<marker>]` are taken literally), so the marker alone is sent and the rows are filtered again. The ad group path has a filter `adgroup_name`, whose way of matching the page does not state: not used. How long after a creation the lists show the new object is not stated anywhere: an empty answer right after a lost creation does not prove that nothing was made.

### findTargets

- Page: https://business-api.tiktok.com/portal/docs?id=1761236883355649
- Page: https://business-api.tiktok.com/portal/docs?id=1796638342793218
- Read: 2026-12-22
- Path: `POST /tool/targeting/search/` for places, `GET /targeting/search/` for interests
- Sends: places: `advertiser_id`, **`objective_type` (required)** and **`promotion_type` (required for our objectives)**, `placements` (required, `['PLACEMENT_TIKTOK']`), `search_type: 'FUZZY_SEARCH'`, `keywords` (list with exactly one text), `geo_types` (`COUNTRY`, `PROVINCE`, `CITY`, `DISTRICT`, `DMA`; `ZIP_CODE` left out), `region_codes` (list, optional here, for example `['US']`). Interests: `advertiser_id`, `targeting_type: 'INTEREST_AND_BEHAVIOR'` (required), `sub_targeting_types: ['GENERAL_INTEREST']`, `search_keywords` (list with one text), `language` (of the keyword; `en` when left out).
- Reads: places: `targeting_tag_list[]`: `name`, `status_info.status` (`ENABLED`, `DISABLED`), `geo.geo_id` (text; this goes to `location_ids`), `geo.geo_type`, `geo.region_code`, `geo.parent_id` (`0` without a parent); `parent_tags[]` holds the parents in the same form. Interests: `general_interest.search_result`, a **map** from the keyword to a list of `id` (text; goes to `interest_category_ids`) and `name`; `list_result` is then null.
- Limits: at most 100 places for one keyword; an interest keyword at most 100 characters; an interest search with several keywords does not allow `GENERAL_INTEREST`. Errors: common codes only.
- Open: the contract's input names no goal, so the wire must choose `objective_type` and `promotion_type`: `LEAD_GENERATION` for both is the pair of a lead form. Whether a place can differ between our objectives is not stated, only that some new countries (Bulgaria, Croatia, Estonia, Latvia, Lithuania, Slovakia, Slovenia among them) need TikTok's approval per objective.

### readFigures

- Page: https://business-api.tiktok.com/portal/docs?id=1740302848100353
- Page: https://business-api.tiktok.com/portal/docs?id=1751443956638721
- Page: https://business-api.tiktok.com/portal/docs?id=1751443967255553
- Page: https://business-api.tiktok.com/portal/docs?id=1751443975608321
- Read: 2026-12-22
- Path: `GET /report/integrated/get/`
- Sends: `advertiser_id`, `report_type: 'BASIC'`, `service_type: 'AUCTION'` (also the default), `data_level` (`AUCTION_ADVERTISER`, `AUCTION_CAMPAIGN`, `AUCTION_ADGROUP`, `AUCTION_AD`), `dimensions` (JSON list: `stat_time_day` with one of `advertiser_id`, `campaign_id`, `adgroup_id`, `ad_id_v2`), `metrics` (JSON list: `spend`, `impressions`, `clicks`, `onsite_form`, `form`, `total_complete_payment_rate`), `start_date` and `end_date` (`YYYY-MM-DD`, both included, "based on the ad account time zone"), `page`, `page_size`, and **`filtering`** (JSON list) with `field_name` `campaign_status`, `adgroup_status` or `ad_status`, `filter_type: 'IN'`, `filter_value: '["STATUS_ALL"]'` (a text that holds JSON).
- Reads: `list[].dimensions` (the id as text, `stat_time_day` as `2025-12-03 00:00:00`), `list[].metrics` (all values are text, for example `"spend": "14.68"`), `page_info`. `spend`: "Sum of your total ad spend"; `billed_cost`: the same "excluding ad credit or coupons used"; `clicks`: "Number of clicks from your ads to a specified destination"; `onsite_form`: "Form submissions (TikTok)"; `form`: "Form submissions (website)"; `total_complete_payment_rate`: "Purchase value (website)", "Total value of website purchase actions"; `conversion`: "Number of times your ad resulted in the optimization event you selected".
- Limits: `page_size` 1 to 1,000, 10 when left out. With `stat_time_day` "the query time range cannot exceed 30 days". One id dimension and one time dimension per request. **Without the filter deleted objects are left out**: the three status filters default to `STATUS_NOT_DELETE` in synchronous basic reports. A filter belongs to its own level only. More than 20,000 objects are cut off with the response header `X-Tt-Ads-Throttle`. `ad_id_v2` cannot be combined with `ad_id` or the filter `ad_ids`; `ad_id` is the creative for Smart+. Metrics that cannot be added up are `-`. Errors: common codes only.
- Open: whether the account level includes deleted objects ("data of all Auction Ads and Reservation Ads under the advertiser account will be returned"; no filter is named for it, so probably yes). When a day's figures are final. Whether a day without any showing gives a row. The two form metrics count forms in different places (TikTok and website); whether one lead can count in both is not said.

### createCampaign

- Page: https://business-api.tiktok.com/portal/docs?id=1843312852800706
- Page: https://business-api.tiktok.com/portal/docs?id=1843324592169986
- Page: https://business-api.tiktok.com/portal/docs?id=1847302878676994
- Page: https://business-api.tiktok.com/portal/docs?id=1853452461203458
- Page: https://business-api.tiktok.com/portal/docs?id=1737585839634433
- Read: 2026-12-22
- Path: `POST /smart_plus/campaign/create/`
- Sends: `advertiser_id`; `request_id` (text, required: "a string representation of a 64-bit integer number"); `operation_status` (`ENABLE`, `DISABLE`; "Default value: `ENABLE`"); `objective_type` (required: `LEAD_GENERATION` or `WEB_CONVERSIONS`); `sales_destination: 'WEBSITE'` (required for `WEB_CONVERSIONS`, can never be changed); `campaign_name` (required); `budget_optimize_on: true`; `budget_mode: 'BUDGET_MODE_DYNAMIC_DAILY_BUDGET'`; `budget` (number); `budget_auto_adjust_strategy: 'UNSET'`; `special_industries` (list of `HOUSING`, `EMPLOYMENT`, `CREDIT`).
- Reads: `campaign_id` (text), and the campaign as made: `operation_status`, `budget`, `budget_mode`, `budget_optimize_on`, `budget_auto_adjust_strategy`, `special_industries`, `secondary_status`, `smart_plus_adgroup_mode`.
- Limits: name at most 512 characters, no emoji; "Each word in Chinese or Japanese counts as two characters". The daily mode: "Daily costs will not exceed 125% of the average daily budget. Weekly costs will not exceed the average daily budget * 7." The table of doc 1737585839634433 gives the smallest daily campaign budget as 50 USD, 50 EUR, 50 GBP, 500 SEK, 5,000 JPY, the largest below 10,000,000 USD. At most 30 ad groups. An enabled campaign uses up the account's quota of active campaigns (`GET /smart_plus/campaign/quota/get/`, doc 1883995304498178); a disabled one does not. Repeats: "If you retry requests with the same request ID multiple times, then only one will succeed." Errors: common codes only; 40118 is "not on the allowlist".
- Open: creating needs the **ad account** on TikTok's allowlist ("contact your TikTok sales representative to have your ad account allowlisted", doc 1853452461203458). What a repeated `request_id` answers (40050 "Duplicated requests have been sent" fits) and that the first id is not repeated in it. `special_industries` "is only supported for advertisers who are registered in the US or Canada": what TikTok does with it elsewhere is not said. The two guides disable the self-raising budget by leaving `budget_auto_adjust_strategy` out, the path's own page has `UNSET`; the raising itself is open to approved accounts only.

### createAdGroup

- Page: https://business-api.tiktok.com/portal/docs?id=1843314887930946
- Page: https://business-api.tiktok.com/portal/docs?id=1843324592169986
- Page: https://business-api.tiktok.com/portal/docs?id=1847302878676994
- Page: https://business-api.tiktok.com/portal/docs?id=1745292444424193
- Page: https://business-api.tiktok.com/portal/docs?id=1788755983247362
- Page: https://business-api.tiktok.com/portal/docs?id=1739381236849665
- Read: 2026-12-22
- Path: `POST /smart_plus/adgroup/create/`
- Sends: `advertiser_id`, `campaign_id`, `request_id` (as for the campaign), `adgroup_name`, `operation_status` (default `ENABLE`).
  - Goal, lead form: `promotion_type: 'LEAD_GENERATION'`, `promotion_target_type: 'INSTANT_PAGE'`, `optimization_goal: 'LEAD_GENERATION'`, `billing_event: 'OCPM'`. Website: `promotion_type: 'WEBSITE'`, `optimization_goal: 'TRAFFIC_LANDING_PAGE_VIEW'` with `OCPM`, or `'CLICK'` with `CPC`; no `promotion_target_type`; `pixel_id` is "Not supported" for both.
  - Bid: `bid_type` (required: `BID_TYPE_NO_BID`, `BID_TYPE_CUSTOM`), `bid_price` (number, with `CLICK`), `conversion_bid_price` (number, otherwise).
  - Time: `schedule_type: 'SCHEDULE_START_END'`, `schedule_start_time`, `schedule_end_time` (`YYYY-MM-DD HH:MM:SS`, UTC).
  - Place: `placement_type: 'PLACEMENT_TYPE_NORMAL'`, `placements: ['PLACEMENT_TIKTOK']`; neither can be changed later.
  - `targeting_optimization_mode` (`AUTOMATIC`, the default, or `MANUAL`), `suggestion_audience_enabled` (default false).
  - `targeting_spec` (required object): `location_ids` (list of text, required), `languages` (list of codes), `spc_audience_age` (automatic mode: `OVER_EIGHTEEN`, the default, or `OVER_TWENTY_FIVE`; `ALL` by approval only), and in manual mode `age_groups` (`AGE_18_24`, `AGE_25_34`, `AGE_35_44`, `AGE_45_54`, `AGE_55_100`), `gender` (`GENDER_FEMALE`, `GENDER_MALE`, `GENDER_UNLIMITED`), `interest_category_ids`, `audience_ids`.
- Reads: `adgroup_id` (text) and the ad group as made: `operation_status`, `schedule_type`, `schedule_end_time`, `bid_type`, `bid_price`, `conversion_bid_price`, `placements`, `targeting_spec`.
- Limits: name at most 512 characters, no emoji. Start "up to 12 hours earlier than the current time", not after 2028-01-01; end not after 2038-01-01. A bid must be lower than the budget. `BID_TYPE_CUSTOM` needs the daily mode we use. In automatic mode only `location_ids`, `zipcode_ids`, `spc_audience_age`, `languages`, `operating_systems` and `excluded_audience_ids` count; "If you specify targeting settings that don't align with your targeting optimization mode settings […], those settings will be ignored, and no errors will occur." An ad group that targets the United States can never leave them again. Singapore needs a verified account since 21 November 2026. Languages: 41 codes (doc 1737174886619138); **Danish and Norwegian are not among them**, Swedish and Finnish are. With a campaign budget the bid, goal, place and billing event must be the same in all its ad groups. Errors: common codes only; 40065 is about ages 13 to 17.
- Open: **a cost target for a lead form is allowed**: doc 1843324592169986 says "If `bid_type` is `BID_TYPE_CUSTOM`, specify `conversion_bid_price` at the same time" and shows it in its example; the path's own page names only `CONVERT`, `TRAFFIC_LANDING_PAGE_VIEW`, `INSTALL` and `IN_APP_EVENT`. For special categories doc 1739381236849665 (written for the old paths) wants automatic targeting disabled, gender unlimited and no price, income or lookalike targeting, adults only: "Otherwise, an error will occur". It names the old switch `auto_targeting_enabled`; whether `targeting_optimization_mode: 'AUTOMATIC'` is refused on this path is not said. `MANUAL` with the five adult groups and `GENDER_UNLIMITED` meets the page either way.

### createAd

- Page: https://business-api.tiktok.com/portal/docs?id=1843317390059522
- Page: https://business-api.tiktok.com/portal/docs?id=1847302878676994
- Page: https://business-api.tiktok.com/portal/docs?id=1843324592169986
- Page: https://business-api.tiktok.com/portal/docs?id=1847839781968897
- Page: https://business-api.tiktok.com/portal/docs?id=1740307296329730
- Page: https://business-api.tiktok.com/portal/docs?id=1739091950439426
- Read: 2026-12-22
- Path: `POST /smart_plus/ad/create/`
- Sends: `advertiser_id`, `adgroup_id`, `ad_name` (empty makes TikTok invent one), `operation_status` (default `ENABLE`).
  - `creative_list[].creative_info`: `ad_format: 'SINGLE_VIDEO'`, `video_info.video_id`, `image_info: [{ web_uri }]` (the cover's image id; required for an uploaded video), and for a linked TikTok account `identity_type` (`TT_USER`, `BC_AUTH_TT`), `identity_id`, `identity_authorized_bc_id` (with `BC_AUTH_TT`).
  - `ad_text_list: [{ ad_text }]`; `landing_page_url_list: [{ landing_page_url }]` or `page_list: [{ page_id }]`; `call_to_action_list: [{ call_to_action }]` (`LEARN_MORE`, `CONTACT_US`, `GET_QUOTE`, `BOOK_NOW`, `CALL_NOW`, `SHOP_NOW`, `SIGN_UP` all exist).
  - `ad_configuration`: `creative_auto_add_toggle: false`, `creative_auto_enhancement_strategy_list: []`, `dark_post_status: 'ON'`, `call_to_action_id` (see Open), and for a custom identity `identity_type: 'CUSTOMIZED_USER'` with `identity_id`.
- Reads: `smart_plus_ad_id` (text: the ad), `operation_status` (`ENABLE`, `DISABLE`, `FROZEN`), `secondary_status`, `creative_list[].ad_material_id` and `.smart_plus_creative_id` (creatives; never the ad's id).
- Limits: 1 to 50 creatives, up to 5 texts, up to 3 calls to action, 0 or 1 landing address, 0 to 3 pages; at most 30 ads per ad group. Name at most 512 characters, no emoji. There is **no `request_id`**. Pictures alone (`CAROUSEL_ADS`) need `music_info.music_id`. Three switches can let TikTok change the ad, and each may be on by default for an approved account:
  - `creative_auto_add_toggle` ("auto-add newly generated assets"): sent as false.
  - `auto_add_rule` (`own_content_auto_add_toggle`, `creator_content_auto_add_toggle`, `aigc_auto_add_toggle`, each `DISABLE_AUTO_ADD` for "Don't add"). **"You cannot set `creative_auto_add_toggle` and `auto_add_rule` at the same time."** For websites it does not apply at all, for lead forms the feature is by approval only: not sent.
  - `creative_auto_enhancement_strategy_list` (dubbing, music, quality, resizing): "If you are not allowlisted […] this field will default to an empty list (`[]`)"; sent as `[]`.
  - `dark_post_status` is "Valid only when you create Spark Ads through Spark Ads Push", so only with a linked account.
  - Errors: common codes; 40053 is an invalid video id, 40502 "The maximum ad limit has been reached".
- Open: **the call to action.** The contract has no field for `call_to_action_id`, and TikTok wants it for every ad under a linked account:
  - Doc 1843317390059522, `identity_type` in `creative_info`: "If this field is set to `TT_USER`, `BC_AUTH_TT`, or `AUTH_CODE` and the following conditions are both met, you need to specify a dynamic CTA via `call_to_action_id`. At the campaign level, `objective_type` is `APP_PROMOTION` or `WEB_CONVERSIONS`. At the ad group level, `placement_type` is `PLACEMENT_TYPE_NORMAL` and `placements` includes `PLACEMENT_TIKTOK`, or `placement_type` is `PLACEMENT_TYPE_AUTOMATIC`."
  - Doc 1847302878676994 (website): "When you use a Spark Ads identity, you can only use dynamic call to action." and "If you set `identity_type` within the `creative_info` object to `TT_USER`, `BC_AUTH_TT`, or `AUTH_CODE`, `call_to_action_id` is required."
  - Doc 1843324592169986 (lead form): call to action "Dynamic", `call_to_action_id` "Specify a valid value", `call_to_action_list` "Not specified". This holds for every identity there.
  - The id comes from two requests. First `GET /creative/cta/recommend/` (doc 1739362202742785) with `advertiser_id`, `new_version: true` (false when left out; then `asset_type` and `content_type` are required instead), `objective_type`, `promotion_type` (both required with it) and `language` (**`en` when left out**); it answers `recommend_assets[]` with `asset_ids` and `asset_content`. Then `POST /creative/portfolio/create/` (doc 1739091950439426) with `creative_portfolio_type: 'CTA'` and those `asset_ids` and `asset_content`; it answers `creative_portfolio_id`. "Auto-optimized CTAs can only be used in the advertiser accounts that they were created for." The words are recommended for one goal and one language, so an account needs a portfolio for each pair of them, not one for all its ads. TikTok then chooses the words, not the tenant.
  - Whether TikTok refuses an ad that has only `call_to_action_list`, or ignores the list, is not said. The largest length of `ad_text` is not on this page either; the pages on uploads and on calls to action say 1 to 100 characters without emoji.

### setStatus

- Page: https://business-api.tiktok.com/portal/docs?id=1843312888885314
- Page: https://business-api.tiktok.com/portal/docs?id=1843314908153858
- Page: https://business-api.tiktok.com/portal/docs?id=1843317423164482
- Read: 2026-12-22
- Path: `POST /smart_plus/campaign/status/update/`, `/smart_plus/adgroup/status/update/`, `/smart_plus/ad/status/update/`
- Sends: `advertiser_id`, one id in `campaign_ids`, `adgroup_ids` or `smart_plus_ad_ids` (lists of text), `operation_status` (`ENABLE`, `DISABLE`, `DELETE`).
- Reads: three different answers.
  - Campaigns: `campaign_list[]` with `campaign_id`, `status`; `error_list[]` with `campaign_id`, `error_message`.
  - Ad groups: `adgroup_list[]` with `adgroup_id`, `status`; `error_list[]` with `adgroup_id`, `error_message`. The example of a failure has `code` 0 and "Adgroup does not exist."
  - Ads: `smart_plus_ad_ids[]` ("The ID list of updated ads") and **one** `status` for all; the page has **no `error_list`**.
- Limits: 1 to 20 ids. A deleted object can never be changed again. Enabling a campaign needs free quota (doc 1883995304498178). `error_list` entries have **no code**, only `error_message`. Errors: common codes for the whole request.
- Open: what the ad path answers when it changed nothing (our id missing from `smart_plus_ad_ids` is the only sign); how fast a stop works.

### setBudget

- Page: https://business-api.tiktok.com/portal/docs?id=1843312876001282
- Page: https://business-api.tiktok.com/portal/docs?id=1843314914438466
- Read: 2026-12-22
- Path: `POST /smart_plus/campaign/update/` for a campaign, `POST /smart_plus/adgroup/budget/update/` for an ad group
- Sends: campaign: `advertiser_id`, `campaign_id`, `budget` (number); "This endpoint supports incremental updates". Ad group: `advertiser_id`, `budget: [{ adgroup_id, budget }]`; never `scheduled_budget`.
- Reads: campaign: the whole campaign, among it `campaign_id`, `budget`, `budget_mode`, `budget_auto_adjust_strategy`, `operation_status`. Ad group: **`data` is an empty object**; the page names no list of changed ids and no `error_list`.
- Limits: at most 20 ad groups per request; "The changes […] will take effect immediately". The smallest and largest amounts are those of `createCampaign`. Errors: common codes only.
- Open: whether the ad group path can answer `code` 0 and still change nothing: only reading the ad group back proves it. The example sends the ad group's `budget` as text while the table says float. Whether a lower limit from what was already spent holds for a plain budget (the page says it only for leaving `SCALE_BUDGET`).

### setEndDay

- Page: https://business-api.tiktok.com/portal/docs?id=1843314894279682
- Read: 2026-12-22
- Path: `POST /smart_plus/adgroup/update/`
- Sends: `advertiser_id`, `adgroup_id` (one per request), `schedule_end_time` (`YYYY-MM-DD HH:MM:SS`, UTC). "This endpoint supports incremental updates."
- Reads: the whole ad group, among it `adgroup_id`, `schedule_type`, `schedule_end_time`, `operation_status`.
- Limits: `schedule_end_time` is "Valid when `schedule_type` is `SCHEDULE_START_END`", so an answer with another type means the end was not set. `schedule_type` can be changed to `SCHEDULE_START_END` only under a lifetime budget (`BUDGET_MODE_TOTAL`): our daily campaigns can never get an end day later, they must be made with one. The end cannot be after 2038-01-01. Errors: common codes only.
- Open: whether an end in the past or before the start is refused; whether an ended ad group starts again when its end moves on.

### setBid

- Page: https://business-api.tiktok.com/portal/docs?id=1843314894279682
- Page: https://business-api.tiktok.com/portal/docs?id=1745292444424193
- Read: 2026-12-22
- Path: `POST /smart_plus/adgroup/update/`
- Sends: `advertiser_id`, `adgroup_id`, and `bid_price` (number, valid for `CLICK` with `BID_TYPE_CUSTOM`) or `conversion_bid_price` (number, with `BID_TYPE_CUSTOM`). `bid_type` is not among the fields that can be changed.
- Reads: `adgroup_id`, `bid_type`, `bid_price`, `conversion_bid_price`.
- Limits: must be lower than the budget; the highest bid depends on the billing event and the currency. **Changing it for one ad group changes it for all ad groups of the campaign.** Errors: common codes only.
- Open: the page names `CONVERT`, `TRAFFIC_LANDING_PAGE_VIEW`, `INSTALL` and `IN_APP_EVENT` for `conversion_bid_price`, not `LEAD_GENERATION`, although a lead form can be created with it (`createAdGroup`). What is answered for an ad group without a bid (`BID_TYPE_NO_BID`).

### uploadImage

- Page: https://business-api.tiktok.com/portal/docs?id=1739067433456642
- Read: 2026-12-22
- Path: `POST /file/image/ad/upload/`
- Sends: `advertiser_id`, `file_name`, `upload_type: 'UPLOAD_BY_URL'` (required), `image_url` (required with it).
- Reads: `data` is an object: `image_id` (text; this is `web_uri` in an ad), `width`, `height`, `displayable`, `file_name`. `create_time`, `modify_time` and `is_carousel_usable` may be missing because of delays.
- Limits: `file_name` 1 to 100 characters, a longer one "will be cut off"; "Images under the same `advertiser_id` cannot have duplicated file names". JPG, JPEG or PNG, within 50 MB and 3,686,400 pixels (recommended). TikTok gives up after 10 seconds. Errors: 40911 for a taken name; 40902, 40903, 40913 when the link cannot be fetched ("Retry may resolve this issue"); 40912 for a bad link; 40904, 40906, 40907, 40908, 40914, 40915 for the file.
- Open: nothing

### uploadVideo

- Page: https://business-api.tiktok.com/portal/docs?id=1737587322856449
- Read: 2026-12-22
- Path: `POST /file/video/ad/upload/`
- Sends: `advertiser_id`, `file_name`, `upload_type: 'UPLOAD_BY_URL'`, `video_url` (required with it), `flaw_detect: false`, `auto_fix_enabled: false` (both also the default).
- Reads: `data` is a **list with one object**: `video_id` (text). "It is possible that only `video_id` is returned."
- Limits: `file_name` 1 to 100 characters, unique per account. Size "better within 10MB" by link, 500 MB in all; 9:16, 16:9 or 1:1; .mp4, .mov, .mpeg, .avi. The link's `Content-Type` is checked, and `Content-MD5` when present. TikTok gives up after 10 seconds. Uploading the same video again gives a **new** id. Errors: as for images; 40901 "Video transcoding in process".
- Open: "you may see an error message or obtain an invalid video ID that cannot be used for ad creation": an id does not prove a usable video, `videoState` must follow. The page contradicts itself on a repeated upload: its introduction says the answer is then the existing video, the field `upload_type` says a new id each time.

### videoState

- Page: https://business-api.tiktok.com/portal/docs?id=1740050161973250
- Page: https://business-api.tiktok.com/portal/docs?id=1737587322856449
- Read: 2026-12-22
- Path: `GET /file/video/ad/info/`
- Sends: `advertiser_id`, `video_ids` (list of text as JSON, one id).
- Reads: `list[]`: `video_id`, `displayable` ("Whether it can be displayed on the platform"), `width`, `height`, `duration`.
- Limits: at most 60 ids. Errors: common codes, 40053 for an invalid id.
- Open: "If the video cannot be used in ads, the video ID will be ignored": a video missing from the answer may be **not ready yet or never usable**, and the answer does not tell which. The caller's time limit decides. The page's own example has no `displayable`: a row without it is neither ready nor failed for certain; reading it as `running` is the careful way (a caller's time limit ends the wait).

### listLeadForms

- Page: https://business-api.tiktok.com/portal/docs?id=1820826387779586
- Read: 2026-12-22
- Path: `GET /page/get/`
- Sends: `advertiser_id` (or `library_id` for pages in a Business Center), `business_type: 'LEAD_GEN'`, `page`, `page_size`.
- Reads: `list[]`: `page_id` (text), `title`, `status` (`EDITED` draft, `PUBLISHED` ready), `transfer_status` (`UNSET`, `TRANSFERRED` to a Business Center).
- Limits: `page_size` 1 to 100, 10 when left out. Forms are made only in TikTok's editor, by a person or through a browser part ("Instant Page Editor SDK"). Errors: common codes only.
- Open: whether forms moved to a Business Center still appear under the account.

### listLeads

- Page: https://business-api.tiktok.com/portal/docs?id=1739052936772610
- Page: https://business-api.tiktok.com/portal/docs?id=1739053563877378
- Page: https://business-api.tiktok.com/portal/docs?id=1806817505894402
- Read: 2026-12-22
- Path: `POST /page/lead/task/` twice (make the task, ask for it), then `GET /page/lead/task/download/`
- Sends: task: `advertiser_id`, `page_id`, and `task_id` when asking. Download: `advertiser_id`, `task_id`. Header `x-lead-region`: `us`, `eu` or none, on all of them.
- Reads: task: `task_id` (text), `status` (`CREATED`, `RUNNING`, `SUCCEED` with one final D, `FAILED`), and only when done `file_name`, `file_type` (`csv`, `zip`). Download: the file itself. The first columns are `lead id`, `created_time` (`2020-06-24 12:18:11(UTC+00:00)`), `ad_id`, `ad_name`, `adgroup_id`, `adgroup_name`, `campaign_id`, `campaign_name`, `form_id`, `form_name`; after them come the form's questions. The example has `0` for an unknown ad group.
- Limits: CSV "original CSV file < = 10MB", else zip. The file lives 10 minutes ("You will get a `file not exist` error"). **Only an admin of the ad account** may make, ask or download; for leads moved to a Business Center only its admins, and those need `library_id` in place of `advertiser_id`. The page of an older version used `GET` for the task; v1.3 uses `POST`. Errors: "a response in JSON format or […] an error message in the returned CSV file", for example `{"message": "failed to download.", "code": 40000, "data": {}}`.
- Open: **the region is where the ads are shown**, not the account's: "The locations that your ads target […] also correspond to the locations where the leads data is stored". The three regions are Europe (European Economic Area, Switzerland, United Kingdom), the United States, and the rest. Asking with the wrong one brings the other region's leads only, without an error. The account's time zone is a guess; the ad groups' `location_ids` are the truth. The CSV may be up to 10 MB, but the gate lets at most 8,388,608 bytes in. How long leads are kept is not on these pages. Whether `ad_id` is our ad (`smart_plus_ad_id`) or one of its creatives is not said either; on `/ad/get/` and in reports `ad_id` is the creative for Smart+, so it must not be matched with our ads untested. `campaign_id` and `adgroup_id` have no such doubt. No range of dates can be asked: the file always holds all leads of the form.

### listConversions

- Page: https://business-api.tiktok.com/portal/docs?id=1780896521680898
- Page: https://business-api.tiktok.com/portal/docs?id=1765596808589313
- Read: 2026-12-22
- Path: `GET /crm/list/`, then `GET /offline/get/`
- Sends: `advertiser_id`. Both have the filters `name` and `event_set_ids`; neither is sent.
- Reads: `crm_event_sets[]`: `event_set_id` (text), `name`. `event_set_list[]`: `event_set_id` (text), `name`.
- Limits: at most 50 CRM event sets in an account. Neither path has pages or `page_info`: everything comes at once. Errors: common codes only.
- Open: nothing

### createConversion

- Page: https://business-api.tiktok.com/portal/docs?id=1861366342223874
- Read: 2026-12-22
- Path: `POST /crm/create/`
- Sends: `advertiser_id`, `name` (text).
- Reads: `event_set_id` (text), `name`.
- Limits: name at most 40 characters, "Leading and trailing spaces will be trimmed, and the resulting name must not be empty"; "Duplicate CRM Event Set names are not allowed"; at most 50 sets per account. Errors: common codes only.
- Open: the code of a duplicate name. The set has no kind: `qualified` and `won` go into the same set under different event names, so a second creation for the other kind needs another name or the same set.

### sendResults

- Page: https://business-api.tiktok.com/portal/docs?id=1771101303285761
- Page: https://business-api.tiktok.com/portal/docs?id=1771101186666498
- Page: https://business-api.tiktok.com/portal/docs?id=1835052338764993
- Page: https://business-api.tiktok.com/portal/docs?id=1771100965992450
- Page: https://business-api.tiktok.com/portal/docs?id=1740029171730433
- Read: 2026-12-22
- Path: `POST /event/track/`
- Sends: `event_source` (`crm`, `offline`), `event_source_id` (the event set's id), `data[]` with `event` (text), `event_time` (whole seconds, UTC), `event_id` (text), `user.email` and `user.phone` (SHA-256 as hex), `properties.currency` (ISO 4217) and `properties.value` (number), `lead.lead_id` (text, required for `crm`) and `lead.lead_event_source` (free text, "the name of your CRM system").
- Reads: `code` and `message`. `data` is an empty object: there is no word on single events.
- Limits: at most 1,000 events, more and "the entire request will be rejected". E-mail: "Trim", "Lowercase", then hash; `" ALICE_abc@gmail.com "` becomes `848a771458438fc2ec420560d769fb9b9b86851ee338ec56517baabd79d3bb4f`. Phone: E.164 with `+`, then hash; `(+1)2133734253` becomes `+12133734253`, hashed `9f7ec22d72092cd3c0b58726ed9c2d91b92e51a3f29837508fb2948bb22dd2fd`. Offline events must be standard ones: `Purchase` ("When a payment is completed"). Repeats: the same `event_source_id`, `event` and `event_id` within 48 hours are dropped; within 5 minutes their data is merged. `value` is accepted only in the 62 currencies the page lists (SEK, NOK, DKK, EUR, GBP, USD, CHF, PLN, CZK, HUF, RON are among them; BGN is not). `ttclid` is "For web events only". 1,000 requests a second. Errors: `code` other than 0 is an error for the whole request.
- Open: the largest age of an event: none of these pages names one, so the 28 days of the design stay unconfirmed. Whether 20001 (partly successful) occurs here. Doc 1771101303285761 says CRM events "can only be a Custom Event", docs 1835052338764993 and 1771101186666498 allow standard ones too: our own names `qualified`, `won`, `lost` are right under both. `event_id` is best 32 letters and digits (doc 1835052338764993, "We suggest").

### manager.createAccount

- Page: https://business-api.tiktok.com/portal/docs?id=1739939020318721
- Page: https://business-api.tiktok.com/portal/docs?id=1737586324313089
- Read: 2026-12-22
- Path: `POST /bc/advertiser/create/`
- Sends: `bc_id`; `advertiser_info`: `name`, `currency` ("need to be consistent with the Business Center"), `timezone` (a code of doc 1737586324313089), `type: 'AUCTION'` (the default); `customer_info`: `company`, `industry_id` (text, digits), `registered_area` (country code); `qualification_info.promotion_link` ("must be the company's website URL"); `contact_info.number`; `payment_info.payment_portfolio_id` when we have one.
- Reads: `advertiser_id` (text). With a portfolio also `payment_portfolio_binding_result.status` (`SUCCESS`, `FAILED`) and `.error_msg`: "the ad account creation will still succeed".
- Limits: `name` at most 100 characters, `company` 255, `promotion_link` 255. `qualification_info` is required for a Business Center of type `AGENCY` or `SELF_SERVICE_AGENCY`; "Don't specify this object when your Business Center type is `DIRECT`, or an error will occur". The old field `industry` ends on 1 February 2027. One account at a time; 10,000 accounts per user, and daily and total quotas per Business Center that the page does not number. The caller must be an admin. Customers in **France, Brazil and Mexico** also need `contact_info.email`, `billing_info` and uploaded documents, in China and Hong Kong a licence number and documents: `CreateAccountInput` has none of these. TikTok lists 52 countries and regions where accounts can be made (the United States, Sweden, Norway, Denmark, Finland and most of the European Union among them). Time zones: the table's codes are all of the form Region/City; there is no `Etc/GMT` one, although accounts made elsewhere have them. Errors: common codes only.
- Open: there is **no key against repeats**. The account's own spending limit: `payment_info.budget_info.budget_mode` has "Default value : `MONTHLY_BUDGET`", for which `budget` is required, while doc 1739939106470913 says "The default budget mode for each ad account is `UNLIMITED` unless you customize your budget mode". We send neither; `budget_mode` and `budget` of the new account in `/advertiser/balance/get/` show which one holds. What types `NORMAL` and `SELF_SERVICE` do with `qualification_info` is not said. The code of an exhausted quota.

### manager.findAccounts

- Page: https://business-api.tiktok.com/portal/docs?id=1739939106470913
- Read: 2026-12-22
- Path: `GET /advertiser/balance/get/`
- Sends: `bc_id`, `filtering.keyword` (text: "you can search for ad account name or ad account ID"), `page`, `page_size`.
- Reads: `advertiser_account_list[]` (not `list`): `advertiser_id` (text), `advertiser_name`, `advertiser_status` (`SHOW_ACCOUNT_STATUS_APPROVED`, `…_NOT_APPROVED`, `…_IN_REVIEW`, `…_PUNISHED`), `currency`, `timezone`, `advertiser_type`.
- Limits: `page_size` 1 to 50, 10 when left out. "This endpoint only returns the ad accounts that the Business Center has administrator permissions over." The token's user must be Finance Manager or Finance Analyst. Errors: common codes only.
- Open: the example answers `advertiser_status: null`: such a row is not usable. How the keyword matches, and how soon a new account shows.

### manager.readBalance

- Page: https://business-api.tiktok.com/portal/docs?id=1739939106470913
- Read: 2026-12-22
- Path: `GET /advertiser/balance/get/`
- Sends: `bc_id`, `filtering.keyword` (the account's id), `page`, `page_size`. `fields` is left out: the balances below come without it.
- Reads: of the row whose `advertiser_id` is the account: `account_balance` (number; "`account_balance` = `valid_account_balance` + `frozen_balance` + `tax`"), `valid_account_balance`, `frozen_balance`, `tax`, `cash_balance`, `grant_balance` (vouchers), `transferable_amount` (only when `total_number` is 1), `payment_portfolio_id` (a **number**, although it is an id), `payment_portfolio_type` (`SHARED`, `NON_SHARED`).
- Limits: amounts are "kept to two decimal places". `transferable_amount` leaves out the frozen money and a deposit, so less can be taken back than the balance shows. `min_transferable_amount.cash_amount` (text) must be asked for in `fields` with `page_size` 1. Errors: common codes only.
- Open: **"If the ad account belongs to a Business Center that has enabled Payment Portfolio", the balances "will be for the Payment Portfolio rather than the ad account"**. This is said for every portfolio, not only for `SHARED`; for `NON_SHARED` the page adds that "funds are individually managed for each linked ad account". Our Business Center must have no portfolio (TADT-3); a row with any `payment_portfolio_id` is not proven to be this account's money.

### manager.moveBalance

- Page: https://business-api.tiktok.com/portal/docs?id=1739939095321601
- Read: 2026-12-22
- Path: `POST /bc/transfer/`
- Sends: `bc_id`, `transfer_level: 'ADVERTISER'` (the default), `advertiser_id`, `transfer_type` (`RECHARGE` in, `REFUND` out), `cash_amount` (number, above 0), `request_id` (text).
- Reads: `advertiser_id` and `bc_id` (**numbers** in the table and the example, text in the page's own comparison of versions: read both, without loss of digits), `transaction_infos[]`: `transaction_id` (text), `transaction_type` (`CASH`, `GRANT`, `CREDIT`), `payee_account` and `remitter_account` (`account_type`: `BC`, `ADVERTISER`, `PORTFOLIO`; `account_id`), either of which may be null. One transfer gives **two** entries, one for each side.
- Limits: `cash_amount` "rounded to two decimal places"; a smallest amount holds for `RECHARGE` (`min_transferable_amount`, see `readBalance`). `cash_amount` is not supported once Balance Sharing is on. `payment_portfolio_id` becomes required when the client has several portfolios. Only a Finance Manager may do it. `request_id`: "a 32-bit string, with idempotency guaranteed for a 30-minute window. Example: `123456789`", and "Idempotency for ad account level transfers using `request_id` is currently an allowlist-only feature". Errors: common codes only.
- Open: what "32-bit string" means; a decimal number of 32 bits fits the example, 32 characters would not. Whether TikTok refuses or ignores `request_id` without approval. The code for too little money in the Business Center, or for less than the smallest amount. That a refund needs hours without spending stands in TikTok's help pages (`advertising-managed-accounts.md` section 4), not here.

### leadHook

- Page: https://business-api.tiktok.com/portal/docs?id=1810521739537409
- Page: https://business-api.tiktok.com/portal/docs?id=1806817494948930
- Page: https://business-api.tiktok.com/portal/docs?id=1759978341579777
- Page: https://business-api.tiktok.com/portal/docs?id=1739092028876801
- Read: 2026-12-22
- Path: `POST` to our own address (TikTok calls us)
- Sends: nothing by this package. The subscription is one call, `POST /subscription/subscribe/` with `app_id`, `secret`, `subscribe_entity: 'LEAD'`, `callback_url` and `subscription_detail` (`access_token`, `advertiser_id` or `library_id`, optional `page_id`). It needs two secrets **in the body**, which the gate cannot put there, so `subscribeLeads` does not exist here.
- Reads: `object` (1 is a lead), `time`, `entry[]`: `id` (the table says text, the example shows a bare number), `lead_source` (`INSTANT_FORM`, `DIRECT_MESSAGE`), `page_id`, `advertiser_id`, `library_id` (0 without one), `campaign_id`, `adgroup_id`, `ad_id` (all numbers), `create_time`, `changes[]` (`field`, `value`: the person's answers). Signature: header **`X-Open-Signature`**: HMAC-SHA256 of the payload with the app secret, "with lowercase hex digits" (doc 1806817494948930, which is about leads).
- Limits: up to 1,000 updates in one call; "at least once delivery"; failed calls are repeated for 24 hours; we must answer 200. The signature has **no time** in it: only dropping known lead ids stops a replay. "We generate the signature using an *escaped unicode* version of the payload […]. If you just calculate against the decoded bytes, you will end up with a different signature. For example, the string äöå should be escaped to \u00e4\u00f6\u00e5."
- Open: **which header comes.** Doc 1759978341579777 describes `Tiktok-Signature: t=<seconds>,s=<hex>` over `<t>.<body>`, but its example is an event of a TikTok account (`client_key`, `share.video.publish_complete`), and the lead pages never name it. Whether the body arrives already escaped (then the raw bytes are right) or must be escaped first; whether the header's value has a prefix. Whether `ad_id` is our ad or a creative (see `listLeads`). A test lead settles the signature (`POST /page/lead/mock/create/`, doc 1739047132614722).

## Paths this package does not have

### /identity/create/

- Page: https://business-api.tiktok.com/portal/docs?id=1740654203526146
- Page: https://business-api.tiktok.com/portal/docs?id=1843317390059522
- Page: https://business-api.tiktok.com/portal/docs?id=1739593083610113
- Read: 2026-12-22
- Path: `POST /identity/create/`
- Sends: `advertiser_id`, `display_name` (text, required), `image_uri` (the id of an uploaded picture, optional; a default one is used otherwise).
- Reads: `identity_id` (text).
- Limits: the name at most 100 characters; the picture 1:1. An identity made here (`CUSTOMIZED_USER`) can no longer be used on TikTok itself by anyone: "Non-Spark Ads on the TikTok placement are no longer supported". Errors: common codes only.
- Open: whether `can_use_custom_identity: true` on an account (`GET /advertiser/info/` with that field) still means an exception for it. The help page "About changes coming to Custom Identity" (updated March 2026) lists exceptions: Branded Mission, TikTok Shop, manual campaigns with a catalog or with "Smart Creative", and the other two placements alone. None is ours.

### /bc/account/transaction/get/

- Page: https://business-api.tiktok.com/portal/docs?id=1792849810925569
- Read: 2026-12-22
- Path: `GET /bc/account/transaction/get/`
- Sends: `bc_id`, `transaction_level` (`BC`, `ADVERTISER` the default, `PAYMENT_PORTFOLIO`), `filtering` with `account_ids` (list of text, at most 100, only for `ADVERTISER`), `start_time` and `end_time` (`YYYY-MM-DD HH:MM:SS`, in the zone of the account or the Business Center), `transaction_types`, `billing_types` (`CASH`, `CREDIT`); `page`, `page_size`.
- Reads: `transaction_list[]`: `transaction_id` (the same as in `transaction_infos` of a transfer), `account_id` (null at level `BC`), `amount` (number, tax included), `subtotal`, `tax_amount`, `currency`, `amount_type` (`POSITIVE`, `NEGATIVE`, `OTHER`), `transaction_type` (`INCREASE_BALANCE`, `DECREASE_BALANCE`, `ADD_BALANCE`, `REFUND` and nine more), `billing_type`, `timezone` (`UTC+07:00`), `create_time`.
- Limits: `page_size` 1 to 50; at most 365 days; 90 days when no time is given. Finance Manager or Finance Analyst only. Errors: common codes only.
- Open: how soon a transfer appears; the list does not carry our `request_id`, so a lost transfer is matched by account, amount and time.

### /bc/industry/get/

- Page: https://business-api.tiktok.com/portal/docs?id=1883256234796033
- Read: 2026-12-22
- Path: `GET /bc/industry/get/`
- Sends: `lang` (18 values, `en` among them).
- Reads: `industries[]`: `industry_id` (text), `industry_name`, `parent_industry_id` (text or null), `is_selectable` (boolean).
- Limits: **Chinese is the default language**: `lang=en` must be sent. Only rows with `is_selectable: true` can be used for a new account. No pages. It names no Business Center, so `accountOf` of such a request would be null. Errors: common codes only.
- Open: nothing

### /bc/advertiser/disable/

- Page: https://business-api.tiktok.com/portal/docs?id=1752349244331009
- Read: 2026-12-22
- Path: `POST /bc/advertiser/disable/`
- Sends: `bc_id`, `advertiser_ids` (list of text, "Max size =1").
- Reads: `disabled_advertiser_ids[]` (text) and `failed_infos`, a map from the account's id to its reasons: `DELIVERING`, `UNPAID_BILL`, `SUSPENDED`, `UNFINISHED_TRANSFER`, `AUTOPAY_UNBILLED`.
- Limits: it can **never** be undone. The balance goes back to the Business Center. No showing in the last 3 days, no open bill. An admin only. A refusal is in `failed_infos`: `code` 0 alone does not prove that the account was closed. Errors: common codes only.
- Open: nothing

## Error codes

Source: https://business-api.tiktok.com/portal/docs?id=1737172488964097, read on 2026-12-22. Every code of the page is here once.
"Outcome" is `not_applied` unless the class is `transient` or `unknown`, or the note says otherwise.

| Code | TikTok's words | Class | Reason |
| --- | --- | --- | --- |
| 0 | Successful | none | |
| 20001 | Partially successful | `unknown` | part was done |
| 40000 | The parameters provided are invalid | `invalid` | our input |
| 40001 | No permission to perform the related operation | `permission` | no right |
| 40002 | Parameter error, see the message | `invalid` | our input; TikTok's catch-all |
| 40006 | API version incompatible with the parameters | `invalid` | our input |
| 40007 | The operation/object does not exist | `notFound` | object missing |
| 40008 | The endpoint has not been implemented | `invalid` | wrong path |
| 40010 | The domain is not supported | `invalid` | wrong address |
| 40011 | Too many IDs in a single request | `invalid` | our input |
| 40016 | Requests made too frequently (developer app level) | `rate` | throttled |
| 40050 | Duplicated requests have been sent | `conflict` | repeated request; outcome `unknown`, the first may have been carried out |
| 40051 | Invalid API version | `invalid` | wrong version |
| 40052 | ACO material already exists | `conflict` | exists already |
| 40053 | The Video ID is invalid | `invalid` | our input |
| 40065 | Targeting not supported for ages 13-17 in the US | `policy` | advertising rule |
| 40100 | Requests made too frequently (developer app level) | `rate` | throttled |
| 40101 | Invalid parameter values for authentication | `auth` | sign in again |
| 40102 | The access token has expired | `auth` | sign in again |
| 40103 | The refresh token has expired | `auth` | sign in again |
| 40104 | The access token is empty | `auth` | token missing |
| 40105 | Invalid or incorrect access token | `auth` | sign in again |
| 40106 | The core user is invalid | `auth` | wrong token |
| 40107 | Invalid or incorrect refresh token | `auth` | sign in again |
| 40108 | Invalid authorization type (`grant_type`) | `invalid` | wrong request value |
| 40109 | Deciphering Error | `unknown` | page explains nothing |
| 40110 | Invalid authorization code | `auth` | sign in again |
| 40112 | The provided password is incorrect | `unknown` | no password here |
| 40113 | The app has been blocked or does not exist | `permission` | our app |
| 40115 | The authentication timestamp has expired | `auth` | sign in again |
| 40116 | The authentication signature is invalid | `auth` | sign-in refused |
| 40117 | The specified method cannot be used | `invalid` | wrong method |
| 40118 | App or advertiser not on the allowlist | `permission` | approval missing; expected without Smart+ approval |
| 40119 | Developer and advertisers not of the same company | `permission` | wrong account |
| 40121 | The TikTok user is not a TCM creator | `invalid` | wrong user named |
| 40122 | The TCM creator is not in valid regions | `invalid` | wrong user named |
| 40124 | The developer profile is not filled in and approved | `permission` | our app |
| 40125 | The developer doesn't have the permission | `permission` | our app |
| 40131 | Authentication error of `/tt_user/oauth2/…` | `auth` | sign in again |
| 40132 | Too frequent for a certain field value (`pixel_code`) | `rate` | throttled |
| 40133 | Too frequent at the advertiser level | `rate` | throttled |
| 40200 | Task error, "correct usage of the parameters" | `invalid` | our input |
| 40201 | Task is not ready | `transient` | wait and repeat |
| 40202 | Write or update entity conflict | `conflict` | changed meanwhile; "Retry may resolve this issue" |
| 40300 | The advertiser does not exist or has been deleted | `notFound` | account missing |
| 40301 | The advertiser cannot be matched | `notFound` | account missing |
| 40502 | The maximum ad limit has been reached | `quota` | limit reached |
| 40700 | Internal service validation error | `invalid` | our input, by its handling text |
| 40900 | File signature does not match | `invalid` | file |
| 40901 | Video transcoding in process | `transient` | wait and repeat |
| 40902 | Unable to fetch the URL | `transient` | "Retry may resolve" |
| 40903 | The image URL is unavailable, retry | `transient` | "Retry may resolve" |
| 40904 | Illegal image content (format) | `invalid` | file |
| 40905 | The file does not exist | `invalid` | file |
| 40906 | The file is empty | `invalid` | file |
| 40907 | The file is too large | `invalid` | file |
| 40908 | The file type is unsupported | `invalid` | file |
| 40909 | The encryption type is unsupported | `invalid` | file |
| 40910 | The file has expired | `invalid` | file |
| 40911 | The material's name has a duplicate | `conflict` | name taken |
| 40912 | The image URL is unavailable, use a valid one | `invalid` | our link |
| 40913 | Unable to fetch the image | `transient` | "Retry may resolve" |
| 40914 | The file you want to upload is invalid | `invalid` | file |
| 40915 | The file does not meet the specifications | `invalid` | file |
| 41000 | The client IP is on the banned country list | `permission` | our server's country |
| 41001 | The interface is offline, "endpoint path is correct" | `invalid` | wrong or ended path |
| 41002 | The fields provided are not in use | `invalid` | wrong field |
| 50000 | System error | `transient` | TikTok's fault |
| 50002 | Error processing request on TikTok side | `transient` | TikTok's fault |
| 51305 | Satellite service error | `transient` | TikTok's fault |
| 60001 | The system is in maintenance | `transient` | wait and repeat |

- "Return codes starting with 5 (for instance, 51003) indicate service errors": every other 5xxxx is `transient`. A code that is not here is `unknown`.
- **How long to wait** (doc 1740029171730433): after the limit per minute "you need to wait 5 minutes"; after the limit per day until 00:00 UTC. The answer does not say which limit it was. HTTP 5xx: "Wait for about 5 minutes" (doc 1749734684478466). The page names no `Retry-After`.
- HTTP 4xx means a wrong path or method; `404 page not found` also comes when the final `/` of a path is missing.
- The page points to further codes of the Creator Marketplace (doc 1740027843211265); that page is offline and not ours.
- No code is documented for missing money, a missing payment method or an exhausted account quota: see "Not confirmed".

## Corrections to the spec

Where TikTok's page differs from `autobuild/SPEC.md` or adds what a builder must know. The page wins.

- **Q41.905** The codes the table left out have their class above: 40107, 40115, 40116, 40131 `auth`; 40108, 40117, 40121, 40122, 40200, 41001, 41002 `invalid`; 40052 `conflict`; 41000 `permission`; 40109, 40112 `unknown`. All codes the table has are on the page with the meaning it gives. 40042 and 40044 are not on the page, as the spec says.
- **Q41.904, Q41.905** 40050 is a repeated request, so its outcome is `unknown`, not `not_applied`: the first one may have worked.
- **Q41.905** Waiting 300,000 ms is right for the limit per minute only; after the limit per day it lasts until 00:00 UTC, and the answer does not tell them apart.
- **Q41.909** An account where our user is only `ANALYST` (`advertiser_role` in `/bc/asset/get/`) cannot be changed, so by the contract it is not `usable`; `/advertiser/info/`, the last stage, does not say this. The stage before must hand the role on.
- **Q41.909** Two more flags make an identity useless for our ads: `is_gpppa: true` and `can_push_video: false`. The spec leaves out only those with another `available_status`.
- **Q41.910, campaign** `AUTO_BUDGET_INCREASE` raises the budget "by 20%, up to 10 times per day", not "up to tenfold": at most about 6.2 times when each step builds on the last. The rule (always `UNSET`) stands.
- **Q41.910, names** Only Chinese and Japanese are said to count two; Korean is not mentioned, and the ad group page has no counting rule. Counting Korean as two as well is the careful side.
- **Q41.910, bid** A cost target for a lead form is allowed (doc 1843324592169986, with an example), although the path's own page does not list `LEAD_GENERATION`.
- **Q41.910, targeting** With `MANUAL` and no age asked, all five adult groups must be sent: without them TikTok only sets 18+ "for certain ad group creation scenarios" and in the regions of doc 1788755983247362. In automatic mode the ages stand in `spc_audience_age`, whose default is 18+: "18 and older" and "25 and older" can stay automatic.
- **Q41.910, special categories** The spec's rule gives an ad group of a restricted category the automatic mode. Doc 1739381236849665 wants automatic targeting disabled there, "Otherwise, an error will occur": send `MANUAL`, the five adult groups and `GENDER_UNLIMITED`.
- **Q41.910, languages** TikTok has no code for Danish or Norwegian: such a target is refused.
- **Q41.910, ad** `creative_auto_add_toggle` and `auto_add_rule` **cannot be sent together**. Send the first (false) and never the second.
- **Q41.910, ad** A third switch exists: `creative_auto_enhancement_strategy_list`; it is sent as `[]`.
- **Q41.910, ad** `dark_post_status` is valid only with a linked TikTok account, not "always": it is left out with `CUSTOMIZED_USER`.
- **Q41.910, identity** Not only new accounts: "Creating non-Spark Ads using Custom Identities in ad groups that deliver to […] TikTok […] is no longer supported for existing ad accounts" either. With our placement every ad needs `TT_USER` or `BC_AUTH_TT`.
- **Q41.910, call to action** `call_to_action_list` is not enough: with the only identities that work, website ads need `call_to_action_id`, and the lead guide knows nothing else (see `createAd`).
- **Q41.911** An entry of `error_list` has no code of its own, only `error_message`; the ad path has no `error_list`; the ad group budget path answers with empty `data`, so "our id is in the list" cannot be asked there.
- **Q41.911** `setBid` changes the bid of every ad group of the campaign, not of one.
- **Q41.912** Rows to drop from `/ad/get/` carry `UPGRADED_SMART_PLUS_CREATIVE`, not `UPGRADED_SMART_PLUS`. A filter on the spec's value alone would show each creative of our own ads as an ad made by hand.
- **Q41.912, Q41.913** Lists leave deleted objects out unless `primary_status: 'STATUS_ALL'` is sent.
- **Q41.913** The ad group list does have a name filter (`adgroup_name`); only ads have none. How it matches is not said, so the listing under the parent stays.
- **Q41.914** `/tool/targeting/search/` also requires `objective_type` and, for our objectives, `promotion_type`. `/targeting/search/` also requires `targeting_type`, and answers with a map, not a list.
- **Q41.915** Without the filter on `campaign_status`, `adgroup_status` or `ad_status` the spending of deleted objects is missing. Above 20,000 objects the answer is cut, and only the header `X-Tt-Ads-Throttle` says so.
- **Q41.916** A video missing from `/file/video/ad/info/` may also be one that can never be used, and a row may come without `displayable` (the page's example), which is not the same as `false`.
- **Q41.917, leads** The region follows the places the ads target, not the account's time zone. An account in New York that advertises in Sweden has its leads under `eu`.
- **Q41.917, leads** A CSV may have up to 10 MB before TikTok zips it; the gate takes 8,388,608 bytes. A form with a file between the two cannot be read whole; asking per `ad_id` in place of `page_id` would make it smaller.
- **Q41.917, `leadHook.verify`** The page about leads names the header `X-Open-Signature`, HMAC-SHA256 over the payload alone in lower-case hex, not `tiktok-signature: t=…,s=…`. A `verify` that knows only the spec's header refuses every real lead notification if this page is right.
- **Q41.918** A `value` in a currency TikTok's list lacks must be left out with its `currency`.
- **Q41.919, creating** Customers in France, Brazil, Mexico, China and Hong Kong need data the contract has no fields for: refuse them before the request.
- **Q41.919, balance** Any payment portfolio, not only a `SHARED` one, may make the balance another than the account's (see `manager.readBalance`).
- **Q41.920, TADT-1** Approval is given per **ad account**, not only for our app: "have your ad account allowlisted". In the managed way every new account needs it.
- **Q41.920, TADT-4** The lead notification is switched on by the call `/subscription/subscribe/`, once per ad account or form library, with the app secret and a token in its body; the pages read here name no switch in the developer portal.

## Not confirmed

To settle with the live check (`node tools/ads/live-tiktok.mjs`, TADT-5) or by asking TikTok.

- **Q41.905** Which code comes when the Business Center or the account has no money, when no payment method exists, and when an account quota is used up.
- **Q41.909** Which of `timezone` and `display_timezone` rules the days of reports.
- **Q41.910** Whether TikTok refuses or ignores `call_to_action_list` with a linked account; whether a portfolio made for one goal and language works for ads of another, and how long it stays valid.
- **Q41.910** What a repeated `request_id` answers for a campaign or ad group, and for how long it is remembered.
- **Q41.910** Whether `budget_auto_adjust_strategy: 'UNSET'` is accepted from an account without approval for the raising budget (the guides leave the field out).
- **Q41.910** Whether `special_industries` is refused or ignored for advertisers outside the United States and Canada; whether the automatic targeting mode is allowed with it.
- **Q41.910** Whether `creative_auto_enhancement_strategy_list: []` switches the default off for an account that TikTok approved for it; the page says only what the default is.
- **Q41.910** The smallest daily campaign budget: 50 USD in the table per currency (doc 1737585839634433), 20 USD on the budget page (doc 1739381246298114).
- **Q41.910** The largest length of an ad text on the Smart+ path (100 characters on neighbouring pages).
- **Q41.910** Whether `/smart_plus/ad/create/` shares the limit of `/ad/create/` (150 a minute on level Basic).
- **Q41.911** Whether the ad and ad group budget paths can answer `code` 0 without a change; whether `conversion_bid_price` can be changed for a lead form.
- **Q41.913** How long after a lost creation the lists show the object; how the name filter treats brackets.
- **Q41.915** Whether the account level counts deleted objects, and when a day's figures are final.
- **Q41.917** The signature header, its exact form and the escaping of the body; whether an app may be subscribed to several accounts with one address.
- **Q41.917** What a wrong `x-lead-region` answers (an empty file, by the page's wording).
- **Q41.917** Whether `ad_id` in the lead file and in the notification is our ad or one of its creatives.
- **Q41.918** The largest age of an event; whether 20001 occurs.
- **Q41.919** What "32-bit string" means for `request_id`, and what happens to it without approval.
- **Q41.919** Whether a new account starts with a monthly spending limit or without one.
- **Q41.919** How soon a new account and a transfer appear in the lists.

## Fees and taxes on top of a budget

Read on 24 December 2026 for order 484 of the board, on TikTok's public pages only. `H` is `https://ads.tiktok.com/help/article/`, `D` is
`https://business-api.tiktok.com/portal/docs/`.

**No surcharge per country of delivery was found** (Google has one). About 50 tax pages of the help centre were searched. Not found is not a confirmed no.

**Tax comes on top of the advertising amount**, by the address of the business and not by the country where the ad is shown:

- Two ways (`H account-balance-tax-deduction`): added to the payment ("Top up amount = $100 … Final payment amount … = $120"), or taken from the
  balance ("deduction from your account balance based on your daily advertising costs"; of 120 paid in, 100 can be used at 20 %). The page does not
  say which countries have which.
- United States (`H united-states-sales-tax`): Washington since 1 October 2025, New Mexico, West Virginia, Hawaii. Malaysia (`H malaysia-dst`): 8 %,
  "applied whenever you charge money to your account". Also `H eu-uk-vat`, `H india-gst`, `H canada-gst-hst`, `H turkey-vat`, and Brazil from 1 March
  2027 (`H brazil-tax-reform-information-on-advertising-billing-starting-in-2027`).
- In the API: `account_balance` = `valid_account_balance` + `frozen_balance` + `tax` (`D get-the-balance-and-budget-of-ad-accounts/v1.3`); records of
  cost and of transactions have `tax_amount` (`D get-the-cost-records-of-a-bc-and-ad-accounts/v1.3`,
  `D get-the-transaction-records-of-a-bc-or-ad-accounts/v1.3`). `spend` is the "Sum of your total ad spend" and its page does not mention tax
  (`D basic-reports-supported-metrics/v1.3`).

**Our reading, not TikTok's words:** budgets and `spend` are without tax. So where tax is taken from the balance, a month can cost more than its
budgets, and the spending in the reports is lower than the money that left.

**Not confirmed:** whether a budget, `spend` or an account limit counts tax; which way holds for a business in the United States that is billed through
our Business Center. TikTok's advertising terms could not be read (the page shows only a sign-in frame).

## Spending by country

Read on 25 December 2026 for orders 517 and 529 of the board, on TikTok's public documentation only. The numbers are pages of
`https://business-api.tiktok.com/portal/docs?id=<number>`.

- **The report can split spending by country:** dimension `country_code` of `GET /report/integrated/get/`, `report_type` `BASIC` (or `AUDIENCE`), at the
  level of the account or the campaign, also with `stat_time_day` (1751443956638721; for `AUDIENCE` 1751454103714818). `spend` is supported with it
  (1759239462689793). At most 30 days with `stat_time_day` (1740302848100353). It cannot be read by the hour.
- **Whose country it is, is not said.** The field is explained as "Audience country or region code" (1740302848100353). No page says that it is the
  country where the ad was shown, the one the person registered in or the one that was targeted.
- **Unknown:** in `AUDIENCE` reports `None` means "Unknown" (1751454103714818). For `BASIC` no page names such a value.
- **The sum:** no page says that the countries add up to the account's spending.
- **Delay:** the pages differ: "30 minutes" (1738864894606337), about 11 hours (1738864850353154).
- **Tax by country served:** nothing found. The one page that names a place for tax goes by the "contracting address" (`malaysia-dst`).
