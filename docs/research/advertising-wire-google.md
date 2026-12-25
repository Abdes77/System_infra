# Google Ads: what Google's pages say about each operation

For the package `@erp/ads-wire-google` (track TADG, requirement Q41.601). Accounts, structure, creating, changing and errors were read in step TADGS01a; figures, search terms, lead forms, leads, the notification, conversions, results, our manager account and the account cap in step TADGS01b.

## 1. How to read this

- **Versions.** Google Ads API `v26` (newest minor version `v26.3` of 9 December 2026; an address names only `v26`). Data Manager API `v1`.
- **End of `v26`.** Google names a month, November 2027, and says that a version can end on any day of the named month and that dates can change. The first possible end day is **2027-11-01**. `v27` is planned for January 2027. Page: <https://developers.google.com/google-ads/api/docs/sunset-dates>.
- **Day read.** All pages were read on 2026-12-22, with curl. No call was sent to an advertising platform.
- **"The definition"** is Google's machine-readable description: <https://googleads.googleapis.com/$discovery/rest?version=v26> (revision 20261216) and <https://datamanager.googleapis.com/$discovery/rest?version=v1> (revision 20261212). Field names, enum values and codes here were looked up in it. "The proto files" are the same shapes at <https://raw.githubusercontent.com/googleapis/googleapis/master/google/ads/googleads/v26/resources/ad_group.proto> (and `resources/campaign.proto`, `common/ad_type_infos.proto`, `errors/errors.proto` beside it). They also show which fields have presence.
- **"Field page"** is Google's page of one resource, for example <https://developers.google.com/google-ads/api/fields/v26/campaign>. It says per field whether it can be selected, filtered and sorted.
- **Confirmed.** *yes*: a Google page or the definition says it. *partly*: the shape is confirmed, but the named detail is not. *no*: nothing we could read says it. "Confirmed" never means "tried": only a live check proves behaviour (section 7).
- **Section 6 wins** over `autobuild/archive/TADG/SPEC.md` for every later step.
- **All values are invented**: accounts `1234567890` (customer) and `9876543210` (manager), object numbers such as `111`, addresses at `example.com`.

## 2. What exists and is used

| Need | What is used | Where |
| --- | --- | --- |
| Pattern of a pure package | `packages/stock`: `package.json` with one entry and `"sideEffects": false`, `tsconfig.json`, `test/imports.test.ts` | copied as a pattern to `packages/ads-wire-google`; one line each in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs` |
| SHA-256 | `@noble/hashes` 2.4 (MIT, in the catalog); used the same way in `packages/records/src/rollup/match.ts` | `src/hash.ts` (results), the hash test of `src/wire.ts` |
| Phone numbers | `libphonenumber-js` 1.13 (MIT, in the catalog); used the same way in `packages/server/src/inbox/leads-resolve.ts` | country and number of a call asset; the number before hashing |
| Sending, secrets, limits | the gate `packages/egress`: request body at most 262,144 bytes, answer 1,048,576 bytes unless asked for more, `{{secret:<name>}}` in path, query and headers only | the server sends what the wire builds; the package never imports the gate |
| Generated tests | `mulberry32`, the seeded generator in `packages/tax/test/calc-generate.ts` (also in `packages/stock/test/generate.ts`) | copied into this package's `test/`; no new package |
| Language numbers | facts from Google's table, typed by hand | `src/vendor/languages.json`; source <https://developers.google.com/google-ads/api/data/codes-formats>, "Languages" |
| Time zones | `Intl` of the language itself | only where a day is needed from `ctx.now`; start and end are sent as days in the account's zone, so they need no conversion |
| Base64 | the language itself (`btoa`; no Node built-in) | `src/media.ts` |
| SDK packages | none was opened: every name below comes from the definition or a page. In the npm registry only version and licence were read: `google-ads-api` 26.1.0 (MIT), `@google-ads/datamanager` 1.7.1 (Apache-2.0) | not a dependency, nothing copied |

## 3. Operations

What holds for every operation (pages: <https://developers.google.com/google-ads/api/rest/auth>, <https://developers.google.com/google-ads/api/rest/design/json-mappings>, <https://developers.google.com/google-ads/api/docs/best-practices/quotas>):

- Host `googleads.googleapis.com`. Headers `Authorization: Bearer …`, `Content-Type: application/json`, and `login-customer-id` (digits, no hyphens) when the call is made through a manager. The answer carries the header `request-id`.
- **No developer token.** The definition calls the errors about it "Deprecated: Developer tokens have been sunset", and Google's REST samples no longer send it. (A summary box on the auth page still mentions it.)
- JSON names are lowerCamelCase. GAQL is snake_case, also inside REST. `int64` values are text in JSON (`"amountMicros": "50000000"`). Empty lists are left out.
- One search or one changed object is one operation of the day. Following pages of a search are free. A refused request counts too. One mutate takes at most 10,000 operations.
- A **mutate** answers `200` with resource names only (`responseContentType` is not sent).

### listAccounts

- Page: https://developers.google.com/google-ads/api/docs/account-management/listing-accounts ; https://developers.google.com/google-ads/api/docs/account-management/get-account-hierarchy ; https://developers.google.com/google-ads/api/fields/v26/customer_client
- Read: 2026-12-22
- Confirmed: yes
- Request: first turn `GET https://googleads.googleapis.com/v26/customers:listAccessibleCustomers`; every other turn `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search`
- Sent: first turn no body. Second kind of turn: `SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.status, customer.manager FROM customer LIMIT 1`. For a manager: `SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.time_zone, customer_client.status, customer_client.manager, customer_client.level FROM customer_client WHERE customer_client.manager = FALSE AND customer_client.id > 0 ORDER BY customer_client.id LIMIT 500`
- Answer: first turn `{ "resourceNames": ["customers/1234567890", …] }`. Then `results[].customer` or `results[].customerClient` with the same names in camelCase. `status` is `ENABLED`, `CANCELED`, `SUSPENDED` or `CLOSED`.
- Limits: the first turn gives only accounts the signed-in person was added to directly, never the accounts below a manager. It ignores `login-customer-id`. `customer_client` exists only for managers and holds all levels below, and the manager itself.
- Errors: `authenticationError.NOT_ADS_USER` (the Google account has no Google Ads account), `authenticationError.CUSTOMER_NOT_FOUND`, `authorizationError.CUSTOMER_NOT_ENABLED` (a closed account cannot be read), `authorizationError.USER_PERMISSION_DENIED` (wrong or missing `login-customer-id`).
- Note: on `customer_client` every field of `ORDER BY` must also be in `SELECT`, otherwise Google answers `requestError.UNKNOWN` (https://developers.google.com/google-ads/api/docs/query/ordering-limiting). An account can be reached both directly and through a manager, so the same id can appear twice with a different `managerId`.

### getAccount

- Page: https://developers.google.com/google-ads/api/fields/v26/customer ; https://developers.google.com/google-ads/api/rest/common/search
- Read: 2026-12-22
- Confirmed: yes
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search`
- Sent: `SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.status, customer.manager FROM customer LIMIT 1`
- Answer: `results[0].customer` with `id`, `descriptiveName`, `currencyCode`, `timeZone`, `status`, `manager`.
- Limits: one row. The page has no field that says whether the account can pay (`payable` stays null).
- Errors: `authorizationError.CUSTOMER_NOT_ENABLED`, `authorizationError.USER_PERMISSION_DENIED`, `authenticationError.CUSTOMER_NOT_FOUND` (also for about five minutes after an account was created: https://developers.google.com/google-ads/api/docs/best-practices/common-errors).
- Note: `descriptiveName` is optional at Google and may be missing; that is an empty name, not an unreadable answer.

### listObjects

- Page: https://developers.google.com/google-ads/api/rest/common/search ; https://developers.google.com/google-ads/api/fields/v26/campaign ; https://developers.google.com/google-ads/api/fields/v26/ad_group ; https://developers.google.com/google-ads/api/fields/v26/ad_group_ad ; https://developers.google.com/google-ads/api/fields/v26/asset_group ; https://developers.google.com/google-ads/api/fields/v26/keyword_view ; https://developers.google.com/google-ads/api/docs/query/cookbook
- Read: 2026-12-22
- Confirmed: yes
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search`
- Sent: a body `{ "query": …, "pageToken": … }`, never `pageSize`. The fields per kind; each query also selects `campaign.id`, `campaign.campaign_budget` and `campaign.advertising_channel_type` (for our ids):
  - campaign, `FROM campaign`: `campaign.name`, `campaign.status`, `campaign.end_date_time`, `campaign_budget.amount_micros`, `campaign_budget.total_amount_micros`, `campaign_budget.period`, `campaign_budget.explicitly_shared`, `campaign_budget.reference_count`. Where: `campaign.status != 'REMOVED' AND campaign.id > 0 ORDER BY campaign.id LIMIT 500`.
  - ad group, `FROM ad_group`: `ad_group.id`, `ad_group.name`, `ad_group.status`.
  - asset group, `FROM asset_group`: `asset_group.id`, `asset_group.name`, `asset_group.status`, `asset_group.primary_status`, `asset_group.primary_status_reasons`, `asset_group.final_urls`, `asset_group.final_url_suffix`.
  - ad, `FROM ad_group_ad`: `ad_group.id`, `ad_group_ad.ad.id`, `ad_group_ad.ad.name`, `ad_group_ad.status`, `ad_group_ad.ad.final_urls`, `ad_group_ad.ad.final_url_suffix`, `ad_group_ad.policy_summary.approval_status`, `ad_group_ad.policy_summary.review_status`, `ad_group_ad.policy_summary.policy_topic_entries`.
  - keyword, `FROM keyword_view`: `ad_group.id`, `ad_group_criterion.criterion_id`, `ad_group_criterion.keyword.text`, `ad_group_criterion.keyword.match_type`, `ad_group_criterion.status`, `ad_group_criterion.approval_status`, `ad_group_criterion.disapproval_reasons`, `ad_group_criterion.final_urls`; add `ad_group_criterion.negative = FALSE`.
- Answer: `{ "results": [{ "campaign": {…}, "campaignBudget": {…} }], "nextPageToken": …, "fieldMask": … }`. Topics stand in `adGroupAd.policySummary.policyTopicEntries[].topic`. `approvalStatus`: `DISAPPROVED`, `APPROVED_LIMITED`, `APPROVED`, `AREA_OF_INTEREST_ONLY`. `reviewStatus`: `REVIEW_IN_PROGRESS`, `REVIEWED`, `UNDER_APPEAL`, `ELIGIBLE_MAY_SERVE`. A keyword's `approvalStatus`: `APPROVED`, `DISAPPROVED`, `PENDING_REVIEW`, `UNDER_REVIEW`. An asset group's `primaryStatus`: `ELIGIBLE`, `PAUSED`, `REMOVED`, `NOT_ELIGIBLE`, `LIMITED`, `PENDING`, with reasons `ASSET_GROUP_LIMITED`, `ASSET_GROUP_DISAPPROVED`, `ASSET_GROUP_UNDER_REVIEW` and others.
- Limits: a page is always 10,000 rows; `LIMIT` is allowed and is what keeps our answers small. A page token lives about two hours, and the query must stay exactly the same.
- Errors: `requestError.PAGE_SIZE_NOT_SUPPORTED`, `requestError.INVALID_PAGE_TOKEN`, `requestError.EXPIRED_PAGE_TOKEN`, `queryError.*`.
- Note: `campaign_budget.*` can only be selected `FROM campaign` (it is not among the attributed resources of the others): take the budget number from the resource name in `campaign.campaign_budget`. No `segments.*` field in these queries: a segmented query leaves out objects without impressions (https://developers.google.com/google-ads/api/docs/reporting/zero-metrics). An enum may be `UNKNOWN` for things newer than `v26`. Children of a removed parent are still returned (section 6, C4).

### getObject

- Page: https://developers.google.com/google-ads/api/docs/concepts/retrieving-objects ; https://developers.google.com/google-ads/api/docs/query/cookbook ; the field pages of listObjects
- Read: 2026-12-22
- Confirmed: partly (that removed objects are returned follows from Google's own samples, see OP7)
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search`
- Sent: the fields of listObjects, without a status filter, `LIMIT 1`, and one of `campaign.id = 111`; `ad_group.id = 222`; `asset_group.id = 333`; `ad_group.id = 222 AND ad_group_ad.ad.id = 444`; `ad_group.id = 222 AND ad_group_criterion.criterion_id = 555`.
- Answer: as listObjects; no `results` means that the object does not exist (null).
- Limits: one row.
- Errors: as listObjects. A number that does not exist is an empty answer, not an error.
- Note: `REMOVED` is final at Google; nothing brings an object back.

### findByMarker

- Page: https://developers.google.com/google-ads/api/docs/query/grammar ; https://developers.google.com/google-ads/api/docs/query/case-sensitivity ; the field pages of listObjects
- Read: 2026-12-22
- Confirmed: yes
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search`
- Sent: the fields of listObjects and one condition: `campaign.name LIKE '%[[]abcdefghijkl[]]%'`, the same on `ad_group.name` and `asset_group.name`; for ads `ad_group_ad.ad.final_url_suffix LIKE '%abcdefghijkl%'` or `asset_group.final_url_suffix LIKE '%abcdefghijkl%'`.
- Answer: as listObjects; removed objects are included, because no status filter is sent.
- Limits: `LIKE` works only on single text fields. `ad_group_ad.ad.final_urls` is a list, so it cannot be searched with `LIKE`; `final_url_suffix`, `name` and all fields above can be filtered.
- Errors: `queryError.BAD_ESCAPE_SEQUENCE`, `queryError.INVALID_VALUE_WITH_LIKE_OPERATOR`, `queryError.OPERATOR_FIELD_MISMATCH`.
- Note: `LIKE` ignores upper and lower case. `parse` therefore compares the marker again, exactly.

### findTargets

- Page: https://developers.google.com/google-ads/api/fields/v26/geo_target_constant ; https://developers.google.com/google-ads/api/fields/v26/user_interest ; https://developers.google.com/google-ads/api/docs/targeting/criteria ; https://developers.google.com/google-ads/api/data/geotargets
- Read: 2026-12-22
- Confirmed: partly (that a segment without a Demand Gen availability is refused is our reading)
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search`
- Sent: places: `SELECT geo_target_constant.id, geo_target_constant.canonical_name, geo_target_constant.country_code, geo_target_constant.target_type, geo_target_constant.status FROM geo_target_constant WHERE geo_target_constant.name LIKE '%Lyon%' AND geo_target_constant.country_code = 'FR' AND geo_target_constant.status = 'ENABLED' LIMIT 25`. Interests: `SELECT user_interest.user_interest_id, user_interest.name, user_interest.taxonomy_type, user_interest.launched_to_all, user_interest.availabilities FROM user_interest WHERE user_interest.name LIKE '%Home%' AND user_interest.taxonomy_type IN ('AFFINITY', 'IN_MARKET') LIMIT 100`
- Answer: `results[].geoTargetConstant` (`id`, `canonicalName`) or `results[].userInterest` (`userInterestId`, `name`, `launchedToAll`, `availabilities[].channel.advertisingChannelType`, `availabilities[].channel.availabilityMode`).
- Limits: **a place is found by its English name only** ("best available English name"). Place status is `ENABLED` or `REMOVAL_PLANNED`. `user_interest.availabilities` cannot be filtered in the query.
- Errors: `queryError.*`. Later, when a place is used: `criterionError.INVALID_CRITERION_ID` for places under US sanctions.
- Note: Google's page also recommends `POST /v26/geoTargetConstants:suggest`, which takes local names. It carries no account in its address, so `accountOf` could not name one; the wire does not use it.

### createCampaign

- Page: https://developers.google.com/google-ads/api/docs/campaigns/search-campaigns/getting-started ; https://developers.google.com/google-ads/api/performance-max/create-campaign ; https://developers.google.com/google-ads/api/performance-max/create-campaign-criteria ; https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign ; https://developers.google.com/google-ads/api/docs/targeting/criteria ; https://developers.google.com/google-ads/api/docs/targeting/location-targeting ; https://developers.google.com/google-ads/api/docs/campaigns/bidding/strategy-types ; https://developers.google.com/google-ads/api/docs/best-practices/system-limits
- Read: 2026-12-22
- Confirmed: partly (see OP2, OP5, OP9 and OP17)
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:mutate`
- Sent: `mutateOperations[]` in this order, without `partialFailure`:
  - `campaignBudgetOperation.create`: `resourceName` `customers/1234567890/campaignBudgets/-1`, `name`, `amountMicros`, `period` `DAILY`, `deliveryMethod` `STANDARD`, `explicitlyShared` false.
  - `campaignOperation.create`: `resourceName` `customers/1234567890/campaigns/-2`, `name`, `status` `PAUSED`, `campaignBudget` (the name with `-1`), `advertisingChannelType` `SEARCH`, `PERFORMANCE_MAX` or `DEMAND_GEN` (no `advertisingChannelSubType`), `startDateTime` `2027-01-05 00:00:00`, `endDateTime` `2027-02-05 23:59:59`, `containsEuPoliticalAdvertising` `DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING`, `geoTargetTypeSetting.positiveGeoTargetType` `PRESENCE`, `geoTargetTypeSetting.negativeGeoTargetType` `PRESENCE`, the bid, and per kind:
    - search: `networkSettings` with `targetGoogleSearch` true and `targetSearchNetwork`, `targetContentNetwork`, `targetPartnerSearchNetwork` false; `aiMaxSetting.enableAiMax` false; `assetAutomationSettings` (OP4).
    - Performance Max: `brandGuidelinesEnabled` false; `assetAutomationSettings` (OP4).
    - Demand Gen: `demandGenCampaignSettings.upgradedTargeting` false; no `assetAutomationSettings` (OP4).
  - the bid: `targetSpend.cpcBidCeilingMicros` (`max_clicks`, search and Demand Gen); `maximizeConversions: {}` (`max_conversions`, all three); `target_cost`: `maximizeConversions.targetCpaMicros` on search and Performance Max, `targetCpa.targetCpaMicros` on Demand Gen.
  - `campaignCriterionOperation.create`, one per limit, each with `campaign`: `location.geoTargetConstant` `geoTargetConstants/21167`; the same with `negative` true; `proximity` with `geoPoint.latitudeInMicroDegrees`, `geoPoint.longitudeInMicroDegrees`, `radius`, `radiusUnits` `KILOMETERS`; `language.languageConstant` `languageConstants/1003` (**never on search**, see Note); `ageRange.type`; `gender.type`; `keyword` with `text` and `matchType` `PHRASE` and `negative` true. No `status` on a negative one.
- Answer: `mutateOperationResponses[]`, one per operation in the same order: `[0].campaignBudgetResult.resourceName` `customers/1234567890/campaignBudgets/777`, `[1].campaignResult.resourceName` `customers/1234567890/campaigns/111`, then `campaignCriterionResult`.
- Limits: campaign name 256 characters, no line breaks, unique among enabled and paused campaigns. Radius at most 800 km (system limits, `criterionError.INVALID_PROXIMITY_RADIUS`) and at least 1 km (<https://support.google.com/google-ads/answer/1722043>). Keyword 80 characters, 10 words. 10,000 negative keywords on a Performance Max campaign. Demand Gen needs at least 5 USD a day or the same in the account's currency (`currency_constant.demand_gen_info.minimum_budget_per_day_micros`). Performance Max takes no other bid than `maximizeConversions` or `maximizeConversionValue`. Age steps: `AGE_RANGE_18_24`, `25_34`, `35_44`, `45_54`, `55_64`, `65_UP`, `UNDETERMINED`; gender: `MALE`, `FEMALE`, `UNDETERMINED`.
- Errors: `campaignError.DUPLICATE_CAMPAIGN_NAME`; `campaignBudgetError.BUDGET_BELOW_PER_DAY_MINIMUM` (the lowest amount stands in `details.budgetPerDayMinimumErrorDetails.minimumBudgetAmountMicros`); `campaignBudgetError.NON_MULTIPLE_OF_MINIMUM_CURRENCY_UNIT`; `biddingError.BID_TOO_MANY_FRACTIONAL_DIGITS`; `dateRangeError.CANNOT_SET_DATE_TO_PAST`; `contextError.OPERATION_NOT_PERMITTED_FOR_CONTEXT` (a bid or a language the kind does not take); `criterionError.CANNOT_TARGET_LANGUAGE`; `criterionError.CANNOT_EXCLUDE_ALL_TARGETS`; `campaignCriterionError.CANNOT_SET_STATUS_FOR_EXCLUDED_CRITERIA`; `settingError.SETTING_VALUE_NOT_COMPATIBLE_WITH_CAMPAIGN`; `campaignError.HEC_AGREEMENT_REQUIRED` (housing, employment, credit).
- Note: a campaign is created `ENABLED` and a budget shared unless the request says otherwise. The name of a budget that is not shared follows the campaign's name. Performance Max turns brand guidelines on by itself, and then a name and a logo must be linked in the same request: hence `brandGuidelinesEnabled` false. No place means the whole world. Search: from January 2027 a language criterion is refused (`contextError.OPERATION_NOT_PERMITTED_FOR_CONTEXT`). Performance Max: a language holds only outside Google Search; on Google Search, Google matches by the language of the ad and the landing page, so the wire cannot promise the language there (https://developers.google.com/google-ads/api/performance-max/create-campaign-criteria).

### createAdGroup

- Page: https://developers.google.com/google-ads/api/docs/campaigns/create-ad-groups ; https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign ; https://developers.google.com/google-ads/api/docs/demand-gen/audience-targeting ; https://developers.google.com/google-ads/api/docs/targeting/targeting-settings ; https://support.google.com/google-ads/answer/10537509
- Read: 2026-12-22
- Confirmed: partly (`userInterest` on Demand Gen: OP6; the effect of `optimizedTargetingEnabled`: OP18)
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:mutate`
- Sent: `adGroupOperation.create`: `resourceName` `customers/1234567890/adGroups/-1`, `campaign`, `name`, `status`; on search `type` `SEARCH_STANDARD`; on Demand Gen no `type`, and `optimizedTargetingEnabled` false. On both kinds then `adGroupCriterionOperation.create`, each with `adGroup`: `ageRange.type` and `gender.type` with `negative` true (C23). `userInterest.userInterestCategory` `customers/1234567890/userInterests/80432` would stand beside them on Demand Gen, but is refused today (section 8).
- Answer: `mutateOperationResponses[0].adGroupResult.resourceName` `customers/1234567890/adGroups/222`.
- Limits: name fewer than 255 characters, unique in the campaign, no line breaks.
- Errors: `adGroupError.DUPLICATE_ADGROUP_NAME`, `adGroupError.CANNOT_ADD_AD_GROUP_FOR_CAMPAIGN_TYPE`, `adGroupError.AD_GROUP_TYPE_NOT_VALID_FOR_ADVERTISING_CHANNEL_TYPE`, `criterionError.INVALID_USER_INTEREST`, `criterionError.CANNOT_ADD_AUDIENCE_SEGMENT_CRITERION_WHEN_AUDIENCE_GROUPED_IS_SET`, `criterionError.CANNOT_EXCLUDE_ALL_TARGETS`, `criterionError.CANNOT_TARGET_ONLY_UNDETERMINED`.
- Note: age and gender only narrow as exclusions. A positive age or gender criterion is for reports and bids only, and the ads still go to everyone. Without `demandGenAdGroupSettings.channelControls` a Demand Gen ad group runs on all channels, the Google Display Network included; the spec does not limit this.

### createAd

- Page: https://developers.google.com/google-ads/api/docs/responsive-search-ads/create-responsive-search-ads ; https://developers.google.com/google-ads/api/docs/assets/working-with-assets ; https://developers.google.com/google-ads/api/docs/assets/asset-automation-settings ; https://developers.google.com/google-ads/api/data/call-to-action-translations ; https://support.google.com/google-ads/answer/17091672 ; https://developers.google.com/google-ads/api/docs/ads/upgraded-urls/fields ; https://developers.google.com/google-ads/api/docs/best-practices/system-limits
- Read: 2026-12-22
- Confirmed: partly (the form of the phone number; OP1)
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:mutate`
- Sent: `adGroupAdOperation.create` with `adGroup`, `status` and `ad.finalUrls`, `ad.finalUrlSuffix`, and
  - search: `ad.responsiveSearchAd` with `headlines[].text`, `descriptions[].text`, `path1`, `path2`.
  - Demand Gen: `ad.name` and `ad.demandGenMultiAssetAd` with `headlines[].text`, `descriptions[].text`, `businessName` (plain text), `callToActionText`, `logoImages[].asset`, `marketingImages[].asset` (1.91:1), `squareMarketingImages[].asset` (1:1), `portraitMarketingImages[].asset` (4:5), `tallPortraitMarketingImages[].asset` (9:16); and beside `ad` the list `adGroupAdAssetAutomationSettings` (OP4).
  - lead form, search only: `campaignAssetOperation.create` with `campaign`, `asset` `customers/1234567890/assets/666`, `fieldType` `LEAD_FORM`.
  - phone, search only: `assetOperation.create` with `resourceName` `customers/1234567890/assets/-1` and `callAsset.countryCode` (two letters), `callAsset.phoneNumber`; then `adGroupAssetOperation.create` with `adGroup`, `asset` (the `-1` name), `fieldType` `CALL`.
  - with a link: `partialFailure` true.
  - **Values of `callToActionText`** (Google's English list for Demand Gen multi asset ads): `Apply Now`, `Book Now`, `Contact Us`, `Download`, `Learn More`, `Visit Site`, `Shop Now`, `Sign Up`, `Get Quote`, `Subscribe`, `See More`, `Visit Store`, `Call Now`, `View Menu`, `Get Offer`, `Test Drive`, `Schedule Now`, `Donate Now`, or their exact translation from the same page. `Install` is on the list for responsive display ads but is **not** taken on Demand Gen. Ours: `learn_more` → `Learn More`, `contact_us` → `Contact Us`, `get_quote` → `Get Quote`, `book_now` → `Book Now`, `call_now` → `Call Now`, `shop_now` → `Shop Now`, `sign_up` → `Sign Up`.
- Answer: `mutateOperationResponses[0].adGroupAdResult.resourceName` `customers/1234567890/adGroupAds/222~444`; for the links `assetResult`, `campaignAssetResult`, `adGroupAssetResult`; failures in `partialFailureError` (OP14).
- Limits: search: 3 to 15 headlines of 30, 2 to 4 descriptions of 90, all different; `path1` and `path2` of 15 each, `path2` only with `path1`. Demand Gen: 1 to 5 headlines of display width 30 (Google's help page allows 40 when at least one has 30 or fewer), 1 to 5 descriptions of 90, business name 25, 1 to 5 logos, at most 20 images over all four lists, with at least one 1.91:1 or one 1:1. Final address 2,084 bytes with its `https://` (system limits); the help page for Demand Gen says 2,048 characters, so stay within 2,048 there.
- Errors: `adError.LINE_TOO_WIDE`, `adError.CANNOT_SET_PATH2_WITHOUT_PATH1`, `assetError.DUPLICATE_ASSET` (the same text twice), `assetError.INVALID_CALL_TO_ACTION_TEXT` or `adError.INVALID_CALL_TO_ACTION_TEXT`, `stringLengthError.TOO_LONG` (final address), `policyFindingError.POLICY_FINDING` (topics in `details.policyFindingDetails.policyTopicEntries[].topic`), `assetLinkError.*`, `assetError.CALL_INVALID_PHONE_NUMBER`, `assetError.CALL_INVALID_COUNTRY_CODE`, `contextError.OPERATION_NOT_PERMITTED_FOR_CONTEXT` (a lead form on Demand Gen).
- Note: the section "Demand Gen call-to-action text" of the page https://developers.google.com/google-ads/api/data/call-to-action-translations names `DemandGenMultiAssetAdInfo` and says how its list differs from that of responsive display ads. There is no field for a 16:9 image. **Lead forms cannot be linked to Demand Gen** (section 6, C1). Examples of a phone number are `1234567890` and `(123)456-7890`: send the national number beside `countryCode`.

### createKeywords

- Page: https://developers.google.com/google-ads/api/docs/targeting/criteria ; https://developers.google.com/google-ads/api/docs/best-practices/partial-failures ; https://developers.google.com/google-ads/api/reference/rpc/v26/AdGroupCriterionService/MutateAdGroupCriteria
- Read: 2026-12-22
- Confirmed: partly (what Google answers for a keyword that is there already is not written)
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/adGroupCriteria:mutate`
- Sent: `partialFailure` true and `operations[].create` with `adGroup`, `status` `ENABLED`, `keyword.text`, `keyword.matchType` `EXACT`, `PHRASE` or `BROAD`.
- Answer: `results[]`, one per operation in the same order, `resourceName` `customers/1234567890/adGroupCriteria/222~555`; failures in `partialFailureError` (section 4).
- Limits: 80 characters and 255 UTF-8 bytes; 10 words. Allowed signs: letters, digits, space, `_ # $ & - " [ ] ' + . / :` and the euro and pound signs. Refused: `@ % ^ ! ( ) = { } ; ~ < > ? \ , |` and a backquote. `*` only in negative keywords.
- Errors: `criterionError.KEYWORD_TEXT_TOO_LONG`, `criterionError.KEYWORD_HAS_TOO_MANY_WORDS`, `criterionError.KEYWORD_HAS_INVALID_CHARS`, `adGroupCriterionError.INVALID_KEYWORD_TEXT`, `policyViolationError.POLICY_ERROR` (keywords use this one, not `policyFindingError`).
- Note: with AI Max on, Google treats every keyword as broad match, whatever `matchType` says, unless search term matching is off in the ad group (https://developers.google.com/google-ads/api/docs/campaigns/ai-max-for-search-campaigns/getting-started); createCampaign sends it off.

### addNegativeKeywords

- Page: https://developers.google.com/google-ads/api/docs/targeting/criteria ; https://developers.google.com/google-ads/api/performance-max/create-campaign-criteria ; https://support.google.com/google-ads/answer/14509385
- Read: 2026-12-22
- Confirmed: yes for search and Performance Max; no for Demand Gen (OP19)
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/campaignCriteria:mutate`
- Sent: `partialFailure` true and `operations[].create` with `campaign`, `negative` true, `keyword.text`, `keyword.matchType` `PHRASE`. No `status`.
- Answer: `results[].resourceName` `customers/1234567890/campaignCriteria/111~666`, same order; failures in `partialFailureError`.
- Limits: as createKeywords; at campaign level a keyword can only be negative. 10,000 on a Performance Max campaign.
- Errors: as createKeywords, and `campaignCriterionError.CANNOT_ADD_EXISTING_FIELD`, `campaignCriterionError.CANNOT_SET_STATUS_FOR_EXCLUDED_CRITERIA`.
- Note: on Demand Gen the wire refuses (`keyword_not_supported`); the kind stands in the campaign's id.

### setStatus

- Page: https://developers.google.com/google-ads/api/rest/common/mutate ; https://developers.google.com/google-ads/api/rest/examples ; https://developers.google.com/google-ads/api/performance-max/common-errors
- Read: 2026-12-22
- Confirmed: yes
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/campaigns:mutate`, or `…/adGroups:mutate`, `…/assetGroups:mutate`, `…/adGroupAds:mutate`, `…/adGroupCriteria:mutate`
- Sent: `{ "operations": [{ "update": { "resourceName": "customers/1234567890/campaigns/111", "status": "PAUSED" }, "updateMask": "status" }] }`; to remove `{ "operations": [{ "remove": "customers/1234567890/campaigns/111" }] }`.
- Answer: `results[0].resourceName`.
- Limits: removing is final. `REMOVED` is never written as a status; it is a `remove` operation.
- Errors: `assetGroupError.CANNOT_REMOVE_ALL_ASSET_GROUPS_FROM_CAMPAIGN` (the last asset group of a campaign), `adGroupAdError.CANNOT_OPERATE_ON_REMOVED_ADGROUPAD`, `contextError.OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE`, `operationAccessDeniedError.OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE`, `campaignError.INVALID_STATUS_CHANGE`, `mutateError.RESOURCE_NOT_FOUND`.
- Note: the same operations also work inside `googleAds:mutate`. Google says that a Performance Max campaign "must always have at least one active asset group"; the error text speaks only of removing. Whether the last one can be paused is not confirmed (C5).

### setBudget

- Page: https://developers.google.com/google-ads/api/docs/campaigns/budgets/assign-budgets ; https://developers.google.com/google-ads/api/docs/campaigns/budgets/restrictions-errors
- Read: 2026-12-22
- Confirmed: partly (OP3: the second operation when nothing changes)
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:mutate`
- Sent: `mutateOperations[0].campaignBudgetOperation` with `update` (`resourceName` `customers/1234567890/campaignBudgets/777`, `amountMicros`) and `updateMask` `amountMicros`; `[1].campaignOperation` with `update` (`resourceName` `customers/1234567890/campaigns/111`, `campaignBudget` `customers/1234567890/campaignBudgets/777`) and `updateMask` `campaignBudget`.
- Answer: `mutateOperationResponses[0].campaignBudgetResult.resourceName`, `[1].campaignResult.resourceName`.
- Limits: the amount must be a multiple of the currency's smallest unit. On a day Google can spend more than the daily amount, but in a month at most 30.4 times the amount. Demand Gen has a minimum (createCampaign).
- Errors: `campaignBudgetError.BUDGET_BELOW_PER_DAY_MINIMUM`, `campaignBudgetError.CAMPAIGN_BUDGET_REMOVED`, `campaignBudgetError.CANNOT_USE_IMPLICITLY_SHARED_CAMPAIGN_BUDGET_WITH_MULTIPLE_CAMPAIGNS`, `campaignError.CANNOT_CHANGE_BUDGET_PERIOD`, `campaignError.CANNOT_CHANGE_BUDGET_ON_CAMPAIGN_WITH_TRIALS`.
- Note: **Google warns** that what a campaign has spent on its old budget is ignored when it gets another budget: 10 spent, then a new budget of 11 on the same day, can cost 21. This happens when a person exchanged the budget and our request puts ours back. Whoever sends this counts that day with both budgets.

### setEndDay

- Page: https://developers.google.com/google-ads/api/docs/campaigns/create-campaigns ; https://developers.google.com/google-ads/api/rest/examples
- Read: 2026-12-22
- Confirmed: yes
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/campaigns:mutate`
- Sent: `operations[0]` with `update` (`resourceName`, `endDateTime` `2027-02-05 23:59:59`) and `updateMask` `endDateTime`.
- Answer: `results[0].resourceName`.
- Limits: form `yyyy-MM-dd HH:mm:ss` in the account's time zone, no offset. For whole days the time must be `23:59:59`.
- Errors: `dateRangeError.CANNOT_SET_DATE_TO_PAST`, `campaignError.CANNOT_SET_DATE_TO_PAST`, `dateRangeError.START_DATE_AFTER_END_DATE`, `dateError.DATE_RANGE_ERROR_END_TIME_MUST_BE_THE_END_OF_A_DAY`, `campaignError.INVALID_OPERATION_IF_SERVING_STATUS_HAS_ENDED`.
- Note: a mask with `endDateTime` and no value would make the campaign run without an end. The wire must never send that.

### setBid

- Page: https://developers.google.com/google-ads/api/docs/campaigns/bidding/assign-strategies ; https://developers.google.com/google-ads/api/docs/campaigns/bidding/strategy-types ; https://developers.google.com/google-ads/api/docs/client-libs/java/field-masks
- Read: 2026-12-22
- Confirmed: partly (the masks are shown for `maximizeConversions`; for `targetSpend` and `targetCpa` they follow the same rule)
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/campaigns:mutate`
- Sent: `operations[0]` with `update.resourceName`, the one field of the strategy when it has a value, and always its mask: `max_clicks` → `targetSpend.cpcBidCeilingMicros`; `max_conversions` → `maximizeConversions.targetCpaMicros` with no value; `target_cost` → `maximizeConversions.targetCpaMicros` (search, Performance Max) or `targetCpa.targetCpaMicros` (Demand Gen) with the value.
- Answer: `results[0].resourceName`.
- Limits: a campaign has one strategy; naming a field of another strategy switches to it. `maximizeConversions.cpcBidCeilingMicros` works only on shared (portfolio) strategies.
- Errors: `fieldMaskError.FIELD_HAS_SUBFIELDS` (a mask that names only `maximizeConversions`), `contextError.OPERATION_NOT_PERMITTED_FOR_CONTEXT` (`targetCpa` on search, `maximizeConversions.targetCpaMicros` on Demand Gen), `biddingError.BIDDING_STRATEGY_TRANSITION_NOT_ALLOWED`, `biddingError.BID_TOO_MANY_FRACTIONAL_DIGITS`, `biddingError.BID_TOO_SMALL`.
- Note: `max_conversions` on Demand Gen has no confirmed mask, because the only settable field of `maximizeConversions` is one that Demand Gen refuses with a value (section 7).

### uploadImage

- Page: https://developers.google.com/google-ads/api/docs/assets/working-with-assets ; https://developers.google.com/google-ads/api/performance-max/asset-requirements
- Read: 2026-12-22
- Confirmed: yes
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/assets:mutate`
- Sent: `{ "operations": [{ "create": { "name": "…", "imageAsset": { "data": "<base64>" } } }] }`. No `type` and no `mimeType` (OP15).
- Answer: `results[0].resourceName` `customers/1234567890/assets/666`; our id is the last number.
- Limits: 5,120 KB per image on Performance Max, 5 MB on Demand Gen and only 150 KB for a Demand Gen logo (OP15); GIF, JPG and PNG. Our own limit of 4,700,000 bytes comes from the gate: in base64 that is 6,266,668 of 6,291,456 bytes.
- Errors: `imageError.INVALID_IMAGE`, `imageError.IMAGE_TOO_SMALL`, `imageError.FILE_TOO_LARGE`, `imageError.CMYK_JPEG_NOT_ALLOWED`, `imageError.ANIMATED_NOT_ALLOWED`, `mediaUploadError.*`, `assetError.DUPLICATE_ASSET_NAME`.
- Note: the side ratio is checked when the image is linked, not at the upload. An image that is there already is not stored twice: "the new name will be dropped silently". So a repeated upload is harmless, and the name of an asset is no proof of who uploaded it. An asset can never be removed.

### googleAds.createAssetGroup

- Page: https://developers.google.com/google-ads/api/performance-max/asset-groups ; https://developers.google.com/google-ads/api/performance-max/asset-requirements ; https://developers.google.com/google-ads/api/performance-max/structure-requests ; https://developers.google.com/google-ads/api/performance-max/common-errors ; https://developers.google.com/google-ads/api/docs/best-practices/system-limits
- Read: 2026-12-22
- Confirmed: yes
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:mutate`
- Sent: without `partialFailure`, in this order: all `assetOperation.create` (`resourceName` `customers/1234567890/assets/-1` and so on, `textAsset.text`); one `assetGroupOperation.create` (`resourceName` `customers/1234567890/assetGroups/-9`, `campaign`, `name`, `finalUrls`, `finalUrlSuffix`, `status`); all `assetGroupAssetOperation.create` one after the other (`assetGroup`, `asset`, `fieldType` `HEADLINE`, `LONG_HEADLINE`, `DESCRIPTION`, `BUSINESS_NAME`, `MARKETING_IMAGE` 1.91:1, `SQUARE_MARKETING_IMAGE` 1:1, `PORTRAIT_MARKETING_IMAGE` 4:5, `LOGO` 1:1).
- Answer: `mutateOperationResponses[]` in the same order; the asset group's is `assetGroupResult.resourceName` `customers/1234567890/assetGroups/333`.
- Limits: 3 to 15 headlines of 30; 1 to 5 long headlines of 90; 2 to 5 descriptions of 90 with at least one of 60 or fewer; one business name of 25; 1 to 20 landscape and 1 to 20 square images; up to 20 portrait; 1 to 5 square logos. Name 1 to 128 characters, unique in the campaign. 100 asset groups a campaign.
- Errors: `assetGroupError.NOT_ENOUGH_HEADLINE_ASSET` and its sisters, `assetGroupError.SHORT_DESCRIPTION_REQUIRED`, `assetGroupError.DUPLICATE_NAME`, `assetGroupError.FINAL_URL_REQUIRED`, `mediaUploadError.ASPECT_RATIO_NOT_ALLOWED`, `mediaUploadError.DIMENSIONS_NOT_ALLOWED`, `assetLinkError.BRAND_ASSETS_NOT_LINKED_AT_CAMPAIGN_LEVEL` (when brand guidelines are on), `assetGroupAssetError.DUPLICATE_RESOURCE`, `stringLengthError.TOO_LONG` (a text over its limit), `resourceCountLimitExceededError.RESOURCE_LIMIT` (over 100 asset groups).
- Note: Google checks the minimum after each unbroken run of `assetGroupAssetOperation`, so an `assetOperation` between them makes the whole request fail. The same text twice should be one asset with one temporary id, linked with two field types. The page lists no 9:16 and no 16:9 image for an asset group. Its list of buttons (`CALL_TO_ACTION_SELECTION`) has no "call now"; without one Google chooses by itself, and the spec links none.

### googleAds.linkCampaignAssets

- Page: https://developers.google.com/google-ads/api/docs/assets/overview ; https://developers.google.com/google-ads/api/docs/assets/working-with-assets ; https://support.google.com/google-ads/answer/9423234
- Read: 2026-12-22
- Confirmed: partly (OP1)
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:mutate`
- Sent: `partialFailure` true. Lead form: `campaignAssetOperation.create` with `campaign`, `asset`, `fieldType` `LEAD_FORM`. Phone: `assetOperation.create` with `callAsset`, then `campaignAssetOperation.create` with `fieldType` `CALL`.
- Answer: `mutateOperationResponses[].campaignAssetResult.resourceName` `customers/1234567890/campaignAssets/111~666~LEAD_FORM`.
- Limits: a lead form can only be linked to a campaign (not to an ad group), and only to search and Performance Max.
- Errors: `assetLinkError.FIELD_TYPE_INCOMPATIBLE_WITH_CAMPAIGN_TYPE`, `assetLinkError.CUSTOMER_NOT_VERIFIED`, `mutateError.RESOURCE_ALREADY_EXISTS`, `notAllowlistedError.CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE`.
- Note: Google shows a lead form only with a bid strategy for conversions and with the lead form conversion among the campaign's goals. With `max_clicks` a linked form may never show.

### readFigures

- Page: https://developers.google.com/google-ads/api/docs/reporting/zero-metrics ; https://developers.google.com/google-ads/api/docs/reporting/segmentation ; https://developers.google.com/google-ads/api/docs/reporting/paging ; https://developers.google.com/google-ads/api/docs/query/date-ranges ; https://developers.google.com/google-ads/api/docs/reporting/criteria-metrics ; https://developers.google.com/google-ads/api/performance-max/reporting ; https://developers.google.com/google-ads/api/performance-max/asset-group-reporting ; https://developers.google.com/google-ads/api/docs/hotel-ads/reporting ; https://support.google.com/google-ads/answer/2544985 ; https://support.google.com/google-ads/answer/13321563
- Read: 2026-12-22
- Confirmed: yes (that one query may cover 100 days: partly, see Limits)
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search`
- Sent: `{ "query": …, "pageToken": … }`. Every level selects `segments.date`, `metrics.cost_micros`, `metrics.impressions`, `metrics.clicks`, `metrics.conversions`, `metrics.conversions_value` and has `WHERE segments.date BETWEEN '2026-12-01' AND '2026-12-21'` (both days count). No status filter. In addition, per level:
  - account, `FROM customer`: `customer.id`.
  - campaign, `FROM campaign`: `campaign.id`, `campaign.campaign_budget`, `campaign.advertising_channel_type`.
  - ad group, `FROM ad_group`: `ad_group.id`; then `FROM asset_group`: `asset_group.id`.
  - ad, `FROM ad_group_ad`: `ad_group.id`, `ad_group_ad.ad.id`; then `FROM asset_group`: `asset_group.id`.
  - keyword, `FROM keyword_view`: `ad_group.id`, `ad_group_criterion.criterion_id`.
- Answer: `results[].metrics` with `costMicros`, `impressions`, `clicks` (whole numbers as text), `conversions`, `conversionsValue`; `results[].segments.date` `2026-12-01`; the ids under `customer`, `campaign`, `adGroup`, `adGroupAd.ad`, `assetGroup`, `adGroupCriterion`. A selected metric that is zero is written, as `"costMicros": "0"` (OP20). The definition gives `conversions` and `conversionsValue` as numbers, but Google's samples show them as text (`"0.0"`): read both forms.
- Limits: pages of 10,000 rows; `nextPageToken` is missing on the last one and lives about two hours; the query must stay the same. Daily figures go back 37 months. The definition has `queryError.DATE_RANGE_TOO_WIDE`, "a range smaller than 31 days. Applicable if the query is segmented by date", without naming the report; the pages about date ranges name only the 37 months. Days are days in the account's time zone. Cost, clicks and impressions are refreshed hourly.
- Errors: `dateRangeError.REQUESTED_DATE_GRANULARITY_NOT_SUPPORTED` (older than 37 months), `queryError.DATE_RANGE_TOO_WIDE`, `queryError.DATE_RANGE_TOO_NARROW` (start after end), `queryError.REQUESTED_METRICS_FOR_MANAGER` (figures of a manager account), `requestError.EXPIRED_PAGE_TOKEN`, `requestError.INVALID_PAGE_TOKEN`.
- Note: a day on which **all** selected metrics are zero has no row; that is a true zero. `ad_group` and `ad_group_ad` give nothing for Performance Max, hence the second query on `asset_group`. `keyword_view` holds only keywords with impressions, so the sum of the keywords can be lower than the ad group. `metrics.conversions` counts only conversions that are primary for a goal, on the day of the click and not of the conversion, and in fractions; so earlier days keep changing. Google also corrects costs later (invalid clicks). The spending guard must therefore read earlier days again.

### readSearchTerms

- Page: https://developers.google.com/google-ads/api/fields/v26/search_term_view ; https://developers.google.com/google-ads/api/docs/reporting/segmentation ; https://developers.google.com/google-ads/api/docs/reporting/zero-metrics ; https://developers.google.com/google-ads/api/performance-max/reporting ; https://support.google.com/google-ads/answer/2472708 ; https://support.google.com/google-ads/answer/2544985
- Read: 2026-12-22
- Confirmed: yes
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search`
- Sent: `SELECT search_term_view.search_term, campaign.id, campaign.campaign_budget, campaign.advertising_channel_type, ad_group.id, metrics.cost_micros, metrics.clicks, metrics.conversions FROM search_term_view WHERE segments.date BETWEEN '2026-12-01' AND '2026-12-21'`, with `pageToken` for a following page. `segments.date` is not selected.
- Answer: `results[].searchTermView.searchTerm`, `results[].campaign`, `results[].adGroup.id`, `results[].metrics`.
- Limits: as readFigures. `search_term_view` has the campaign and the ad group as attributed resources.
- Errors: as readFigures.
- Note: a core date segment that stands only in `WHERE` does not split the report, so Google adds up over the days. The rows are split by ad group, so the same words can come once per ad group. **The list is never complete**: Google leaves out terms with too little activity for privacy, so the sum is below the campaign's cost. Terms of Performance Max are in another report, `campaign_search_term_view`, which has no ad group (section 6, C18). The terms of a day are ready 6 to 23 hours after it ends, depending on the time zone.

### setAccountCap

- Page: https://developers.google.com/google-ads/api/docs/billing/account-budgets ; https://developers.google.com/google-ads/api/docs/billing/overview
- Read: 2026-12-22
- Confirmed: yes
- Request: the harmless read of Q41.606: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search`
- Sent: `SELECT customer.id FROM customer LIMIT 1`
- Answer: not looked at; `parse` always gives the refusal `needs_account_budget`.
- Limits: none of its own.
- Errors: none of its own.
- Note: **why it cannot work:** an account has no field for a cap. Google limits an account only through an account budget. A change of one needs the budget's resource name, a new one needs the billing setup's, and the contract passes neither (only `moreMinor` and `spentMinor`). It also needs monthly invoicing and Google's approval, so `{ ok: true }` would promise something that is not yet in force. The real operations are `googleAds.readAccountBudget` and `googleAds.accountCapFor`.

### listLeadForms

- Page: https://developers.google.com/google-ads/api/fields/v26/asset ; https://developers.google.com/google-ads/api/rest/common/search
- Read: 2026-12-22
- Confirmed: yes
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search`
- Sent: `SELECT asset.id, asset.name FROM asset WHERE asset.type = 'LEAD_FORM' AND asset.id > 0 ORDER BY asset.id LIMIT 500`
- Answer: `results[].asset` with `id` (text) and `name`.
- Limits: 500 of ours a page; the next page asks for `asset.id >` the last one.
- Errors: as listObjects.
- Note: `asset.name` is optional at Google. Fall back to `asset.lead_form_asset.headline`, which can be selected too, or to an empty name; a missing name is no unreadable answer. An asset has no status and cannot be removed, so `active` is always true. Whether a form runs depends on its link to a campaign.

### createLeadForm

- Page: https://developers.google.com/google-ads/api/reference/rpc/v26/AssetService/MutateAssets ; https://raw.githubusercontent.com/googleapis/googleapis/master/google/ads/googleads/v26/common/asset_types.proto ; https://developers.google.com/google-ads/webhook/docs/overview ; https://developers.google.com/google-ads/webhook/docs/faq ; https://support.google.com/google-ads/answer/16726130 ; https://support.google.com/google-ads/answer/17051443 ; https://support.google.com/adspolicy/answer/9472930
- Read: 2026-12-22
- Confirmed: partly (all names and the required fields: yes; what `finalUrls` does on a lead form, most lengths, and whether `payloadSchemaVersion` is needed: no)
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/assets:mutate`
- Sent: `operations[0].create` with `name`, `finalUrls` (the thank-you address) and `leadFormAsset`:
  - required by Google: `businessName`, `callToActionType` `LEARN_MORE`, `callToActionDescription`, `headline`, `description`, `privacyPolicyUrl`.
  - `fields[].inputType`: `FULL_NAME`, `EMAIL`, `PHONE_NUMBER`, `POSTAL_CODE`, `CITY`.
  - `postSubmitCallToActionType` `VISIT_SITE` (the others are `DOWNLOAD`, `LEARN_MORE`, `SHOP_NOW`).
  - with `notify`: `deliveryMethods[0].webhook` with `advertiserWebhookUrl` and `googleSecret`; without it no `deliveryMethods`.
- Answer: `results[0].resourceName` `customers/1234567890/assets/666`; our id is the last number.
- Limits: headline 30 and call line (`callToActionDescription`) 30 characters (Google Ads Help). At least one question. Only one webhook. Its address at most 2,048 characters. Through the API the questions of a form can later only be put in another order, not added or removed. No page gives the length of `businessName` (we cut to 25, the limit of a business name in ads) or of `description`.
- Errors: `assetError.LEAD_FORM_MISSING_AGREEMENT` (nobody has accepted the lead form terms in this account), `assetError.LEAD_FORM_INVALID_FIELDS_COMBINATION`, `assetError.DUPLICATE_ASSET_NAME`, `stringLengthError.TOO_LONG`, `urlFieldError.INVALID_URL`, `notAllowlistedError.CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE`.
- Note: the terms are accepted once per account, by hand, in Google's web interface. Google bars lead forms for sexual content, alcohol, gambling, health care and political content, and for firms that collect leads for others. Help lists no `City` among the questions, but the definition and the notification have `CITY`. `customQuestionFields` exists (five at most), but the contract has no text for a question, so `message` is refused. The notification's key goes in as `googleSecret` and comes back as `google_key`: treat the request body as secret, and never log it.

### listLeads

- Page: https://developers.google.com/google-ads/api/fields/v26/lead_form_submission_data ; https://developers.google.com/google-ads/api/reference/rpc/v26/LeadFormSubmissionData ; https://developers.google.com/google-ads/api/fields/v26/campaign ; https://developers.google.com/google-ads/api/docs/change-status ; https://developers.google.com/google-ads/api/docs/change-event ; https://support.google.com/google-ads/answer/12080108
- Read: 2026-12-22
- Confirmed: partly (all fields and that they can be combined: yes; the form of the time in `WHERE`: OP16)
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search`
- Sent: `SELECT lead_form_submission_data.id, lead_form_submission_data.asset, lead_form_submission_data.ad_group, lead_form_submission_data.ad_group_ad, lead_form_submission_data.gclid, lead_form_submission_data.submission_date_time, lead_form_submission_data.lead_form_submission_fields, lead_form_submission_data.custom_lead_form_submission_fields, campaign.id, campaign.campaign_budget, campaign.advertising_channel_type FROM lead_form_submission_data WHERE lead_form_submission_data.submission_date_time >= '2026-12-01'`, and for one form `AND lead_form_submission_data.asset = 'customers/1234567890/assets/666'`; `pageToken` for a following page.
- Answer: `results[].leadFormSubmissionData` with `id` (text), `asset`, `adGroup` `customers/1234567890/adGroups/222`, `adGroupAd` `customers/1234567890/adGroupAds/222~444`, `gclid`, `submissionDateTime` `2026-12-01 12:32:45-08:00`, `leadFormSubmissionFields[]` with `fieldType` and `fieldValue`, `customLeadFormSubmissionFields[]` with `questionText` and `fieldValue`; and `results[].campaign`.
- Limits: leads of the last 60 days; then they are gone. New ones are there "in near real time". A custom question has at most 300 characters, its answer at most 70.
- Errors: as listObjects; `queryError.*` for a time in a wrong form.
- Note: `adGroup`, `adGroupAd` and `gclid` have no presence in the proto file, so an empty one is left out: null. There is no field for the asset group and none for a test lead. The two lists of fields can be selected but not filtered. Google's page shows an offset in the time; when it is missing, read the time in the account's zone.

### listConversions

- Page: https://developers.google.com/google-ads/api/fields/v26/conversion_action ; https://developers.google.com/google-ads/api/docs/conversions/getting-started
- Read: 2026-12-22
- Confirmed: yes
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search`
- Sent: `SELECT conversion_action.id, conversion_action.name FROM conversion_action WHERE conversion_action.type = 'UPLOAD_CLICKS' AND conversion_action.status = 'ENABLED' AND conversion_action.owner_customer = 'customers/1234567890' AND conversion_action.id > 0 ORDER BY conversion_action.id LIMIT 500`
- Answer: `results[].conversionAction` with `id` (text) and `name`.
- Limits: `status` is `ENABLED`, `REMOVED` or `HIDDEN`.
- Errors: as listObjects.
- Note: without the condition on `owner_customer` the list also holds conversions of a manager account that tracks for this one, and results sent to them under this account are refused (section 6, C12).

### createConversion

- Page: https://developers.google.com/google-ads/api/docs/conversions/getting-started ; https://developers.google.com/google-ads/api/docs/conversions/troubleshooting ; https://developers.google.com/google-ads/api/docs/conversions/goals/overview ; https://developers.google.com/google-ads/api/docs/conversions/categories ; https://developers.google.com/google-ads/api/reference/rpc/v26/ConversionActionService/MutateConversionActions
- Read: 2026-12-22
- Confirmed: yes
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:mutate`
- Sent: `mutateOperations[0].conversionActionOperation.create` with `name`, `type` `UPLOAD_CLICKS`, `status` `ENABLED`, `category` `QUALIFIED_LEAD` or `CONVERTED_LEAD`, `countingType` `ONE_PER_CLICK`, `clickThroughLookbackWindowDays` `"90"`, `primaryForGoal` true or false, `valueSettings.alwaysUseDefaultValue` false.
- Answer: `mutateOperationResponses[0].conversionActionResult.resourceName` `customers/1234567890/conversionActions/888`; our id is the last number.
- Limits: the window may be 1 to 90 days. The name must be unique. Without `countingType` Google takes `MANY_PER_CLICK`; without `primaryForGoal` it takes true, so false must be sent.
- Errors: `conversionActionError.DUPLICATE_NAME`, `conversionActionError.CREATION_NOT_SUPPORTED`, `fieldError.IMMUTABLE_FIELD` (when `includeInConversionsMetric` is sent: never send it), `resourceCountLimitExceededError.*`.
- Note: a new conversion takes no results for about six hours (section 6, C15). `primaryForGoal` in the definition is `optional`, so false is really sent; the remark there that it cannot be set when creating speaks of `V9`. Google makes a goal for a new category by itself, so a primary one can start to steer the bidding of all campaigns that use the account's goals. When another account tracks conversions for this one, Google wants the conversion made there; one operation cannot see that.

### sendResults

- Page: https://developers.google.com/data-manager/api/devguides/events/google-ads/offline/send-events ; https://developers.google.com/data-manager/api/reference/rest/v1/events/ingest ; https://developers.google.com/data-manager/api/reference/rest/v1/Destination ; https://developers.google.com/data-manager/api/devguides/concepts/destinations ; https://developers.google.com/data-manager/api/devguides/concepts/formatting ; https://developers.google.com/data-manager/api/devguides/concepts/understand-errors ; https://developers.google.com/data-manager/api/devguides/concepts/best-practices ; https://developers.google.com/data-manager/api/devguides/limits ; https://developers.google.com/data-manager/api/devguides/diagnostics ; https://developers.google.com/data-manager/api/devguides/events/google-ads/conversion-adjustments ; https://developers.google.com/data-manager/api/devguides/events/google-ads/offline/upgrade/field-mappings ; https://support.google.com/google-ads/answer/13321563 ; https://support.google.com/google-ads/answer/6386790
- Read: 2026-12-22
- Confirmed: yes (the time limits are from Google Ads pages, not from the Data Manager's)
- Request: `POST https://datamanager.googleapis.com/v1/events:ingest`. Only `Authorization` and `Content-Type`: Data Manager ignores headers that name an account. The sign-in needs the scope `https://www.googleapis.com/auth/datamanager`.
- Sent:
  - `destinations[0]`: `operatingAccount` `{ "accountType": "GOOGLE_ADS", "accountId": "1234567890" }`, `loginAccount` in the same form (the manager, or the account itself), `productDestinationId` the bare number of the conversion.
  - `encoding` `HEX`.
  - `events[]`: `transactionId`, `eventTimestamp` `2026-12-01T10:15:00Z`, `eventSource` `WEB`, `conversionValue` (a number in units of the currency, not micros), `currency`, then `adIdentifiers.gclid`, `.gbraid` or `.wbraid`, or `userData.userIdentifiers[]` with one `emailAddress` or one `phoneNumber` each; `consent` with `adUserData` and `adPersonalization` `CONSENT_GRANTED`.
- Answer: `{ "requestId": "…", "fieldWarnings": […] }`. 200 means accepted, not counted: events are worked on later. `fieldWarnings` has `field`, `description`, `reason`; it names fields that are not required and never means a refusal.
- Limits: 2,000 events, 10 user identifiers an event and 10 destinations a request; 300 requests a minute and 100,000 a day for the whole Google Cloud project. Google keeps a click id for 90 days, and counts nothing whose click is older than the window of the conversion. `transactionId`: Help gives 64 characters for the id in a website tag; no Data Manager page gives a length.
- Errors: section 4. All or nothing: one bad event and nothing is processed.
- Note:
  - **Hashing.** E-mail: all white space out, lower case; only for `gmail.com` and `googlemail.com` the dots and everything from `+` on out of the part before `@`. Phone: E.164 with `+`. SHA-256 of the UTF-8 bytes; upper or lower case of the hex does not matter. Google's examples: `john.smith@EXAMPLE.COM` gives `8e621e3d0368631d263d07a351fa8d34fba0d17c15fbcdec11a5f58008d022a0`, `+1 (800) 555-0199` gives `78724165620b8a76386cab242569ebc85dd2346f3f5ae88dc13bb57e31020b90`. The hash of an empty text passes Google's check: leave empty values out.
  - **The same `transactionId` again** in the same conversion does not count twice: the value and currency are replaced, and user data is added when the first event had none; everything else stays. The same key may be used in another conversion. An event cannot be taken back, so `lost` cannot be sent.
  - **A lead form's own id is no match key.** `adIdentifiers.leadId` exists and is accepted, but "attribution using these identifiers isn't available yet": an event with only that is never counted. So `platformLeadId` alone stays `no_match_key`.
  - **Consent.** Without `consent` the account's own default setting in Google's interface counts. For the Google Ads API Google advises to send "denied" when it is unknown (<https://developers.google.com/google-ads/api/docs/conversions/troubleshooting>). The spec leaves it out: that claims nothing, but it is not the same as "denied".
  - What became of the events can only be asked with `GET https://datamanager.googleapis.com/v1/requestStatus:retrieve?requestId=…`, 30 minutes later. The contract has no member for `requestId` or for this question.

### manager.createAccount

- Page: https://developers.google.com/google-ads/api/docs/account-management/create-account ; https://developers.google.com/google-ads/api/reference/rpc/v26/CustomerService/CreateCustomerClient ; https://developers.google.com/google-ads/api/docs/api-policy/access-levels
- Read: 2026-12-22
- Confirmed: yes
- Request: `POST https://googleads.googleapis.com/v26/customers/9876543210:createCustomerClient`, with the header `login-customer-id: 9876543210`
- Sent: `{ "customerClient": { "descriptiveName": "Example [abcdefghijkl]", "currencyCode": "EUR", "timeZone": "Europe/Paris" } }`
- Answer: `{ "resourceName": "customers/1234567890" }`; the new account's id is the last number.
- Limits: only for a manager account that has spent more than 1,000 USD and is in good standing. Not at the Explorer access level. Currency and time zone can never be changed.
- Errors: `customerError.CREATION_DENIED_INELIGIBLE_MCC`, `customerError.CREATION_DENIED_FOR_POLICY_VIOLATION`, `managerLinkError.TOO_MANY_ACCOUNTS`, `managerLinkError.TOO_MANY_ACCOUNTS_AT_MANAGER` (section 6, C17), `managerLinkError.MAX_DEPTH_EXCEEDED`, `currencyCodeError.UNSUPPORTED`, `timeZoneError.INVALID_TIME_ZONE`, `authorizationError.CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION`; the access level page still names `authorizationError.DEVELOPER_TOKEN_NOT_APPROVED` for the Explorer level.
- Note: there is no field for address, website, trade or payment, and none against a repeated request. **A repeated request makes a second account.** After an answer that is not certain, look with `manager.findAccounts` first. `emailAddress` and `accessRole` (an invitation) are for approved customers only: never send them. A new account answers `CUSTOMER_NOT_FOUND` for about five minutes (getAccount).

### manager.findAccounts

- Page: https://developers.google.com/google-ads/api/fields/v26/customer_client ; https://developers.google.com/google-ads/api/docs/account-management/get-account-hierarchy ; https://developers.google.com/google-ads/api/docs/account-management/create-account
- Read: 2026-12-22
- Confirmed: yes
- Request: `POST https://googleads.googleapis.com/v26/customers/9876543210/googleAds:search`, with the header `login-customer-id: 9876543210`
- Sent: `SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.time_zone, customer_client.status, customer_client.manager, customer_client.level FROM customer_client WHERE customer_client.manager = FALSE AND customer_client.id > 0 ORDER BY customer_client.id LIMIT 500`; with a marker also `AND customer_client.descriptive_name LIKE '%[[]abcdefghijkl[]]%'`.
- Answer: as the second kind of turn in listAccounts. `status`: `ENABLED`; `CANCELED` (an admin can open it again), `SUSPENDED` (only Google can), `CLOSED` (final; test accounts have it too).
- Limits: all levels below the manager; `level` 1 is directly below it.
- Errors: as listAccounts.
- Note: `LIKE` ignores upper and lower case: compare the marker again. No page says how soon a new account is in this list; an empty answer right after creating is not proof that nothing was made, so ask again some minutes later before a second try.

### manager.closeAccount

- Page: https://developers.google.com/google-ads/api/fields/v26/customer ; https://developers.google.com/google-ads/api/docs/account-management/linking-manager-accounts ; https://support.google.com/google-ads/answer/2424604
- Read: 2026-12-22
- Confirmed: yes
- Request: the harmless read of Q41.606 on the manager: `POST https://googleads.googleapis.com/v26/customers/9876543210/googleAds:search`
- Sent: `SELECT customer.id FROM customer LIMIT 1`
- Answer: not looked at; `parse` always gives the refusal `not_supported`.
- Limits: none of its own.
- Errors: none of its own.
- Note: **why it cannot work:** `customer.status` is "Output only" in the definition, `customers:mutate` has no operation to remove, and no page describes closing through the API. Setting the link to `INACTIVE` (`customerManagerLinks:mutate`) only takes the account from under our manager: its campaigns would go on and we could no longer stop them. Closing is staff work in Google's web interface: Admin, Account settings, Account status, "Cancel my account", by a manager account that owns it. The ads then stop within 24 hours, what was spent is still owed, and an admin can open it again. **So pause the campaigns first.** Google cancels an account by itself after 15 months without spending.

### leadHook

- Page: https://developers.google.com/google-ads/webhook/docs/implementation ; https://developers.google.com/google-ads/webhook/docs/faq ; https://support.google.com/google-ads/answer/16729613 ; https://support.google.com/google-ads/answer/17051188
- Read: 2026-12-22
- Confirmed: partly (the members and their types: yes; how whole numbers are written in the JSON, and what `form_id` numbers: no)
- Request: Google sends `POST` to the form's own address, with JSON. We send nothing.
- Sent: by Google: `lead_id` (text), `form_id`, `campaign_id`, `adgroup_id`, `creative_id`, `asset_group_id` (whole numbers of 8 bytes), `gcl_id`, `google_key`, `api_version`, `is_test`, `lead_stage`, `lead_submit_time` `2026-12-01T12:30:00Z`, `lead_source` (`LEAD_FORM` or `CONVERSATIONAL_AGENT`), and `user_column_data[]` with `column_id` (such as `FULL_NAME`), `string_value` and sometimes `column_name`. Names are snake_case here.
- Answer: ours: 200 with `{}`; 4XX for a notification that is wrong, 5XX when it may work later, each with a `message`.
- Limits: the page gives none for the size. Our own limit is 262,144 bytes.
- Errors: Google repeats after a 5XX, never after a 4XX. How often and how long is not said.
- Note: there is no signature: the only proof is `google_key`, "a key configured by the advertiser with each form". A lead can come more than once: `lead_id` is unique over all forms. Unknown members must be ignored, because Google adds new ones. `is_test` missing means a real lead. `form_id` can be larger than a JavaScript number holds, so take it from the raw text, as a bare number or in quotes. Whoever wires this must not answer 4XX for a fault of ours: Google would not send the lead again, and only listLeads would still find it.

### googleAds.accountCapFor

- Page: https://developers.google.com/google-ads/api/docs/billing/account-budgets ; https://developers.google.com/google-ads/api/docs/billing/overview ; https://developers.google.com/google-ads/api/docs/best-practices/quotas ; https://developers.google.com/google-ads/api/docs/api-policy/access-levels ; https://developers.google.com/google-ads/api/reference/rpc/v26/AccountBudgetProposalService/MutateAccountBudgetProposal ; https://support.google.com/google-ads/answer/1704323
- Read: 2026-12-22
- Confirmed: yes (the JSON follows the definition; Google shows no REST sample)
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/accountBudgetProposals:mutate`
- Sent: **one** `operation`, an object and not a list:
  - with a budget: `{ "operation": { "updateMask": "proposedSpendingLimitMicros", "create": { "proposalType": "UPDATE", "accountBudget": "customers/1234567890/accountBudgets/999", "proposedSpendingLimitMicros": "150000000" } } }`. It is a `create` of a proposal, also for an update.
  - without: `{ "operation": { "create": { "proposalType": "CREATE", "billingSetup": "customers/1234567890/billingSetups/555", "proposedName": "…", "proposedStartTimeType": "NOW", "proposedEndTimeType": "FOREVER", "proposedSpendingLimitMicros": "50000000" } } }`, never with `updateMask`.
- Answer: `{ "result": { "resourceName": "customers/1234567890/accountBudgetProposals/123" } }`.
- Limits: one operation a request; only with monthly invoicing; not at the Explorer level. Only one account budget can run at a time. Google reviews a proposal, usually within an hour. Google shows the credits it gives as adjustments on the budget (section 6, C14).
- Errors: `accountBudgetProposalError.PENDING_UPDATE_PROPOSAL_EXISTS`, `.SPENDING_LIMIT_LOWER_THAN_ACCRUED_COST_NOT_ALLOWED`, `.UPDATE_IS_NO_OP`, `.OVERLAPS_EXISTING_BUDGET`, `.FIELD_MASK_NOT_ALLOWED`, `.REQUIRED_FIELD_MISSING`, `.BUDGET_NAME_REQUIRED`, `.INVALID_BILLING_SETUP`, `.CANCELED_BILLING_SETUP`, `.NOT_AUTHORIZED`, `.CANNOT_CREATE_BUDGET_THROUGH_API`, `.PURCHASE_ORDER_NUMBER_REQUIRED`, `.INVALID_MASTER_SERVICE_AGREEMENT`, `.MULTIPLE_BUDGETS_NOT_ALLOWED_FOR_UNAPPROVED_BILLING_SETUP`; `requestError.TOO_MANY_MUTATE_OPERATIONS`.
- Note: 200 means proposed. Until it is approved the old limit holds. A new budget has its own amount served, so it counts from 0. Whoever uses it reads the budget again after the approval. Never send `proposedSpendingLimitType` `INFINITE`.

### googleAds.readAccountBudget

- Page: https://developers.google.com/google-ads/api/fields/v26/account_budget ; https://developers.google.com/google-ads/api/docs/billing/account-budgets ; https://raw.githubusercontent.com/googleapis/googleapis/master/google/ads/googleads/v26/resources/account_budget.proto
- Read: 2026-12-22
- Confirmed: partly (the fields: yes; the time zone of the stored times is said only for proposals)
- Request: `POST https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search`
- Sent: `SELECT account_budget.id, account_budget.status, account_budget.billing_setup, account_budget.approved_start_date_time, account_budget.proposed_start_date_time, account_budget.approved_end_date_time, account_budget.approved_end_time_type, account_budget.approved_spending_limit_micros, account_budget.approved_spending_limit_type, account_budget.adjusted_spending_limit_micros, account_budget.adjusted_spending_limit_type, account_budget.amount_served_micros, account_budget.pending_proposal.account_budget_proposal FROM account_budget WHERE account_budget.status = 'APPROVED'`
- Answer: `results[].accountBudget` with the same names in camelCase: `id`, `billingSetup` `customers/1234567890/billingSetups/555`, `approvedStartDateTime` `2026-12-01 00:00:00`, `approvedEndDateTime` or `approvedEndTimeType` `FOREVER`, `approvedSpendingLimitMicros` or `approvedSpendingLimitType` `INFINITE`, the same pair for `adjusted…`, `amountServedMicros`, `pendingProposal.accountBudgetProposal`.
- Limits: `status` is `PENDING`, `APPROVED` or `CANCELLED`. A budget whose time is over has no status of its own, so the running one is found by its times.
- Errors: as listObjects.
- Note: of each pair only one member is there. A limit with neither member is unreadable, never "no limit". `approvedStartDateTime` is always empty for budgets made before 2019: then `proposedStartDateTime` counts. `amountServedMicros` has no presence in the proto file, so a real 0 may be left out: missing is 0 here. That is safe for the cap only, because a value that is too low makes the proposed limit lower, or Google refuses it (`SPENDING_LIMIT_LOWER_THAN_ACCRUED_COST_NOT_ALLOWED`). Never use it as the account's cost: readFigures gives that. A new budget that still waits for approval has the status `PENDING` and is not in this answer; a second `CREATE` is then refused by Google.

## 4. Errors

### A Google Ads failure

HTTP status from the table on <https://developers.google.com/google-ads/api/docs/best-practices/understand-api-errors>: 400 `INVALID_ARGUMENT`, `FAILED_PRECONDITION`, `OUT_OF_RANGE`; 401 `UNAUTHENTICATED`; 403 `PERMISSION_DENIED`; 404 `NOT_FOUND`; 409 `ALREADY_EXISTS` and `ABORTED`; 429 `RESOURCE_EXHAUSTED`; 499 `CANCELLED`; 500 `UNKNOWN`, `INTERNAL`, `DATA_LOSS`; 501 `UNIMPLEMENTED`; 503 `UNAVAILABLE`; 504 `DEADLINE_EXCEEDED`.

```json
{
  "error": {
    "code": 400,
    "message": "Request contains an invalid argument.",
    "status": "INVALID_ARGUMENT",
    "details": [
      {
        "@type": "type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure",
        "errors": [
          {
            "errorCode": { "campaignError": "DUPLICATE_CAMPAIGN_NAME" },
            "message": "The name is already used by another campaign.",
            "trigger": { "stringValue": "Example [abcdefghijkl]" },
            "location": {
              "fieldPathElements": [
                { "fieldName": "mutate_operations", "index": 1 },
                { "fieldName": "campaign_operation" },
                { "fieldName": "create" },
                { "fieldName": "name" }
              ]
            }
          }
        ],
        "requestId": "exampleRequestId00001"
      }
    ]
  }
}
```

- The outer `error` object is shown at <https://developers.google.com/google-ads/api/docs/best-practices/troubleshooting> (a 401 with no `GoogleAdsFailure`, only a `google.rpc.DebugInfo`), the inner part at <https://developers.google.com/google-ads/api/docs/get-started/handle-errors>. No page shows both together over REST.
- `errorCode` has exactly one key, the group; its value is the code. `trigger` can hold an input value: never copy it into a message.
- A quota error has `details.quotaErrorDetails` with `retryDelay` as text in seconds (`"30s"`), `rateScope` (`ACCOUNT`, `DEVELOPER`) and `rateName`.
- A code newer than `v26` arrives as `internalError.ERROR_CODE_NOT_PUBLISHED` or with `details.unpublishedErrorCode`.
- `error.details[]` can also hold a `google.rpc.ErrorInfo`, for example with `reason` `ACCESS_TOKEN_SCOPE_INSUFFICIENT` (the person did not grant the Google Ads scope): <https://developers.google.com/google-ads/api/docs/best-practices/common-errors>.

### A partial failure

HTTP status 200. Page: <https://developers.google.com/google-ads/api/docs/best-practices/partial-failures>. The page describes the shape in words, and the definition gives the names. It holds exactly one `GoogleAdsFailure` for all failed operations.

```json
{
  "partialFailureError": {
    "code": 3,
    "message": "Request contains an invalid argument.",
    "details": [
      {
        "@type": "type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure",
        "errors": [
          {
            "errorCode": { "criterionError": "KEYWORD_HAS_INVALID_CHARS" },
            "message": "Keyword text has invalid characters or symbols.",
            "location": {
              "fieldPathElements": [
                { "fieldName": "operations", "index": 1 },
                { "fieldName": "create" },
                { "fieldName": "keyword" },
                { "fieldName": "text" }
              ]
            }
          }
        ],
        "requestId": "exampleRequestId00002"
      }
    ]
  },
  "results": [{ "resourceName": "customers/1234567890/adGroupCriteria/222~555" }, {}]
}
```

- `code` is the gRPC number (3), not an HTTP status. The index of the first path element is the operation's place, counted from 0; 0 is written.
- An error outside the operations (sign-in, quota) is not a partial failure but a full error as above.

### A Data Manager error

Page: <https://developers.google.com/data-manager/api/devguides/concepts/understand-errors>. All or nothing: one wrong required field refuses the whole request.

```json
{
  "error": {
    "code": 400,
    "message": "There was a problem with the request.",
    "status": "INVALID_ARGUMENT",
    "details": [
      {
        "@type": "type.googleapis.com/google.rpc.ErrorInfo",
        "reason": "INVALID_ARGUMENT",
        "domain": "datamanager.googleapis.com",
        "metadata": { "requestId": "t-example-0001" }
      },
      {
        "@type": "type.googleapis.com/google.rpc.BadRequest",
        "fieldViolations": [
          {
            "field": "events.events[0].user_data.user_identifiers[1]",
            "description": "The HEX encoded value is malformed.",
            "reason": "INVALID_HEX_ENCODING"
          }
        ]
      }
    ]
  }
}
```

- 429: `ErrorInfo.reason` is `RATE_LIMIT_EXCEEDED`, and `metadata.quota_limit` is `IngestionMutateRequestsPerMinutePerProject` or `IngestionMutateRequestsPerDayPerProject`.
- 403: `ErrorInfo.reason` is `SERVICE_DISABLED` when the interface is not switched on in the Google Cloud project.
- `code` for a Data Manager error: the `reason` of the first field violation, otherwise the `reason` of the `ErrorInfo`.

What the page's examples and the list of reasons add (the list: <https://raw.githubusercontent.com/googleapis/googleapis/master/google/ads/datamanager/v1/error.proto>):

- `details[]` also holds a `google.rpc.RequestInfo` with `requestId`; some errors have `google.rpc.Help` and `google.rpc.LocalizedMessage`. Find each part by its `@type`, never by its place.
- One answer can name many events, each with its own violation, and the same event more than once. How a field is written: OP13.
- Google checks "in sequential layers, so fixing one error might reveal an error from a subsequent validation layer" (<https://developers.google.com/data-manager/api/devguides/concepts/best-practices>). A batch that was sent again without the bad event can fail again on another.
- 429: a minute limit ends with `PerMinutePerProject`: wait and repeat, 1, 2, 4 seconds. A day limit ends with `PerDayPerProject`: it is open again at midnight Pacific time. The limits hold for the Google Cloud project, so for all our tenants together. No example has a waiting time.
- `INVALID_ARGUMENT`, `NOT_FOUND`, `PERMISSION_DENIED`, `FAILED_PRECONDITION` and `UNAUTHENTICATED` stay until something is changed. `UNAVAILABLE`, `DEADLINE_EXCEEDED`, `INTERNAL`, `UNKNOWN` and `ABORTED` may be repeated; the same `transactionId` keeps a repeat from counting twice.

| Reason in `fieldViolations[].reason` | Meaning | What to do |
| --- | --- | --- |
| `REQUIRED_FIELD_MISSING`, `INVALID_FORMAT`, `INVALID_HEX_ENCODING`, `INVALID_SHA256_FORMAT`, `INVALID_CURRENCY_CODE`, `INVALID_NUMBER_FORMAT`, `FIELD_VALUE_TOO_LONG` | a value of ours is wrong | `invalid` |
| `EVENT_TIME_INVALID` | the event is outside the allowed time | `invalid` |
| `NO_IDENTIFIERS_PROVIDED` | no click id and no user data | `invalid` |
| `INVALID_AD_IDENTIFIER_FOR_ACCOUNT` | the click belongs to another account | `invalid` |
| `INVALID_CONVERSION_ACTION_ID`, `INVALID_CONVERSION_ACTION_TYPE`, `INVALID_DESTINATION`, `OPERATING_ACCOUNT_LOGIN_ACCOUNT_MISMATCH` | the destination is wrong: the whole answer | `invalid` |
| `CONVERSION_ACTION_TOO_RECENTLY_CREATED` | the conversion is only a few hours old | section 6, C15 |
| `TERMS_AND_CONDITIONS_NOT_SIGNED`, `DESTINATION_ACCOUNT_ENHANCED_CONVERSIONS_TERMS_NOT_SIGNED`, `DESTINATION_ACCOUNT_NOT_ENABLED_ENHANCED_CONVERSIONS_FOR_LEADS`, `DESTINATION_ACCOUNT_DATA_POLICY_PROHIBITS_ENHANCED_CONVERSIONS`, `NOT_ALLOWLISTED`, `EU_POLITICAL_ADVERTISING_DECLARATION_REQUIRED` | a person must act in the account | section 6, C16 |

### The codes of Q41.607

"In v26" says whether the definition has the code. All were found.

| Class | Code with its group | In v26 |
| --- | --- | --- |
| `auth` | `authenticationError.*`, 22 codes beside the next line's, among them `OAUTH_TOKEN_EXPIRED`, `OAUTH_TOKEN_REVOKED`, `OAUTH_TOKEN_INVALID`, `OAUTH_TOKEN_DISABLED`, `NOT_ADS_USER`, `TWO_STEP_VERIFICATION_NOT_ENROLLED` | yes |
| `notFound` | `authenticationError.CUSTOMER_NOT_FOUND` | yes |
| `permission` | `authorizationError.*`, among them `USER_PERMISSION_DENIED`, `CUSTOMER_NOT_ENABLED`, `CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION`, `MISSING_TOS`, `ACTION_NOT_PERMITTED`, `ACTION_NOT_PERMITTED_FOR_SUSPENDED_ACCOUNT` | yes |
| `permission` | `resourceAccessDeniedError.WRITE_ACCESS_DENIED` | yes |
| `permission` | `notAllowlistedError.CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE` | yes |
| `permission` | `assetError.LEAD_FORM_MISSING_AGREEMENT` | yes |
| `permission` | `customerError.CREATION_DENIED_INELIGIBLE_MCC` | yes |
| `rate` | `quotaError.RESOURCE_TEMPORARILY_EXHAUSTED` | yes |
| `rate` | `quotaError.EXCESSIVE_SHORT_TERM_QUERY_RESOURCE_CONSUMPTION` | yes |
| `quota` | `quotaError.RESOURCE_EXHAUSTED` | yes |
| `quota` | `quotaError.EXCESSIVE_LONG_TERM_QUERY_RESOURCE_CONSUMPTION` | yes |
| `quota` | `managerLinkError.TOO_MANY_ACCOUNTS` | yes |
| `quota` | `resourceCountLimitExceededError.ACCOUNT_LIMIT` | yes |
| `policy` | `policyFindingError.POLICY_FINDING` | yes |
| `policy` | `policyViolationError.POLICY_ERROR` | yes |
| `policy` | `customerError.CREATION_DENIED_FOR_POLICY_VIOLATION` | yes |
| `billing` | `billingSetupError.*` | yes |
| `billing` | `accountBudgetProposalError.INVALID_BILLING_SETUP`, `accountBudgetProposalError.CANCELED_BILLING_SETUP`, `accountBudgetProposalError.NOT_AUTHORIZED`, `accountBudgetProposalError.CANNOT_CREATE_BUDGET_THROUGH_API` | yes |
| `notFound` | `mutateError.RESOURCE_NOT_FOUND`, `requestError.RESOURCE_NOT_FOUND` | yes |
| `notFound` | `idError.NOT_FOUND` | yes |
| `conflict` | `DUPLICATE_NAME` in the groups `campaignBudgetError`, `assetGroupError`, `conversionActionError`, `biddingStrategyError`, `sharedSetError`, `labelError` and others: match the code, not one group | yes |
| `conflict` | `campaignError.DUPLICATE_CAMPAIGN_NAME` | yes |
| `conflict` | `adGroupError.DUPLICATE_ADGROUP_NAME` | yes |
| `conflict` | `mutateError.RESOURCE_ALREADY_EXISTS` | yes |
| `conflict` | `databaseError.CONCURRENT_MODIFICATION` | yes |
| `conflict` | `accountBudgetProposalError.PENDING_UPDATE_PROPOSAL_EXISTS` | yes |
| `transient` | `internalError.*`: `INTERNAL_ERROR`, `TRANSIENT_ERROR`, `DEADLINE_EXCEEDED`, `ERROR_CODE_NOT_PUBLISHED` | yes |

## 5. Open points

### OP1 A second link of the same lead form or call asset

**Not confirmed.** No page and no definition text says what a second link answers. The name of a link is fixed by its parts (`customers/…/campaignAssets/<campaign>~<asset>~LEAD_FORM`), and the lists of errors for both services contain `MutateError`, whose code `RESOURCE_ALREADY_EXISTS` means "the resource being created already exists". `DUPLICATE_RESOURCE` exists only for asset groups (`assetGroupAssetError`). Pages: <https://developers.google.com/google-ads/api/reference/rpc/v26/CampaignAssetService/MutateCampaignAssets>, <https://developers.google.com/google-ads/api/reference/rpc/v26/AdGroupAssetService/MutateAdGroupAssets>.

Safe reading: only `mutateError.RESOURCE_ALREADY_EXISTS` on the link's own operation counts as "it is there already". An answer without an error is success too. Every other code is an error with outcome `unknown`, so the caller reads back. A phone number makes a new call asset each time, so a repeated request may leave two links to the same number; that costs nothing extra.

### OP2 A radius on Performance Max

**Not confirmed, and not in Google's list.** The page of the criteria a Performance Max campaign takes names ad schedule, age, brand, device, keyword, language, location, location group and webpage, and no `PROXIMITY`: <https://developers.google.com/google-ads/api/performance-max/create-campaign-criteria>. Google Ads Help speaks of radius targets in Performance Max for store goals: <https://support.google.com/google-ads/answer/14587068>.

Safe reading: refuse with `radius_not_supported`.

### OP3 Setting a campaign's budget to the one it has

**Not confirmed.** The page describes replacing a budget and says nothing about the same one: <https://developers.google.com/google-ads/api/docs/campaigns/budgets/assign-budgets>. No code of the definition fits "nothing changes"; `campaignError.CANNOT_CHANGE_BUDGET_ON_CAMPAIGN_WITH_TRIALS` speaks of "a different budget".

Safe reading: keep the two operations in one request that is all or nothing. If Google refuses the second, the amount has not changed either, and the answer is an ordinary error with outcome `not_applied`. Never turn that error into success, and never send the first operation alone.

### OP4 Switching off what Google makes by itself

**Confirmed.** Pages: <https://developers.google.com/google-ads/api/docs/assets/asset-automation-settings>, <https://developers.google.com/google-ads/api/docs/campaigns/ai-max-for-search-campaigns/getting-started>.

| Kind | Where | Types it takes | Default |
| --- | --- | --- | --- |
| search | campaign | `TEXT_ASSET_AUTOMATION`, `FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION` | off |
| Performance Max | campaign | `TEXT_ASSET_AUTOMATION`, `FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION`, `GENERATE_ENHANCED_YOUTUBE_VIDEOS`, `GENERATE_IMAGE_ENHANCEMENT` | **on** |
| Performance Max | campaign | `GENERATE_IMAGE_EXTRACTION` | as the account is set in Google's web interface |
| Performance Max | campaign | `AUTOMATED_VIDEO_CRAWL` | off |
| Demand Gen, multi asset ad | **the ad**, not the campaign | `GENERATE_DESIGN_VERSIONS_FOR_IMAGES`, `GENERATE_VIDEOS_FROM_OTHER_ASSETS`, `GENERATE_ANIMATED_IMAGES_FROM_OTHER_ASSETS` | **on** |

The full lists to send, each entry `{ "assetAutomationType": …, "assetAutomationStatus": "OPTED_OUT" }`:

- search, `campaign.assetAutomationSettings`: `TEXT_ASSET_AUTOMATION`, `FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION`. Also `campaign.aiMaxSetting.enableAiMax` false: "if enable_ai_max is set to false or cleared, then no AI Max features will serve for this campaign, regardless of the other settings" (the definition). AI Max would treat all keywords as broad match.
- Performance Max, `campaign.assetAutomationSettings`: `TEXT_ASSET_AUTOMATION`, `FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION`, `GENERATE_ENHANCED_YOUTUBE_VIDEOS`, `GENERATE_IMAGE_ENHANCEMENT`, `GENERATE_IMAGE_EXTRACTION`, `AUTOMATED_VIDEO_CRAWL`.
- Demand Gen, `adGroupAd.adGroupAdAssetAutomationSettings` in createAd: `GENERATE_DESIGN_VERSIONS_FOR_IMAGES`, `GENERATE_VIDEOS_FROM_OTHER_ASSETS`, `GENERATE_ANIMATED_IMAGES_FROM_OTHER_ASSETS`. Nothing on the campaign.

The text type cannot be off while the address type is on (the AI Max page: `contextError.OPERATION_NOT_PERMITTED_FOR_CONTEXT`; the definition also has `campaignError.DYNAMIC_TEXT_ASSET_CANNOT_OPT_OUT_WITH_FINAL_URL_EXPANSION_OPT_IN`), so always send both. One thing stays outside the API: an account can be opted in to "automated assets" (extra links and similar) in Google's web interface only: <https://developers.google.com/google-ads/api/docs/assets/automated-assets>.

### OP5 `PRESENCE` on Performance Max and Demand Gen

**Confirmed by Google Ads Help, not by an API page that names the kind.** Performance Max: "To focus on users physically in your target areas, set your location targeting to Presence" (<https://support.google.com/google-ads/answer/10732484>). Demand Gen: the advanced location options, `Presence` among them, apply to it, and its default is presence **or interest** (<https://support.google.com/google-ads/answer/1722038>). The field is `campaign.geoTargetTypeSetting.positiveGeoTargetType` (<https://developers.google.com/google-ads/api/docs/targeting/location-targeting>); that page limits only `SEARCH_INTEREST` to certain kinds. If a kind did not take the value, the code would be `settingError.SETTING_VALUE_NOT_COMPATIBLE_WITH_CAMPAIGN`.

Do: always send `PRESENCE` for all three kinds. Never drop it and try again when Google refuses. `negativeGeoTargetType` can only be `PRESENCE` on search and Performance Max.

### OP6 `userInterest` in a Demand Gen ad group

**Not confirmed.** For: the definition says of `AdGroup.audienceSetting.useAudienceGrouped` that false "may use audience segment criteria instead"; the table of criteria allows user interests at ad group level (<https://developers.google.com/google-ads/api/docs/targeting/criteria>), with the words that some work only for certain campaign types; and the definition has an error for exactly the other case (`criterionError.CANNOT_ADD_AUDIENCE_SEGMENT_CRITERION_WHEN_AUDIENCE_GROUPED_IS_SET`). Against: Google's Demand Gen pages describe only an `Audience` (<https://developers.google.com/google-ads/api/docs/demand-gen/audience-targeting>, <https://developers.google.com/google-ads/api/docs/demand-gen/overview>).

The setting need not be sent: in the proto file it is a plain `bool` without presence, so "not sent" and `false` are the same request. Do not send it.

Safe reading: send `userInterest` in the same all-or-nothing request as the ad group. If Google refuses it, there is no ad group, and nothing runs without the interest. Never leave the interest out and try again. If the live check fails, Google's documented way is: `audienceOperation.create` (`name`, `dimensions[].audienceSegments.segments[].userInterest.userInterestCategory`), then the ad group with `audienceSetting.useAudienceGrouped` true, then the criterion `audience.audience`.

### OP7 Reading what was removed

**Confirmed from Google's samples, not from a sentence about asset groups.** Google's query cookbook adds `asset_group.status != 'REMOVED'`, `ad_group_ad.status != 'REMOVED'` and `ad_group_criterion.status != 'REMOVED'` to leave removed rows out, and says of child queries: to exclude removed parents, "add `AND campaign.status != 'REMOVED'` or `AND ad_group.status != 'REMOVED'`" (<https://developers.google.com/google-ads/api/docs/query/cookbook>). So without these filters a removed asset group, and an ad whose ad group was removed, are in the answer. The definition has the values `AssetGroup.status` `REMOVED` and the reason `ASSET_GROUP_REMOVED`.

The ad of a removed ad group can keep its own status `ENABLED`. Safe reading: an empty answer is null, as in the contract, and never "removed".

### OP8 `max_clicks` on Demand Gen

**Confirmed: accepted.** "Supported bidding strategies are Maximize Clicks, Target CPA, Maximize Conversions, and Target ROAS" (<https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign>); the overview names the field `target_spend` (<https://developers.google.com/google-ads/api/docs/demand-gen/overview>). `targetSpend.cpcBidCeilingMicros` exists in the definition without a limit to a kind.

### OP9 Age and gender exclusions on the campaign

- Performance Max: **confirmed.** Age is in the list of criteria, positive and negative (<https://developers.google.com/google-ads/api/performance-max/create-campaign-criteria>). Gender: "campaign-level gender exclusions (`negative` = true) are also supported for Performance Max campaigns" (<https://developers.google.com/google-ads/api/docs/targeting/criteria>). The release notes say so for all versions.
- Search: **partly confirmed.** The same table allows age and gender, positive and negative, at campaign and ad group level without naming the kind; Google Ads Help lists age and gender for search campaigns (<https://support.google.com/google-ads/answer/2580383>). No page shows the exclusion on a search campaign.

Rules from <https://developers.google.com/google-ads/api/docs/targeting/targeting-settings>: only exclusions narrow; at least one known group must stay (`criterionError.CANNOT_EXCLUDE_ALL_TARGETS`, `criterionError.CANNOT_TARGET_ONLY_UNDETERMINED`); people of unknown age or gender are reached unless `UNDETERMINED` is excluded too.

Safe reading: send the exclusions in the all-or-nothing request. A refusal means no campaign, never a campaign without the limit.

### OP10 `accountType` and `product` in Data Manager

**Confirmed: send `accountType` alone.** "Deprecated. Use `accountType` instead", and of `accountType`: "Required. The type of the account. For example, `GOOGLE_ADS`. Either `accountType` or the deprecated `product` is required. If both are set, the values must match" (<https://developers.google.com/data-manager/api/reference/rest/v1/accountTypes.accounts.partnerLinks>, `ProductAccount`; the same is said at <https://developers.google.com/data-manager/api/reference/rest/v1/Destination>). The definition marks `product` as deprecated, and all of Google's samples send `accountType` only.

Do: `{ "accountType": "GOOGLE_ADS", "accountId": "1234567890" }`, digits without hyphens. Never send `product`. `loginAccount` may be left out when the sign-in is a user of the account itself; sending it with the same values is allowed (<https://developers.google.com/data-manager/api/devguides/concepts/destinations>). `linkedAccount` is only for data partners.

### OP11 Quotes and backslashes in GAQL

**Confirmed.** <https://developers.google.com/google-ads/api/docs/query/grammar>: a text stands in single or double quotes; inside, a backslash starts an escape, and only `\\`, `\'`, `\"`, `\n`, `\r`, `\t` exist. A bare quote of the same kind, a bare backslash and a real line break are not allowed.

Do: always use single quotes; write `\` as `\\` and `'` as `\'`; refuse other control characters. For `LIKE`, first put `[`, `]`, `%` and `_` into square brackets (`[[]`, `[]]`, `[%]`, `[_]`), then escape backslash and quote. Example: `O'Neil 50%` becomes `LIKE '%O\'Neil 50[%]%'`.

### OP12 The form of `updateMask`

**Confirmed.** In REST it is one text with commas, without spaces: `"updateMask": "name,status"` (<https://developers.google.com/google-ads/api/rest/common/mutate>). The JSON form of a mask uses lowerCamelCase in each part: `"user.displayName,photo"` (<https://developers.google.com/protocol-buffers/docs/reference/google.protobuf>, which forwards to `protobuf.dev`); the definition gives the field the format `google-fieldmask`; and Google's search answers show `"fieldMask": "adGroupCriterion.keyword.text"`. Google's own REST example with a nested field, however, uses snake_case: `"updateMask": "manual_cpc.enhanced_cpc_enabled"` (<https://developers.google.com/google-ads/api/rest/examples>). Both are therefore accepted; **we send lowerCamelCase**: `targetSpend.cpcBidCeilingMicros`.

An absent value clears: "Attributes listed in the `updateMask` but not present in the request body are cleared on an object" (same page). A value of 0 does not clear (<https://developers.google.com/google-ads/api/docs/client-libs/java/field-masks>).

A mask may not name a field that has fields of its own: `maximizeConversions` alone gives `fieldMaskError.FIELD_HAS_SUBFIELDS`. Naming `maximizeConversions.targetCpaMicros` without a value switches the campaign to that strategy with no target.

### OP13 Which event a field violation names

**Confirmed.** <https://developers.google.com/data-manager/api/devguides/concepts/understand-errors>: `field` is "the location of the field in the request, in snake case path syntax. If a path points to an item in a list, its index is shown in square brackets after the list's name". Google's samples:

| `field` | Meaning |
| --- | --- |
| `events.events[0].user_data.user_identifiers[1]` | the first event, its second identifier |
| `events.events[1].user_data.user_identifiers[2]` | the second event, its third identifier |
| `destinations[0].login_account.account_id` | no event: the destination |

So `events` stands twice before the index, the index counts from 0, and one answer can name several events. `destinations` stands once. The page does not say why, and no sample shows `events[0]` alone.

Do: read the event's number with `^(?:events\.)?events\[(\d+)\]`, so both forms are read. A violation that names no event, or a number past the last event sent, belongs to the whole answer. Then no single result may be blamed, and none counts as sent. The number counts the events that were **sent**, not the results of the input: refused ones are not in it. `field` is only a path. `description` is Google's own text; it goes through the same cleaning as every message.

### OP14 `partialFailure` in one `googleAds:mutate`

**Partly confirmed.** <https://developers.google.com/google-ads/api/docs/mutating/best-practices>: when the operation that defines a temporary id fails, every operation that uses that id fails too, with `newResourceCreationError.TEMP_ID_RESOURCE_HAD_ERRORS`; the others are carried out. <https://developers.google.com/google-ads/api/docs/best-practices/partial-failures>: failed operations have an empty result at their place, and the errors stand in `partialFailureError` with the operation's index.

Not shown: whether the empty entry in `mutateOperationResponses` is `{}` or `{ "adGroupAssetResult": {} }`, and whether the first path element is called `mutate_operations`. Do: an operation failed when its entry has no `resourceName`; find its errors by the `index` of the first path element, whatever its name; when an operation has only `TEMP_ID_RESOURCE_HAD_ERRORS`, report the error of its parent. Google advises against partial failure for operations that depend on each other; here only the call asset and its link do, and the ad depends on neither.

### OP15 Image rules

**Confirmed.** Pages: <https://developers.google.com/google-ads/api/performance-max/asset-requirements>, <https://support.google.com/google-ads/answer/13704860>, and the texts of `DemandGenMultiAssetAdInfo` in the definition.

| Ratio | Performance Max | Demand Gen | Smallest |
| --- | --- | --- | --- |
| 1.91:1 | `MARKETING_IMAGE` | `marketingImages` | 600 x 314 |
| 1:1 | `SQUARE_MARKETING_IMAGE` | `squareMarketingImages` | 300 x 300 |
| 4:5 | `PORTRAIT_MARKETING_IMAGE` | `portraitMarketingImages` | 480 x 600 |
| 9:16 | not in the list | `tallPortraitMarketingImages` | 600 x 1067 |
| 1:1 logo | `LOGO` | `logoImages` | 128 x 128 (Help says 144 x 144 for Demand Gen: use 144) |

Largest file: 5,120 KB on Performance Max; 5 MB on Demand Gen, where the help page limits a **logo to 150 KB**. Ratios may differ by 1 % (stated for Demand Gen).

`type` is not needed: the definition marks `Asset.type` as output only, and Google's sample for text assets sends none (<https://developers.google.com/google-ads/api/performance-max/assets>). Google's six samples for images do send `type` `IMAGE`, so sending it is harmless too. `mimeType` is not needed: only one of the six sends it (<https://developers.google.com/google-ads/api/docs/assets/working-with-assets>). The base64 text goes into `imageAsset.data`.

### OP16 The query on `lead_form_submission_data`

- **`campaign.campaign_budget` and `campaign.advertising_channel_type`: confirmed, they can be selected with it.** The page of `lead_form_submission_data` lists `ad_group`, `ad_group_ad`, `asset`, `campaign` and `customer` as attributed resources, whose fields "can be selected along with this resource in your SELECT and WHERE clauses" (<https://developers.google.com/google-ads/api/fields/v26/lead_form_submission_data>). The page of `campaign` names `lead_form_submission_data` for both fields under "Selectable with" (<https://developers.google.com/google-ads/api/fields/v26/campaign>). So a lead gets the campaign's full id. Fields of the resource `campaign_budget` are not among them.
- **`submission_date_time` in `WHERE`: partly confirmed.** It can be filtered and sorted, and its data type is `DATE`. No page shows a query with it. Google's samples compare two other fields of the same type with plain days: `change_event.change_date_time >= '2026-12-01'` (<https://developers.google.com/google-ads/api/docs/change-event>); for `change_status.last_change_date_time` the page speaks of a date "and optionally a time" (<https://developers.google.com/google-ads/api/docs/change-status>). Date ranges are read in the account's time zone, not in UTC (<https://developers.google.com/google-ads/api/docs/query/date-ranges>). Whether the offset that stands in the value may stand in the query is not said.

Safe reading: compare with a **day**, `lead_form_submission_data.submission_date_time >= '2026-12-01'`: the day on which `from` falls in the account's time zone. No time and no offset. This can give leads of some hours before `from`, never too few; the caller knows a lead by its id. The same for the limit of 60 days.

### OP17 `upgradedTargeting: false`

**Confirmed.** Definition: true, the default, allows place and language "at the ad group level as opposed to the standard campaign-level targeting"; it can only be set when the campaign is created. The table of criteria says the same of languages: "ad group level by default, or campaign level depending on `DemandGenCampaignSettings.upgraded_targeting`" (<https://developers.google.com/google-ads/api/docs/targeting/criteria>). Google Ads Help describes the switch "Enable campaign level location and language targeting" and says the level can never be mixed or changed later (<https://support.google.com/google-ads/answer/13695389>, <https://support.google.com/google-ads/answer/14509385>).

Do: always send false; send places and languages only on the campaign, never on the ad group. Age, gender and interests stay on the ad group.

### OP18 `optimizedTargetingEnabled: false` on Demand Gen

**Partly confirmed.** The field is `AdGroup.optimizedTargetingEnabled`, not limited to a kind. Google Ads Help 10537509 (<https://support.google.com/google-ads/answer/10537509>): optimized targeting is on for all campaigns by itself, is available for Demand Gen, and can be turned off in the ad group; with it on, ads go beyond the chosen interests, ages and gender; without it only the manual choice is used. The definition: when it is false, `excludeDemographicExpansion` is ignored.

Not confirmed: the default through the API. In the proto file the field is a plain `bool` without presence, so `false` and "not sent" are the same request, and Google cannot tell them apart. False can only mean "off", or the API would have no way to say it.

Do: always send false, and never `excludeDemographicExpansion`. The live check reads `ad_group.optimized_targeting_enabled` after creating. Until then the kernel must not promise that a Demand Gen audience is exact.

### OP19 Negative keywords on a Demand Gen campaign

**Not confirmed as an API answer; Google Ads Help says they do not exist there.** "Keyword exclusions are available at the account level" (<https://support.google.com/google-ads/answer/14509385>); when a Demand Gen campaign is filled from a Performance Max campaign, "Negative keywords are not eligible" (<https://support.google.com/google-ads/answer/17122651>). The table of criteria allows negative keywords on "campaigns" without naming the kind. No page names the error; `contextError.OPERATION_NOT_PERMITTED_FOR_CONTEXT` or `criterionError.CANNOT_EXCLUDE_CRITERIA_TYPE` would fit.

Do: refuse with `keyword_not_supported`, in createCampaign and in addNegativeKeywords.

### OP20 A metric that is zero

**Confirmed: it stands in the row.** Google's REST samples show `"metrics": { "clicks": "0", "conversions": "0.0", "costMicros": "0", "impressions": "0", … }` (<https://developers.google.com/google-ads/api/docs/hotel-ads/reporting>) and `"metrics": { "impressions": "0" }` (<https://developers.google.com/google-ads/api/docs/reporting/segmentation>). It fits the proto file (<https://raw.githubusercontent.com/googleapis/googleapis/master/google/ads/googleads/v26/common/metrics.proto>): `cost_micros`, `clicks`, `impressions`, `conversions` and `conversions_value` are `optional`. Google also uses "omitted" for a value that it holds back, not for zero: metrics about reach "are omitted (unset) when reach data is suppressed" (<https://developers.google.com/google-ads/api/docs/reporting/zero-metrics>).

What this means:

- A row **without** `costMicros` is not a zero. It is unreadable, and the whole answer is class `unknown`. This rule stays, and now has a page.
- A **row that is missing** is a zero: with `segments.date` selected, Google leaves out rows in which all selected metrics are zero (<https://developers.google.com/google-ads/api/docs/reporting/zero-metrics>).
- `accountBudget.amountServedMicros` is no metric and not `optional`: missing is 0 there, only for the cap (googleAds.readAccountBudget).

### OP21 `lead_id` of the notification and `id` of the query

**Not confirmed.** Of `lead_id` Google says "Unique string which identifies a given lead … unique across all forms" (<https://developers.google.com/google-ads/webhook/docs/implementation>). Of `lead_form_submission_data.id` it says "ID of this lead form submission", also a text (<https://developers.google.com/google-ads/api/fields/v26/lead_form_submission_data>). Data Manager has `leadId`, "Google generated ID issued when user submits a lead form". Google Ads Help names `lead_id` against doubles for both ways at once (<https://support.google.com/google-ads/answer/17051188>), which speaks for one id. No page says that they are the same.

Also not said: that `form_id` is the number of the lead form's asset, the one listLeadForms and listLeads give.

Safe reading: a notification is only a bell. It says that something came in; the lead itself is always made from `listLeads`, under the id given there. If the ids are equal, the bell's id is found in that list. If they are not, the lead still comes in once, because nothing is ever made from the notification's id. An id that `listLeads` does not have (also every test lead) makes nothing. Look the form up by the address that was called and its key, too, not by `form_id` alone.

## 6. Corrections to the spec

Each line wins over `autobuild/archive/TADG/SPEC.md`.

- **C1 (Q41.614) No lead form and no phone on Demand Gen.** Google: `LeadFormAsset` cannot be linked to Demand Gen campaigns, ad groups or ads; trying gives `contextError.OPERATION_NOT_PERMITTED_FOR_CONTEXT`. The same table lists only text, image, video and carousel card for Demand Gen, no call asset. Page: <https://developers.google.com/google-ads/api/docs/assets/working-with-assets>. **Do:** in `createAd` with `demand_gen`, refuse `leadFormId` with `lead_form_not_supported` and `phone` with `phone_not_supported`, before anything is sent. `linkCampaignAssets` refuses the same for a campaign id of kind `D`. Links in `createAd` exist for search only.
- **C2 (Q41.613, Q41.614) On Demand Gen Google's own pictures and videos are switched off on the ad.** The campaign takes no type for this kind. Page: <https://developers.google.com/google-ads/api/docs/assets/asset-automation-settings>. **Do:** `createCampaign` sends no `assetAutomationSettings` for Demand Gen; `createAd` sends the three types of OP4 in `adGroupAd.adGroupAdAssetAutomationSettings`. Otherwise Google makes videos and pictures nobody checked.
- **C3 (Q41.616) A bid is changed by naming the field inside the strategy.** A mask with only the strategy's name is refused. Page: <https://developers.google.com/google-ads/api/docs/client-libs/java/field-masks>. **Do:** use the masks listed under setBid, also when there is no value.
- **C4 (Q41.611) `listObjects` must also filter by the parents.** Google returns the children of removed campaigns and ad groups, and these can still say `ENABLED`. Page: <https://developers.google.com/google-ads/api/docs/query/cookbook>. **Do:** in `listObjects` add `campaign.status != 'REMOVED'` for every kind below the campaign, and `ad_group.status != 'REMOVED'` for ads and keywords. In `getObject` and `findByMarker` also select `campaign.status` (and `ad_group.status`), and report an object as `removed` when a parent is removed.
- **C5 (Q41.616) The last asset group of a campaign cannot be removed.** Google answers `assetGroupError.CANNOT_REMOVE_ALL_ASSET_GROUPS_FROM_CAMPAIGN`. Page: <https://developers.google.com/google-ads/api/performance-max/common-errors>. **Do:** pass the error on (class `invalid`, outcome `not_applied`); note in `WIRE_NOTES` what Google advises: add another active asset group first, or pause or remove the campaign. A caller that must stop the ads for certain pauses the campaign, not its last asset group.
- **C6 (Q41.612) Not every interest can be used on Demand Gen.** "Some user interest options are only available for specific campaign types." Page: <https://developers.google.com/google-ads/api/docs/targeting/criteria>. **Do:** in `findTargets` for `interest`, select `user_interest.launched_to_all`, `user_interest.availabilities` and `user_interest.taxonomy_type`; ask for at most 100; keep those with `launchedToAll`, or with an availability whose channel is `DEMAND_GEN` or whose mode is `ALL_CHANNELS`; return at most 25.
- **C7 (Q41.613, Q41.614) People of unknown gender.** Google reaches them unless `UNDETERMINED` is excluded too. Page: <https://developers.google.com/google-ads/api/docs/targeting/targeting-settings>. The spec says this for age and is silent on gender. **Do:** with `female` exclude `MALE` and `UNDETERMINED`; with `male` exclude `FEMALE` and `UNDETERMINED`. Age stays as the spec says.
- **C8 (Q41.613, Q41.617) No `status` on an exclusion.** The definition has `campaignCriterionError.CANNOT_SET_STATUS_FOR_EXCLUDED_CRITERIA`. **Do:** never send `status` on a criterion with `negative` true.
- **C9 (Q41.607) HTTP 409.** Google maps `ALREADY_EXISTS` and `ABORTED` to 409, which the table does not name. Page: <https://developers.google.com/google-ads/api/docs/best-practices/understand-api-errors>. **Do:** a 409 without a code from the table is `conflict`; 499 is `transient`.
- **C10 (Q41.613) The reason for refusing a radius on Demand Gen.** Google does offer a radius there, and only at campaign level, which is how we set places (<https://support.google.com/google-ads/answer/14509385>). No API page shows `proximity` on this kind. **Do:** keep the refusal `radius_not_supported`, but do not write that Google cannot do it; it may be opened after a live check.
- **C11 (Q41.614) Images without a place.** An image of 16:9 has no field in either kind, and 9:16 has none in an asset group. Pages: OP15. **Do:** refuse these with `ad_not_complete` instead of leaving them out silently.
- **C12 (Q41.623) Only the account's own conversions.** A list of conversions also holds those of a manager account that tracks for this one ("All conversion actions defined by the manager account used by the account for cross-account conversion tracking"). Data Manager wants as `operatingAccount` "the Google Ads account that owns the conversion action". Pages: <https://developers.google.com/google-ads/api/docs/conversions/getting-started>, <https://developers.google.com/data-manager/api/devguides/events/google-ads/offline/send-events>. **Do:** in `listConversions` add `conversion_action.owner_customer = 'customers/<account>'`. `sendResults` keeps `ctx.accountId` as `operatingAccount`.
- **C13 (Q41.626) An `UPDATE` of an account budget needs `updateMask`.** "Note that you must also indicate the fields being updated in the operation's `update_mask` argument"; for any other type a mask is an error (`accountBudgetProposalError.FIELD_MASK_NOT_ALLOWED`). Page: <https://developers.google.com/google-ads/api/docs/billing/account-budgets>. **Do:** `operation.updateMask` `proposedSpendingLimitMicros` beside `create` for `UPDATE`; no mask for `CREATE`.
- **C14 (Q41.626) Credits come on top of the limit we propose.** A proposal changes the approved limit. What holds is the adjusted limit, "the current spending limit in effect after any adjustments were applied to the approved amount", and the amount served "includes overdelivery costs, in which case a credit might be automatically applied to the budget". So with 100 served and 10 credited, a proposed limit of 100 + 50 lets the account spend 60 more, not 50. Pages: <https://developers.google.com/google-ads/api/docs/billing/account-budgets>, <https://developers.google.com/google-ads/api/fields/v26/account_budget>. That the credit stays on top after an `UPDATE` follows from these words; no page shows it with numbers. **Do:** `readAccountBudget` reads both limits. The credit is adjusted − approved limit, or 0 when that is negative. `spentMinor` = amount served − credit, at least 0, and `limitMinor` = `spentMinor` + adjusted limit − amount served (that is adjusted limit − credit, as long as the credit is not above the amount served); count in micros and round last, down. Then `limitMinor − spentMinor` is what may still be spent, and `spentMinor + moreMinor` is the right limit to propose (in the example 90 + 50 = 140, with the credit 150, so 50 more). **Where it is not exact:** a credit cannot be taken away by a proposal. Google refuses a limit below what was already served (`SPENDING_LIMIT_LOWER_THAN_ACCRUED_COST_NOT_ALLOWED`), or, when the spending has passed it by the time of approval, sets the approved limit to the amount served (<https://raw.githubusercontent.com/googleapis/googleapis/master/google/ads/googleads/v26/resources/account_budget.proto>). So when the credit is larger than `moreMinor`, or larger than the amount served, the account may spend more than `moreMinor`, by at most the credit. Read the budget again after the approval and compare `limitMinor − spentMinor` with what was meant; `WIRE_NOTES` says it. With `INFINITE`: `limitMinor` null, `spentMinor` the amount served; read the budget again after the approval, and propose again if more is left than was meant. If the reading is wrong and the credit does not stay on top of a new limit, the cap is too low.
- **C15 (Q41.607, Q41.624) A conversion that is too new.** Data Manager has the reason `CONVERSION_ACTION_TOO_RECENTLY_CREATED`; for the Google Ads API Google says "Wait at least 6 hours after the action is created before retrying". Pages: <https://raw.githubusercontent.com/googleapis/googleapis/master/google/ads/datamanager/v1/error.proto>, <https://developers.google.com/google-ads/api/docs/conversions/troubleshooting>. As a 400 it would be `invalid`, and the results would be lost for good. **Do:** in `sendResults` answer the whole request with class `rate`, `retryAfterMs` 21,600,000, outcome `not_applied`, whatever field the violation names.
- **C16 (Q41.607, Q41.624) Terms that nobody has accepted.** The six reasons of the last row of the table in section 4 (terms not signed, not enabled, not allowed, or a campaign of the account without the declaration on political advertising in the EU) are nothing that another value would repair. The page says that an account must first accept the customer data terms and turn on enhanced conversions: <https://developers.google.com/google-ads/api/docs/conversions/upload-offline>. No page says which of the six `events:ingest` really gives. **Do:** class `permission` for these reasons, whatever the HTTP status. When the violation names an event, that result gets `permission` and the others `not_processed`, as with every named event.
- **C17 (Q41.607) One more code for "too many accounts".** The page names `TOO_MANY_ACCOUNTS_AT_MANAGER` beside `TOO_MANY_ACCOUNTS`: <https://developers.google.com/google-ads/api/docs/account-management/create-account>. The table has only the second, so the first would be `invalid`. **Do:** in `manager.createAccount` give `managerLinkError.TOO_MANY_ACCOUNTS_AT_MANAGER` the class `quota`.
- **C18 (Q41.619) No search terms of Performance Max.** They stand in `campaign_search_term_view`, which has no ad group, while the contract wants one. Pages: <https://developers.google.com/google-ads/api/performance-max/reporting>, <https://developers.google.com/google-ads/api/fields/v26/campaign_search_term_view>. **Do:** `readSearchTerms` stays as it is; `WIRE_NOTES` says that Performance Max is not in it, and that rare terms are missing.
- **C19 (Q41.613, C7) People of unknown age.** The spec keeps them in with a lowest age of 18 or with only a highest age. Then the ads go beyond the limit that was asked for. Page: <https://developers.google.com/google-ads/api/docs/targeting/targeting-settings> (they are reached unless `UNDETERMINED` is excluded too). **Do:** exclude `AGE_RANGE_UNDETERMINED` with every age limit, also a lowest age of 18. The last sentence of C7 no longer holds.
- **C20 (Q41.609) What was spent is read rounded up.** The spec says half up; design 4.2 says up, and the wires for Meta, LinkedIn and TikTok do that. It shows only where Google counts in smaller steps than our smallest unit (HUF, AFN, ALL, IQD, LAK, LBP, MGA, MMK, YER). **Do:** costs and the budgets of campaigns are rounded up; the value of conversions stays half up; the account budget stays rounded down on both sides (C14).
- **C21 (Q41.609) The smallest amount Google bills.** The table "Currency codes" (<https://developers.google.com/google-ads/api/data/codes-formats>, read on 2026-12-24 with its CSV of 147 currencies) has a "Minimum unit", which is `currency_constant.billable_unit_micros`. Among the currencies we know it is larger than our smallest unit for three: JOD and TND 10,000 micros (ours 1,000) and RSD 1,000,000 (ours 10,000). Google has `campaignBudgetError.NON_MULTIPLE_OF_MINIMUM_CURRENCY_UNIT` and `biddingError.BID_TOO_MANY_FRACTIONAL_DIGITS` for other amounts. **Do:** round budgets, bids and account limits down to that unit; below one unit refuse with `amount_too_small`, because 0 is no limit. 15 codes of Google's table are not in `packages/money` (ANG, BGN and withdrawn ones such as HRK): an account in one of them cannot be read or changed where an amount is involved.
- **C22 (Q41.618, Q41.626) Surcharges and taxes come on top.** Google Ads Help (<https://support.google.com/google-ads/answer/9750227>, read on 2026-12-24): surcharges for ads served in some countries are added "one time at the end of every month" to the costs, and "will also be added on top of your account budget if you've set one up"; a budget of 100 EUR with 5 EUR of Austria DST fees is billed 105 EUR "plus any taxes, such as VAT, that may apply". Rates: Austria 5 %, United Kingdom 2 %, Spain 3 %, France 3 % from 2027-01-01 (2 % before), Italy 3 % from 2027-01-01 (2.5 % before), Turkey 2.25 % from 2027-01-01 (4.5 % before); no longer India (since 2024-09-01) and Canada (since 2025-07-01). What counts is where the ad is served, also for a campaign that does not name that country. The page shows the surcharges on the invoice and under "Transactions"; it says nothing of the cost in reports. Taxes in the United States (<https://support.google.com/google-ads/answer/2375370>, read on 2026-12-24): "Individual states have local municipal taxes applicable based on the billing address of the customer. Transaction taxes will be assessed and charged at the end of every month"; Google collects the sales tax of Washington since 2026-01-01. No page we read says in one sentence that this tax is on top of an account budget; <https://support.google.com/google-ads/answer/7054229> (account budgets) does not speak of taxes. **Do:** the notes of `readFigures`, `googleAds.accountCapFor` and `googleAds.readAccountBudget` say so, and that `PRESENCE` is not confirmed on Performance Max and Demand Gen (OP5). Neither the cap nor the figures hold surcharge or tax. The cost by country: section 9.
- **C23 (Q41.614) Ages and gender on a search ad group are sent.** The spec leaves them to the campaign without a word, so two ad groups of one campaign with different ages would both run with the campaign's. The table of criteria (<https://developers.google.com/google-ads/api/docs/targeting/criteria>) allows both at ad group level without naming the kind; no page shows it on search (OP9). **Do:** send them as exclusions, in the same all-or-nothing request, and refuse an age that is not on Google's steps. Places, languages, bid and end stay the campaign's.

## 7. Not confirmed

One line per shape a live check must confirm. Until then the safe reading above holds.

- The full JSON of an error over REST: `error.details[]` with a `GoogleAdsFailure` (section 4).
- The JSON of a partial failure of `googleAds:mutate`: the empty entry, and the name of the first path element (OP14).
- The code for a second link of the same lead form, and whether the same phone number makes a second call asset (OP1).
- `callAsset.phoneNumber` as a national number, and whether the form `+1 …` is taken too (createAd).
- Setting the budget a campaign already has (OP3).
- `geoTargetTypeSetting` with `PRESENCE` on Performance Max, and on Demand Gen with `upgradedTargeting` false (OP5).
- `userInterest` as criterion of a Demand Gen ad group without `audienceSetting` (OP6).
- `optimizedTargetingEnabled` read back as false after creating a Demand Gen ad group (OP18).
- Age and gender exclusions on a search campaign, and on a search ad group (OP9, C23).
- `setBid` to `max_conversions` on Demand Gen: a mask of `maximizeConversions.targetCpaMicros` with no value (setBid).
- `setBid` to `max_clicks` without a ceiling: a mask of `targetSpend.cpcBidCeilingMicros` with no value (setBid).
- What `createKeywords` answers for a keyword that is in the ad group already.
- That a removed asset group, and an ad of a removed ad group, come back with a query for their number (OP7).
- Whether the last asset group of a campaign can be paused (setStatus, C5).
- An answer without rows has no `results` at all, but has `fieldMask`. The definition calls `SearchGoogleAdsResponse.fieldMask` "FieldMask that represents what fields were requested by the user" and names no case without it, so an answer to a search that lacks it is class `unknown`. `readFigures` also wants `metrics.costMicros` among its names, as the JSON form of a mask writes it (OP12): a mask without the cost is of another question, and without rows it would read as "nothing was spent".
- That `AUTOMATED_VIDEO_CRAWL` and `GENERATE_IMAGE_EXTRACTION` may be sent as `OPTED_OUT` when a Performance Max campaign is created (OP4).
- A lead form on a Performance Max campaign through `campaignAssets` (help page only).
- That an interest without a Demand Gen availability is refused (findTargets).
- `proximity` on Demand Gen and on Performance Max (OP2, C10); not needed while the wire refuses it.
- Figures of up to 100 days in one query with `segments.date`: `queryError.DATE_RANGE_TOO_WIDE` exists without a word on where it applies (readFigures). If it comes, the caller asks for fewer than 31 days at once.
- `lead_form_submission_data.submission_date_time >= '2026-12-01'` as a condition (OP16).
- Whether `lead_id` equals `lead_form_submission_data.id`, and `form_id` the asset's number (OP21).
- How the notification writes its whole numbers: bare or in quotes (leadHook).
- What `finalUrls` does on a lead form asset, and that the button `VISIT_SITE` leads there (createLeadForm).
- Whether `webhook.payloadSchemaVersion` is needed (createLeadForm); no page says so, and we do not send it. If Google refuses the form, nothing was made.
- The longest `businessName` and `description` of a lead form (createLeadForm).
- The longest `transactionId`: Help says 64 characters for a website tag; our own limit is 100 (sendResults).
- The time limits of Data Manager: how old an event may be (`EVENT_TIME_INVALID`), and how long a new conversion must wait (C15).
- That the reasons of C16 come with HTTP 400, and which field they name.
- Whether an e-mail or phone alone is taken in an account that has not turned on enhanced conversions for leads, or stops the whole request (C16).
- That a credit already on an account budget is added to a newly proposed limit, and what Google does with a proposed limit below the amount served (C14).
- The time zone of `approvedStartDateTime` and `approvedEndDateTime` (googleAds.readAccountBudget); for proposals it is the account's.
- How soon a new account is in `customer_client` (manager.findAccounts).

## 8. Found while building

Where the package as built differs from the text above, and two points the list in section 7 lacks.

- **Interests (OP6).** The safe reading of OP6 would send `userInterest` with the ad group. The wire does not: it refuses every entry in `targeting.targets` (`target_not_supported`), also in `createCampaign`, so that no paused campaign is left without its ad group.
- **Results in one request (sendResults).** Google takes 2,000 events; the gate takes a body of 262,144 bytes, so the wire takes 450 results (`maxResults`).
- **`setBudget` (OP3).** The wire sends both operations. The plan of step TADGS10 said to build only the first if Google refuses the second; this document says never to send the first alone. A live check that shows a refusal needs that decision (`docs/HUMAN_TODO.md`, TADG-1).
- **A live check also looks at:** whether Google ever gives a negative conversion value (it makes a page of `readFigures` unreadable), and whether a page of `listLeads` can hold a lead whose form belongs to another account (it makes the page unreadable).

## 9. For TADG2

Decisions of chain E's session (orders 484 and 529 of the board, 25 December 2026), because of the surcharges of C22. Nothing of this is built.

1. **A side operation `googleAds.readSpendByCountry`.** `FROM user_location_view` with `country_criterion_id`, `targeting_location`, `segments.date` and `metrics.cost_micros`. Page: <https://developers.google.com/google-ads/api/fields/v26/user_location_view> (read on 2026-12-25): "one row per country", "at the actual physical location of the user by targeted or not targeted location".
   - Answer: rows of country code, day, `spendMinor`, and whether the country is known. The two rows of `targeting_location` for one country and day are added.
   - The caller compares the sum with `readFigures` and treats the difference as served at the dearest rate.
   - `packages/server/src/advertising/transport/reach.ts` must then list `user_location_view` in `GOOGLE_TABLES`, or the request of a managed account is refused.
   - Not found in Google's pages, so for the live check (`docs/HUMAN_TODO.md`, TADG-1): whether it covers Performance Max (<https://developers.google.com/google-ads/api/performance-max/reporting> names only `location_view`), whether its rows add up to the campaign's cost, and whether the surcharge is counted on this split.
2. **Places of a managed row.** The binding enforces this with tests, on create and on change, and does not register the wire without it: United States only.
   - A place by id must be a geo target of the United States by Google's own data: `geo_target_constant.country_code` (<https://developers.google.com/google-ads/api/fields/v26/geo_target_constant>).
   - A radius only with its centre inside a coarse box of the United States (the 48 states, Alaska, Hawaii), and at most 100 km.
   - An interest, or anything else that names no country, adds no place.
   - A campaign without a place stays refused.
3. **What the wire does today.** It checks places and radius for their form only, so it does not know the country of a place. `createCampaign` already refuses a campaign without a place (`places_required`).
