# LinkedIn: the exact shapes for the wire package

What LinkedIn's documentation of version `202611` says, read on 22 December 2026, for the 28 operations and the lead
notification of `packages/ads-wire-linkedin` (spec: `autobuild/SPEC.md`, Q41.1001). Fixtures and requests are written from
this file. Samples use made-up values. Nothing was sent to `api.linkedin.com`.

`confirmed: no` names the one part no page shows; the rest of that section is confirmed. Words as in the spec: a
*campaign* is LinkedIn's campaign group, an *ad group* its campaign ("LinkedIn campaign"), an *ad* its creative.

**Read first, because each changes code** (details in "Settled questions"):

1. A draft campaign group accepts only draft LinkedIn campaigns (400 otherwise). The spec's `createAdGroup` with `PAUSED`
   under a new campaign is therefore impossible: `paused` is sent as `DRAFT` there (question 17).
2. Three target facets have no typeahead: job function, seniority, firm size. They are always asked with
   `q=adTargetingFacet` and filtered in `parse` (question 18).
3. `postSubmissionInfo` of a lead form requires a `message` (question 13).
4. A creative names its form as `urn:li:adForm:<id>`; everywhere else the form is `urn:li:leadGenForm:<id>` (question 14).
5. A conversion is `urn:lla:llaPartnerConversion:<id>`: `lla`, not `li`.
6. A place is only `urn:li:geo:<id>`: since 31 August 2026 the older location forms are a 400 (question 4).

## What this package reuses

| Need | Code or package used |
| --- | --- |
| SHA-256, HMAC, hex | `@noble/hashes` 2.4.0 (MIT): `sha256` from `@noble/hashes/sha2.js`, `bytesToHex` and `utf8ToBytes` from `@noble/hashes/utils.js`, as in `packages/records/src/rollup/match.ts`; `hmac` from `@noble/hashes/hmac.js`; `concatBytes` from `utils.js` joins the prefix and the raw body |
| Constant-time comparison | Nothing to reuse: `@noble/hashes/utils.js` exports no comparison of bytes (its declarations were read in full). Write the short loop: lengths first, then OR of the XOR of every byte, no early return |
| Package shape | `packages/stock`: `package.json`, `tsconfig.json` |
| Import test | `packages/country-packs/test/imports.test.ts`: `specifiers()` and `importViolations()`, with the allowed names changed |
| Seeded generator | `mulberry32` in `packages/stock/test/generate.ts` (test code; copy the function). `fast-check` is not in the catalog of this branch |
| Contract file | `autobuild/specs/part-41/wire.ts.txt` |
| The gate's limits | `packages/egress/src/request.ts`: request body 262,144 bytes, answer 1,048,576 by default, 10 s, refused headers `host`, `connection`, `transfer-encoding`, `upgrade`, `te` |
| Rest.li addresses | Own code (`src/restli.ts`), about 40 lines over `encodeURIComponent` plus `(`, `)`, `!`, `'`, `*`. Compared with: `restliparams` 1.0.9 (MIT, last release February 2021: not maintained); `linkedin-api-client` 0.3.0 (licence outside our list: not read, nothing copied) |
| Decimal text to minor units | Own code (`src/amounts.ts`) over strings and `BigInt`. Compared with `big.js` 7.0.1 (MIT, installed): fits, but would be a second dependency. `@erp/money` has currency digits, but the package may import no workspace package; digits come from `ctx.currencyDigits` |
| Table from languages to locales | Own table (`src/vendor/locales.json`) from LinkedIn's list, question 11. Compared with `Intl.Locale(…).maximize()` of Node 22: equal for most, wrong for Arabic (`ar_EG`, LinkedIn `ar_AE`), Indonesian (`id_ID`, LinkedIn `in_ID`), Filipino (`fil_PH`, LinkedIn `tl_PH`), `nb` (`nb_NO`, LinkedIn `no_NO`) |

The last three rows are the track's one search (installed packages, then npm). Later steps do not search again.

## Common to every request

Pages: https://learn.microsoft.com/en-us/linkedin/marketing/versioning?view=li-lms-2026-11, https://learn.microsoft.com/en-us/linkedin/marketing/integrations/migrations?view=li-lms-2026-11, https://learn.microsoft.com/en-us/linkedin/marketing/integrations/recent-changes?view=li-lms-2026-11,
https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11, https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/error-handling?view=li-lms-2026-11, https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/rate-limits?view=li-lms-2026-11,
https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/query-tunneling?view=li-lms-2026-11, https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/protocol-version?view=li-lms-2026-11,
https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/pagination?view=li-lms-2026-11, https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/methods?view=li-lms-2026-11.

- **Headers**: `Authorization: Bearer <token>`, `LinkedIn-Version: 202611` (the pages write `Linkedin-Version`; header names
  have no case), `X-Restli-Protocol-Version: 2.0.0`, with a JSON body `Content-Type: application/json`.
  `X-RestLi-Method` must be sent for `PARTIAL_UPDATE`, `BATCH_PARTIAL_UPDATE`, `BATCH_CREATE` and, on creatives, `FINDER`.
- **Versions**: 202611 is the latest and ends on 16 November 2027; 202610 ends on 15 October 2027. A version lives at least
  one year. Without the header: 400, code `VERSION_MISSING`. After its end: 426, code `NONEXISTENT_VERSION`.
- **Paging, new style** (accounts, campaign groups, LinkedIn campaigns, creatives): `pageSize` and `pageToken`; the next
  token is `metadata.nextPageToken`; missing or null at the end. Default size 100; greatest 1,000, for creatives 100.
- **Paging, old style** (page roles, lead forms, leads): `start` (default 0) and `count` (default 10), answer
  `paging: { start, count, links }`, on leads also `total`. The end is reached when a page holds fewer elements than `count`.
  A `links` entry with `rel: "next"` is shown on page roles; other samples have `links: []`, so the count decides.
- **No paging**: figures, targeting entities (their `paging.count` is 2147483647), conversions (no `paging` member shown).
- **`x-restli-id`**: the id of a created object, in the answer's header. A bare number for accounts, forms and conversions,
  a whole URN for creatives (`urn:li:sponsoredCreative:120491345`). For campaign groups and LinkedIn campaigns the
  pages say only "the ID": read both forms.
- **Encoding**: a value is encoded in full, also `(`, `)`, `:` and `,` inside a URN; the signs of Rest.li around values
  stay plain: `List(urn%3Ali%3AsponsoredCampaign%3A1,urn%3Ali%3AsponsoredCampaign%3A2)`, `(start:…,end:…)`.
- **Lengths**: address 8 KB, query 4 KB, one path segment 4 KB, address with headers 28 KB; above that 414. Query
  tunnelling (a `POST` with `X-HTTP-Method-Override: GET`, `Content-Type: application/x-www-form-urlencoded` and the query
  as body) exists; the wire does not use it and throws instead.

The full form of an error body comes from `adAccounts`, `adCampaignGroups` and `adCampaigns` only:

```json
{ "status": 400, "serviceErrorCode": 10007, "code": "FIELD_VALUE_TOO_LOW",
  "message": "/Campaign/dailyBudget/amount value 3.0 can't be lower than 10.00",
  "errorDetailType": "com.linkedin.common.error.BadRequest",
  "errorDetails": { "inputErrors": [ { "code": "FIELD_VALUE_TOO_LOW", "minValue": "10.00",
    "description": "/Campaign/dailyBudget/amount value 3.0 can't be lower than 10.00",
    "input": { "inputPath": { "fieldPath": "/Campaign/dailyBudget/amount" }, "value": { "decimalValue": "3.0" } } } ] } }
```

`errorDetails` may also hold `conditionalInputErrors` with the same members and `relatedInputs`. The field's name is
`inputPath.fieldPath` or `inputPath.parameterPath`. With several errors `code` is `MULTIPLE_VALIDATIONS_FAILED`.
`errorDetails` may be missing. Elsewhere the body is `{ "message": "Empty oauth2_access_token", "serviceErrorCode": 401, "status": 401 }`, sometimes
without `serviceErrorCode`, and `code` is missing. The two version errors have `status`, `code` and `message`. `serviceErrorCode` is a
number, `code` a word.

| Status | What the pages say |
| --- | --- |
| 400 | Wrong input. Also: a missing version header |
| 401 | Token missing, wrong, expired or revoked. At the lead endpoints also "Member is not authorized to …" and "The member doesn't have lead access permission."; at the page roles "Malformed requests" |
| 403 | No permission: `NO_PERMISSION_ON_ENTITY`, `NO_PERMISSION_ON_FIELD`, `NO_PERMISSION_TO_UPDATE`, `USER_NOT_AUTHORIZED` |
| 404 | Not found; "in some cases (Ads, for example)" also a restricted API |
| 408, 412 | `TIMEOUT`, `PRECONDITION_FAILED` (list of codes of the full error form) |
| 409 | `CONFLICT` "Write Conflict"; at lead forms: a duplicate field in the form |
| 414 | Address too long |
| 422 | A field missing or of a wrong form (seen at conversion events) |
| 426 | The version has ended |
| 429 | "Resource level throttle limit for calls to this resource is reached.", and rarely "infrastructure protection" |
| 500, 501, 503, 504 | LinkedIn's fault. A token that fails LinkedIn's own later check also gives 500 |

- **Day limits**: per app and per member, reset at midnight UTC; the numbers are not published. Figures: 45 million metric
  values in 5 minutes. Conversion events: 600 requests a minute and 500,000 a day per member token.
- **`retry-after`** stands on no page. It is read when it comes, and nothing depends on it.
- The published 429 text names no "day" or "daily": by the spec's table it is `rate`, not `quota`.

### listAccounts

`GET https://api.linkedin.com/rest/adAccounts?q=search&search=(type:(values:List(BUSINESS)),status:(values:List(ACTIVE,CANCELED)))&pageSize=100`,
then `&pageToken=<token>`. Common headers. `sortOrder` (`ASCENDING` default, `DESCENDING`) sorts by id. `search` may be
left out; it also takes `reference`, `name`, `id` and `test:true` or `test:false`. Without `test`, test accounts come too.

```json
{ "elements": [ { "id": 510000001, "name": "Example Roofing [ab12]", "currency": "USD", "type": "BUSINESS", "status": "ACTIVE",
    "servingStatuses": ["BILLING_HOLD"], "test": false, "reference": "urn:li:organization:2414183",
    "version": { "versionTag": "4" } } ],
  "metadata": { "nextPageToken": "DgExampleToken" } }
```

`id` is a number. `status`: `ACTIVE`, `CANCELED`, `DRAFT`, `PENDING_DELETION`, `REMOVED`. `servingStatuses`: `RUNNABLE` alone, or
one or more of `STOPPED`, `BILLING_HOLD`, `ACCOUNT_TOTAL_BUDGET_HOLD`, `ACCOUNT_END_DATE_HOLD`, `RESTRICTED_HOLD`, `INTERNAL_HOLD`.
No time zone and no cap. Success 200. Errors: the common ones. `pageSize` at most 1,000.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11
read: 2026-12-22
confirmed: yes

### getAccount

`GET https://api.linkedin.com/rest/adAccounts/510000001`. Common headers. The answer is one object as in `listAccounts`, without
`elements`. Success 200; 404 when it does not exist.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11
read: 2026-12-22
confirmed: yes

### listIdentities

`GET https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&state=APPROVED&count=100&start=0`. The finder answers for the
signed-in member; no parameter names the member. `role` and `state` are optional filters, each one value.

```json
{ "elements": [ { "role": "ADMINISTRATOR", "organization": "urn:li:organization:2414183", "roleAssignee": "urn:li:person:aBcD12", "state": "APPROVED" },
    { "role": "DIRECT_SPONSORED_CONTENT_POSTER", "organizationTarget": "urn:li:organization:2414184", "roleAssignee": "urn:li:person:aBcD12", "state": "APPROVED" } ],
  "paging": { "start": 0, "count": 100, "links": [] } }
```

The page's samples name the organization `organization` twice and `organizationTarget` twice: read both. Roles:
`ADMINISTRATOR`, `DIRECT_SPONSORED_CONTENT_POSTER`, `RECRUITING_POSTER`, `LEAD_CAPTURE_ADMINISTRATOR`, `LEAD_GEN_FORMS_MANAGER`,
`ANALYST`, `CURATOR`, `CONTENT_ADMINISTRATOR`. States: `APPROVED`, `REJECTED`, `REQUESTED`, `REVOKED`. One member can have several
roles at one organization, so it can come twice. No name in the answer. Success 200; 401, 403, 404. The greatest `count` is
not named (the sample asks for 10).

page: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role?view=li-lms-2026-11
read: 2026-12-22
confirmed: yes

### listObjects

Common headers; creatives also `X-RestLi-Method: FINDER`. A search criterion is mandatory for the first two.

- `campaign`: `GET https://api.linkedin.com/rest/adAccounts/510000001/adCampaignGroups?q=search&search=(status:(values:List(ACTIVE,PAUSED,ARCHIVED,CANCELED,DRAFT,PENDING_DELETION)))&pageSize=100`
- `ad_group`: `GET https://api.linkedin.com/rest/adAccounts/510000001/adCampaigns?q=search&search=(campaignGroup:(values:List(urn%3Ali%3AsponsoredCampaignGroup%3A610000001)),status:(values:List(ACTIVE,PAUSED,ARCHIVED,COMPLETED,CANCELED,DRAFT,PENDING_DELETION)))&pageSize=100`
- `ad`: `GET https://api.linkedin.com/rest/adAccounts/510000001/creatives?q=criteria&campaigns=List(urn%3Ali%3AsponsoredCampaign%3A140000001)&intendedStatuses=List(ACTIVE,PAUSED,DRAFT,ARCHIVED,CANCELED,PENDING_DELETION)&pageSize=100`

Then `&pageToken=<token>`. All three take `sortOrder`, by id. Answers have `elements` and `metadata.nextPageToken`. One element each:

```json
{ "id": 610000001, "name": "Spring [ab12]", "account": "urn:li:sponsoredAccount:510000001", "status": "DRAFT",
  "runSchedule": { "start": 1798761600000 }, "servingStatuses": ["STOPPED"], "backfilled": false, "test": false }
```

```json
{ "id": 140000001, "name": "Roofers [cd34]", "account": "urn:li:sponsoredAccount:510000001",
  "campaignGroup": "urn:li:sponsoredCampaignGroup:610000001", "status": "ACTIVE", "type": "SPONSORED_UPDATES", "costType": "CPM",
  "dailyBudget": { "amount": "18", "currencyCode": "USD" }, "unitCost": { "amount": "0", "currencyCode": "USD" },
  "optimizationTargetType": "MAX_CLICK", "runSchedule": { "start": 1798761600000, "end": 1799625600000 },
  "servingStatuses": ["ACCOUNT_SERVING_HOLD"] }
```

```json
{ "id": "urn:li:sponsoredCreative:120000001", "name": "Text 1 [ef56]", "account": "urn:li:sponsoredAccount:510000001",
  "campaign": "urn:li:sponsoredCampaign:140000001", "intendedStatus": "ACTIVE", "isServing": false,
  "review": { "status": "REJECTED", "rejectionReasons": ["NONFUNCTIONAL_SITE"] },
  "servingHoldReasons": ["REJECTED"], "content": { "reference": "urn:li:share:6778045555198214144" } }
```

The `id` of a group and of a LinkedIn campaign is a number, of a creative a URN as text. Amounts are decimal text of any
length (`"18"`, `"30.0"`, `"60000.00"`). `totalBudget` has the same shape as `dailyBudget`; a group has a `dailyBudget` only with budget
strategy `DYNAMIC`. `review` is missing on a draft; `servingHoldReasons` is missing while the ad is served; `name` can be missing.
Since 202610 `content` can hold `standardUpdateAd: { reference, contentAuthor }` in place of `reference`. Success 200. Errors: the
common ones; too many entities without a page size gives 400 "Request would return too many entities.". Limits: `pageSize`
1,000, creatives 100; 5,000 LinkedIn campaigns (1,000 active) and 15,000 creatives in an account; 100 creatives in a LinkedIn
campaign, of them 15 active.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11 (also https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11 and https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
read: 2026-12-22
confirmed: yes

### getObject

- `GET https://api.linkedin.com/rest/adAccounts/510000001/adCampaignGroups/610000001`
- `GET https://api.linkedin.com/rest/adAccounts/510000001/adCampaigns/140000001`
- `GET https://api.linkedin.com/rest/adAccounts/510000001/creatives/urn%3Ali%3AsponsoredCreative%3A120000001?fields=id,name,campaign,intendedStatus,review,servingHoldReasons,metadata`

Common headers. The answer is one element as in `listObjects`. With `fields` only the named members come. `metadata` comes only
when named, and only on this read of one creative (since 202610):

```json
{ "id": "urn:li:sponsoredCreative:120000001", "intendedStatus": "ACTIVE",
  "metadata": { "adFormat": "SPONSORED_STATUS_UPDATE", "adHeadline": "New roof", "landingPage": "https://example.com/r?erp=ef56" } }
```

Other members of `metadata`: `adIntroductionText`, `adLine`, `assetURL`; each is left out when it does not apply. In lists a
`metadata` in `fields` is ignored without an error, and the `metadata` there is the paging one. Success 200; 404 not found.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11 (also the pages of `listObjects`)
read: 2026-12-22
confirmed: yes

### findByMarker

The requests of `listObjects` with `&sortOrder=DESCENDING`: all three finders sort by id, so the newest comes first. The name
search (`search.name.values`) is not used: no page says whether it finds parts of a name, and creatives have none. A creative's landing
address is not in a list; its `name` is. Answer, status, errors and limits as `listObjects`.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11 (also the pages of `listObjects`)
read: 2026-12-22
confirmed: yes

### findTargets

Common headers. Two finders:

- `GET https://api.linkedin.com/rest/adTargetingEntities?q=typeahead&queryVersion=QUERY_USES_URNS&facet=urn%3Ali%3AadTargetingFacet%3Alocations&query=chica&locale=(language:en,country:US)`
- `GET https://api.linkedin.com/rest/adTargetingEntities?q=adTargetingFacet&queryVersion=QUERY_USES_URNS&facet=urn%3Ali%3AadTargetingFacet%3Aseniorities&locale=(language:en,country:US)`

Which finder a facet supports:

| Facet | `typeahead` | `adTargetingFacet` |
| --- | --- | --- |
| `locations` | yes | **no** ("typeahead only after Bing Geo Migration") |
| `interests`, `industries` | yes | yes |
| `jobFunctions`, `seniorities`, `staffCountRanges` | **no** | yes |
| `audienceMatchingSegments` | no ("N/A") | no ("N/A") |

```json
{ "elements": [ { "urn": "urn:li:seniority:10", "facetUrn": "urn:li:adTargetingFacet:seniorities", "name": "Owner" } ],
  "paging": { "start": 0, "count": 2147483647, "links": [] } }
```

`paging` is missing in some samples. `query` is part of a word, encoded. `entityType` can narrow a typeahead; it is not needed.
Success 200. No error is named on the page. No country parameter exists; no greatest number of rows is named for these two.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ads-targeting?view=li-lms-2026-11
read: 2026-12-22
confirmed: no, no finder is documented for `audienceMatchingSegments`, nor for `locations` with an empty query

### readFigures

`GET https://api.linkedin.com/rest/adAnalytics?q=analytics&pivot=CAMPAIGN&timeGranularity=DAILY&dateRange=(start:(year:2026,month:12,day:1),end:(year:2026,month:12,day:7))&accounts=List(urn%3Ali%3AsponsoredAccount%3A510000001)&fields=dateRange,pivotValues,costInLocalCurrency,impressions,clicks,oneClickLeads,conversionValueInLocalCurrency`

Common headers. Pivots used: `ACCOUNT`, `CAMPAIGN_GROUP`, `CAMPAIGN`, `CREATIVE`. Start and end are both inclusive, in UTC. Without
`fields` only impressions and clicks come. At most 20 metrics.

```json
{ "elements": [ { "pivotValues": ["urn:li:sponsoredCampaign:140000001"], "costInLocalCurrency": "19.91833", "impressions": 165,
    "clicks": 11, "oneClickLeads": 1, "conversionValueInLocalCurrency": "0.0",
    "dateRange": { "start": { "year": 2026, "month": 12, "day": 2 }, "end": { "year": 2026, "month": 12, "day": 2 } } } ],
  "paging": { "start": 0, "count": 10, "links": [] } }
```

The two money fields are decimal text with more digits than the currency has. `paging` can be missing and means nothing. Rows
without activity are not promised. An answer with no `elements` rows also comes when the member may not read the account.
Success 200. Errors: 400 `MISSING_FIELD`, `INVALID_VALUE_FOR_FIELD`, `START_DATE_AFTER_END_DATE`, `DATE_TOO_EARLY`; 401
`EMPTY_ACCESS_TOKEN`; 403 `USER_NOT_AUTHORIZED`; 404 `NOT_FOUND`; 414; 429 `TOO_MANY_REQUESTS`; 500; 503. Limits: 15,000 elements
an answer, no paging; daily figures for 6 months; 45 million metric values in 5 minutes. Needs `r_ads_reporting`.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11 (fields: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting-schema?view=li-lms-2026-11)
read: 2026-12-22
confirmed: yes

### createCampaign

`POST https://api.linkedin.com/rest/adAccounts/510000001/adCampaignGroups`. Common headers with `Content-Type`.

```json
{ "account": "urn:li:sponsoredAccount:510000001", "name": "Spring [ab12]", "runSchedule": { "start": 1798761600000 }, "status": "DRAFT" }
```

`runSchedule.start` is required, in epoch milliseconds; `end` only with `totalBudget`. "Campaign groups can be created in ACTIVE or
DRAFT state." The name is at most 200 bytes of UTF-8. `objectiveType` is optional and would bind every LinkedIn campaign in
the group: it is not sent. The id is read from `x-restli-id`; no body is promised. Errors in the full form, for example
`DATE_TOO_EARLY`, `FIELD_LENGTH_TOO_LONG`.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11
read: 2026-12-22
confirmed: no, the page names neither the success status nor the header of the id; 201 with `x-restli-id` is what the page of LinkedIn campaigns says

### createAdGroup

`POST https://api.linkedin.com/rest/adAccounts/510000001/adCampaigns`. Common headers with `Content-Type`.

```json
{ "account": "urn:li:sponsoredAccount:510000001", "campaignGroup": "urn:li:sponsoredCampaignGroup:610000001",
  "associatedEntity": "urn:li:organization:2414183", "name": "Roofers [cd34]", "type": "SPONSORED_UPDATES", "format": "STANDARD_UPDATE",
  "objectiveType": "WEBSITE_VISIT", "status": "DRAFT", "politicalIntent": "NOT_POLITICAL",
  "locale": { "country": "US", "language": "en" }, "creativeSelection": "OPTIMIZED", "offsiteDeliveryEnabled": false,
  "audienceExpansionEnabled": false, "connectedTelevisionOnly": false,
  "dailyBudget": { "amount": "18.00", "currencyCode": "USD" }, "runSchedule": { "start": 1798761600000, "end": 1799625600000 },
  "optimizationTargetType": "MAX_CLICK", "costType": "CPM", "unitCost": { "amount": "0.00", "currencyCode": "USD" },
  "targetingCriteria": { "include": { "and": [
      { "or": { "urn:li:adTargetingFacet:locations": ["urn:li:geo:103112676"] } },
      { "or": { "urn:li:adTargetingFacet:interfaceLocales": ["urn:li:locale:en_US"] } } ] },
    "exclude": { "or": { "urn:li:adTargetingFacet:locations": ["urn:li:geo:102095887"] } } } }
```

- Required by the page: `account`, `campaignGroup`, `associatedEntity` (sponsored content), `costType`, `dailyBudget`, `locale`, `name`,
  `offsiteDeliveryEnabled`, `targetingCriteria`, `type`, `unitCost`, `status`, `politicalIntent` (`POLITICAL` or `NOT_POLITICAL`; `NOT_DECLARED` is a
  400; since 15 December 2026 a campaign aimed at the EU without it is a 400). The start "must be non-null"; the end is
  exclusive and optional for LinkedIn, never for us. `objectiveType` cannot change later.
- `locale` has `country` and `language`; facet values use one word (`urn:li:locale:en_US`).
- `status`: `ACTIVE`, `PAUSED`, `ARCHIVED`, `COMPLETED`, `CANCELED`, `DRAFT`, `PENDING_DELETION`, `REMOVED`. In a draft group only `DRAFT` (question 17).
- LinkedIn may charge up to 150 % of a day's budget on one day. "In total no more than" days times budget stands under "Lifetime Pacing", which needs
  `pacingStrategy: LIFETIME`. We do not send it (without it: "paced based on the forecast for the day"), so that total is not promised to us.
- `format` for `LEAD_GENERATION`: this page's table of validations lists `STANDARD_UPDATE`, and so does the sent request. The
  objectives page writes `LEAD_GENERATION_FORM_SPONSORED_CONTENT` in its column `campaign.format`; the page of campaign formats
  (https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/campaign-formats?view=li-lms-2026-11) does not know that word: not sent.
- Bids by the page of combinations, with the cost types of this page (the objectives page names only `MAX_CLICK` for `WEBSITE_VISIT`):

| Objective | `optimizationTargetType` | `costType` | `unitCost` |
| --- | --- | --- | --- |
| `LEAD_GENERATION` | `MAX_LEAD` | `CPM` | 0 |
| `LEAD_GENERATION` | `NONE` | `CPC` | the bid |
| `LEAD_GENERATION` | `CAP_COST_AND_MAXIMIZE_LEADS` (question 9) | `CPM` | the cap |
| `WEBSITE_VISIT` | `MAX_CLICK` | `CPM` | 0 |
| `WEBSITE_VISIT` | `NONE` | `CPC` | the bid |
| `WEBSITE_VISIT` | `TARGET_COST_PER_CLICK` | `CPC` | the target |

Answer: 201, the id in `x-restli-id`. Errors in the full form: `INVALID_CAMPAIGN_CONFIGURATION` (a wrong bid), `AUDIENCE_SIZE_TOO_SMALL` (under 300
members), `FIELD_VALUE_TOO_LOW` (budget or bid under the minimum), `CURRENCY_MISMATCH`, `INCOMPATIBLE_TARGETING_COMBINATION`,
`ONLY_DRAFT_CAMPAIGNS_ALLOWED_IN_DRAFT_CAMPAIGN_GROUPS`; 403 `NO_PERMISSION_ON_ENTITY`. The name's greatest length is not named here.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11 (also https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing-type-combinations?view=li-lms-2026-11 and https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/campaign-objectives?view=li-lms-2026-11)
read: 2026-12-22
confirmed: no, whether `CAP_COST_AND_MAXIMIZE_LEADS` is accepted with `LEAD_GENERATION`: one page lists it, two leave it out

### createAd

`POST https://api.linkedin.com/rest/adAccounts/510000001/creatives?action=createInline`. Common headers with `Content-Type`; the page sends
no `X-RestLi-Method`.

```json
{ "creative": {
    "inlineContent": { "post": {
      "adContext": { "dscAdAccount": "urn:li:sponsoredAccount:510000001", "dscStatus": "ACTIVE" },
      "author": "urn:li:organization:2414183", "commentary": "A new roof in a day \\(free quote\\)", "visibility": "PUBLIC",
      "distribution": { "feedDistribution": "NONE", "thirdPartyDistributionChannels": [] },
      "lifecycleState": "PUBLISHED", "isReshareDisabledByAuthor": false,
      "contentCallToActionLabel": "LEARN_MORE", "contentLandingPage": "https://example.com/r?erp=ef56",
      "content": { "media": { "title": "New roof", "id": "urn:li:image:C4E10AQExampleImage" } } } },
    "campaign": "urn:li:sponsoredCampaign:140000001", "intendedStatus": "ACTIVE", "name": "Text 1 [ef56]" } }
```

For goal `leads` the creative also has `"leadgenCallToAction": { "destination": "urn:li:adForm:6755260984438374400", "label": "LEARN_MORE" }`
beside `campaign`; it is required when the objective is `LEAD_GENERATION`.

- `contentLandingPage` is required for objective `WEBSITE_VISIT`, else optional; at most 500 characters, `http` or `https` (error
  `INVALID_HREF`).
- Post labels: `APPLY`, `DOWNLOAD`, `VIEW_QUOTE`, `LEARN_MORE`, `SIGN_UP`, `SUBSCRIBE`, `REGISTER`, `JOIN`, `ATTEND`, `REQUEST_DEMO`, `SEE_MORE`, `BUY_NOW`,
  `SHOP_NOW`. Form labels: the same and `UNLOCK_FULL_DOCUMENT`. Every label of Q41.1019 is in both lists.
- `commentary` is "little text": a backslash before each of `\ | { } @ [ ] ( ) < > # * _ ~`, used or not (in JSON the backslash is
  doubled). `title` is plain text.
- `lifecycleState` can only be `PUBLISHED`. `intendedStatus`: `ACTIVE`, `PAUSED`, `DRAFT` and others.
- The one image is `content.media`; its `altText` is optional.

Answer: 201, the URN in `x-restli-id`. The body repeats the creative and is not needed. Errors: 400 with a word as `message` or code, among
them `CTA_REQUIRED_FOR_LEAD_GEN`, `CREATIVE_CONTENT_NOT_ASSOCIATED_WITH_LANDING_PAGE_URL`, `FIELD_VALUE_TOO_LONG`, `INVALID_HREF`, `UNSAFE_HREF`,
`UGC_INVALID_FEED_DISTRIBUTION`; 500 `FAIL_TO_RETRIEVE_UPDATE`. Limits: 100 creatives in a LinkedIn campaign. Needs `rw_ads` and
`w_organization_social`.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11 (post: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/post-api-schema?view=li-lms-2026-11; text: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format?view=li-lms-2026-11; form: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/event-ads-integrations?view=li-lms-2026-11)
read: 2026-12-22
confirmed: no, no sample of `createInline` shows `distribution` or `leadgenCallToAction`; both are shown on the other pages

### setStatus

`POST` with `X-RestLi-Method: PARTIAL_UPDATE` to the object's address (as in `getObject`, without a query):

```json
{ "patch": { "$set": { "status": "PAUSED" } } }
```

For a creative the member is `intendedStatus`. Answer 204 without a body. `PENDING_DELETION` starts the deletion of an object that is not a
draft; a draft is deleted with `DELETE`, which the contract has no operation for. For a creative the page asks for `DELETE` also when its LinkedIn
campaign is a draft. A creative in review cannot be paused: 400. A group goes from
`ACTIVE` to `PAUSED` or `ARCHIVED`. Other errors: `STATUS_CHANGE_NOT_ALLOWED`, `INSUFFICIENT_CAMPAIGN_GROUP_BUDGET`,
`ONLY_DRAFT_CAMPAIGNS_ALLOWED_IN_DRAFT_CAMPAIGN_GROUPS`; creatives: `TRANSITION_NOT_ALLOWED`, `CANNOT_UPDATE_CANCELED_CREATIVE`. So the campaign group is made
`ACTIVE` before its LinkedIn campaigns. The group page's samples leave the header `X-RestLi-Method` out; the page of
methods says it "must" be there.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11 (also the pages of campaign groups and creatives)
read: 2026-12-22
confirmed: yes

### setBudget

`POST https://api.linkedin.com/rest/adAccounts/510000001/adCampaigns/140000001`, `X-RestLi-Method: PARTIAL_UPDATE`.

```json
{ "patch": { "$set": { "dailyBudget": { "amount": "30.00", "currencyCode": "USD" } } } }
```

Answer 204. Errors: `FIELD_VALUE_TOO_LOW` (the smallest budget depends on the audience), `CURRENCY_MISMATCH`,
`CONDITIONAL_VALUE_TOO_LOW`.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11
read: 2026-12-22
confirmed: yes

### setEndDay

One LinkedIn campaign: `POST https://api.linkedin.com/rest/adAccounts/510000001/adCampaigns/140000001`, `X-RestLi-Method: PARTIAL_UPDATE`:

```json
{ "patch": { "runSchedule": { "$set": { "end": 1799625600000 } } } }
```

Several: `POST https://api.linkedin.com/rest/adAccounts/510000001/adCampaigns?ids=List(140000001,140000002)`,
`X-RestLi-Method: BATCH_PARTIAL_UPDATE`:

```json
{ "entities": {
    "140000001": { "patch": { "runSchedule": { "$set": { "end": 1799625600000 } } } },
    "140000002": { "patch": { "runSchedule": { "$set": { "end": 1799625600000 } } } } } }
```

One answers 204. Several answer with a result for each id, here one good and one refused:

```json
{ "results": { "140000001": { "status": 204 } },
  "errors": { "140000002": { "status": 400, "serviceErrorCode": 10007, "code": "DATE_IMMUTABLE_WHEN_PASSED",
    "message": "/Campaign/runSchedule/end can't be updated when it has already passed" } } }
```

When all succeed, `errors` is `{}` in the same kind of answer for conversions; take a missing one too. Errors: `START_DATE_AFTER_END_DATE`, `DATE_TOO_EARLY`,
`DATE_IMMUTABLE_WHEN_PASSED`. All ids belong to one account.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11 (batch answer: https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11)
read: 2026-12-22
confirmed: no, the nested patch for `runSchedule` and the HTTP status of the batch answer (question 7, question 8)

### setBid

`POST https://api.linkedin.com/rest/adAccounts/510000001/adCampaigns/140000001`, `X-RestLi-Method: PARTIAL_UPDATE`.

```json
{ "patch": { "$set": { "optimizationTargetType": "NONE", "costType": "CPC", "unitCost": { "amount": "4.50", "currencyCode": "USD" } } } }
```

Answer 204. The page: "We recommend updating both unitCost and optimizationTargetType when switching"; a wrong `unitCost` "can lead to
unexpected expenses"; with a manual, target or cap bid of 0 "the campaign does not deliver". A combination the objective
does not allow is 400 `INVALID_CAMPAIGN_CONFIGURATION`. Allowed combinations: `createAdGroup`.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11
read: 2026-12-22
confirmed: no, the text says bids are changed this way, but the sample shows budgets only; a change of `costType` is not shown

### uploadImage

`PUT` of the raw bytes to the `uploadUrl` that `startImageUpload` gave, unchanged, with `Authorization: Bearer <token>` ("The upload call
requires a valid OAuth token"). No version and no Rest.li header. `Content-Type` is not named; the image's type is sent.

`PUT https://www.linkedin.com/dms-uploads/C4E10AQExampleImage/uploaded-image/0?ca=vector_ads&cn=uploads&sync=0&v=beta&ut=example`

Answer: 201, `content-length: 0`, no id. Files: JPG, PNG or GIF under 36,152,320 pixels. No limit in bytes is named. The page's
error table: 400 `INVALID_REQUEST`, 401 `UNAUTHORIZED`, 403 `FORBIDDEN`, 404 `NOT_FOUND`, 409 `CONFLICT`, 413 `REQUEST_ENTITY_TOO_LARGE`,
415 `UNSUPPORTED_MEDIA_TYPE`, 422 `UNPROCESSABLE_ENTITY`, 429 `TOO_MANY_REQUESTS`, 500, 503; no body is shown. The image can
still be `PROCESSING` after the answer (states: `WAITING_UPLOAD`, `PROCESSING`, `PROCESSING_FAILED`, `AVAILABLE`).
The sample for images sends `Authorization` as its only header; `application/octet-stream` is shown for videos only.

page: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/vector-asset-api?view=li-lms-2026-11 (linked from https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11)
read: 2026-12-22
confirmed: no, `Content-Type` is not shown for images, and no sentence promises that the path of `uploadUrl` holds the image's id (question 12)

### startImageUpload

`POST https://api.linkedin.com/rest/images?action=initializeUpload`. Common headers with `Content-Type`.

```json
{ "initializeUploadRequest": { "owner": "urn:li:organization:2414183",
    "mediaLibraryMetadata": { "associatedAccount": "urn:li:sponsoredAccount:510000001", "assetName": "roof.jpg" } } }
```

```json
{ "value": { "uploadUrlExpiresAt": 1798765200000, "image": "urn:li:image:C4E10AQExampleImage",
    "uploadUrl": "https://www.linkedin.com/dms-uploads/C4E10AQExampleImage/uploaded-image/0?ca=vector_ads&cn=uploads&sync=0&v=beta&ut=example" } }
```

`associatedAccount` and `assetName` are required inside `mediaLibraryMetadata`. Success 200. 403 with `{ "message": "Accessing this image resource is
forbidden. …", "status": 403 }`. The member needs the administrator or the sponsored content role on the page.

page: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11
read: 2026-12-22
confirmed: yes

### listLeadForms

`GET https://api.linkedin.com/rest/leadForms?q=owner&owner=(sponsoredAccount:urn%3Ali%3AsponsoredAccount%3A510000001)&count=100&start=0`.
Common headers.

```json
{ "elements": [ { "id": 6755260984438374400, "versionId": 1, "name": "Quote [gh78]", "state": "PUBLISHED",
    "owner": { "sponsoredAccount": "urn:li:sponsoredAccount:510000001" }, "creationLocale": { "country": "US", "language": "en" },
    "reviewInfo": { "reviewStatus": "APPROVED" }, "hiddenFields": [], "content": { "questions": [ { "questionId": 10548, "name": "firstName",
      "question": { "localized": { "en_US": "First name" } }, "predefinedField": "FIRST_NAME", "responseRequired": true,
      "questionDetails": { "textQuestionDetails": { "maxResponseLength": 300 } } } ] } } ],
  "paging": { "start": 0, "count": 100, "links": [] } }
```

`id` is a JSON number above the safe range. `state`: `DRAFT`, `PUBLISHED`, `ARCHIVED`. `reviewInfo` can be missing. Success 200; 401
"Member is not authorized to fetch LeadGenForms under a SponsoredAccount/Organization" and 403 mean no right. The greatest `count` is not
named.

page: https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync?view=li-lms-2026-11 (fields: https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/lead-sync-schema?view=li-lms-2026-11)
read: 2026-12-22
confirmed: yes

### createLeadForm

`POST https://api.linkedin.com/rest/leadForms`. Common headers with `Content-Type`.

```json
{ "owner": { "sponsoredAccount": "urn:li:sponsoredAccount:510000001" }, "name": "Quote [gh78]", "state": "PUBLISHED",
  "creationLocale": { "country": "US", "language": "en" }, "hiddenFields": [],
  "content": {
    "headline": { "localized": { "en_US": "Get a free quote" } }, "description": { "localized": { "en_US": "We call you back within a day." } },
    "questions": [
      { "name": "first_name", "question": { "localized": { "en_US": "First name" } }, "predefinedField": "FIRST_NAME", "questionDetails": { "textQuestionDetails": {} } },
      { "name": "message", "question": { "localized": { "en_US": "Message" } }, "questionDetails": { "textQuestionDetails": { "maxResponseLength": 300 } } } ],
    "legalInfo": { "privacyPolicyUrl": "https://example.com/privacy" },
    "postSubmissionInfo": { "message": { "localized": { "en_US": "Thank you. We will be in touch." } },
      "callToAction": { "callToActionLabel": "VISIT_COMPANY_WEBSITE", "callToActionTarget": { "landingPageUrl": "https://example.com/thanks" } } } } }
```

- Required on writing: `creationLocale`, `owner`, `name`, `content`, `hiddenFields` (may be empty), `content.headline`, `content.questions` (at least one),
  `content.legalInfo`; in a question `name`, `question`, `questionDetails`; when `postSubmissionInfo` is sent, its `message` and `callToAction`.
- An English form can be used with every campaign; another language only with campaigns in that language.
- `responseRequired` and `responseEditable` are true when left out. `label` on a question or consent is optional and unique in the form.

Answer: 201, the id in `x-restli-id`. Errors: 400 "Failed to generate Lead Form identifier." (wrong body); 401 "Member is not authorized to create
LeadGenForm"; 409 "The Lead Form has duplicate {field}." (two equal questions or labels in this form, not an equal form).

page: https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync?view=li-lms-2026-11 (fields: https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/lead-sync-schema?view=li-lms-2026-11)
read: 2026-12-22
confirmed: no, whether `state` may be `PUBLISHED` on creation: the sample sends `DRAFT` (question 2)

### listLeads

`GET https://api.linkedin.com/rest/leadFormResponses?q=owner&owner=(sponsoredAccount:urn%3Ali%3AsponsoredAccount%3A510000001)&leadType=(leadType:SPONSORED)&submittedAtTimeRange=(start:1797724800000,end:1797847200000)&count=100&start=0`

Common headers. `limitedToTestLeads` is false by default and then gives real **and** test leads. A filter by form needs form and version
(`versionedLeadGenFormUrn`).

```json
{ "elements": [ { "id": "aaaabbbb-0000-cccc-1111-dddd2222eeee-5", "leadType": "SPONSORED", "testLead": false, "submittedAt": 1797760800000,
    "owner": { "sponsoredAccount": "urn:li:sponsoredAccount:510000001" }, "submitter": "urn:li:person:aBcD_12",
    "versionedLeadGenFormUrn": "urn:li:versionedLeadGenForm:(urn:li:leadGenForm:6755260984438374400,1)",
    "leadMetadata": { "sponsoredLeadMetadata": { "campaign": "urn:li:sponsoredCampaign:140000001" } },
    "associatedEntity": { "associatedCreative": "urn:li:sponsoredCreative:120000001" },
    "formResponse": { "answers": [
        { "questionId": 10548, "answerDetails": { "textQuestionAnswer": { "answer": "Pat" } } },
        { "questionId": 10549, "answerDetails": { "multipleChoiceAnswer": { "options": [1, 3] } } } ],
      "consentResponses": [ { "consentId": 4, "accepted": true } ] } } ],
  "paging": { "start": 0, "count": 100, "total": 1, "links": [] } }
```

- `leadMetadata`, `associatedEntity` and `submitter` can be missing (test leads, guests).
- The schema page gives each answer also a `name` (the question's name) and calls the union `accepted`; the samples have no
  `name` and call it `answerDetails`. Read `answerDetails`, and `name` when it comes: with the names our form
  gave (`first_name`, `email` …) the words are known without a second request; without it `question_<id>`.
- In the notification the creative is `associatedEntity.sponsoredCreative`, here `associatedEntity.associatedCreative`.

Success 200. 401 "The member doesn't have lead access permission." is no right, not a bad token. 403 when the member lacks a role on the account
**or on the page**. Needs `r_marketing_leadgen_automation`, a product to ask for separately.

page: https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync?view=li-lms-2026-11 (fields: https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/lead-sync-schema?view=li-lms-2026-11)
read: 2026-12-22
confirmed: no, `start` and `count` are not in the parameter table (the sample's `paging` implies them), and `(start:…,end:…)` for `submittedAtTimeRange` is shown only for another endpoint

### listConversions

`GET https://api.linkedin.com/rest/conversions?q=account&account=urn%3Ali%3AsponsoredAccount%3A510000001`. Common headers.

```json
{ "elements": [ { "id": 104012, "name": "Qualified [ij90]", "type": "QUALIFIED_LEAD", "enabled": true, "conversionMethod": "CONVERSIONS_API",
    "account": "urn:li:sponsoredAccount:510000001", "ownershipType": "OWNED", "attributionType": "LAST_TOUCH_BY_CAMPAIGN",
    "postClickAttributionWindowSize": 90, "viewThroughAttributionWindowSize": 30 } ] }
```

The page: keep rules with `conversionMethod` `CONVERSIONS_API` **and** `enabled` true. Events to a disabled rule are refused with 400, so a disabled
rule must not be offered. `conversionMethod` is missing on rules of the website tag. No paging is described and the sample has none: one
request, `nextCursor` null. Success 200.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api?view=li-lms-2026-11
read: 2026-12-22
confirmed: yes

### createConversion

`POST https://api.linkedin.com/rest/conversions?autoAssociationType=ALL_CAMPAIGNS`. Common headers with `Content-Type`.

```json
{ "name": "Qualified [ij90]", "account": "urn:li:sponsoredAccount:510000001", "conversionMethod": "CONVERSIONS_API", "type": "QUALIFIED_LEAD",
  "postClickAttributionWindowSize": 90, "viewThroughAttributionWindowSize": 30, "attributionType": "LAST_TOUCH_BY_CAMPAIGN" }
```

Windows in days: 1, 7, 30, 90; for `QUALIFIED_LEAD`, `PURCHASE` and some more also 180 and 365. Left out they are 30 and 7. `enabled` is true by default.
`ALL_CAMPAIGNS` ties the rule to at most 200 existing LinkedIn campaigns in status `ACTIVE`, `PAUSED` or `DRAFT`. Answer: 201; the id is in the body's `id` and
in `x-restli-id`. 400 when a value is refused ("365 is not an available post-click window selection. Available: [1, 7, 28, 30, 90]"). Needs
`rw_conversions` and `r_ads`, and a role above viewer.
The schema page has a note under its table for `OBJECTIVE_BASED`: `QUALIFIED_LEAD` is tied "only with eligible LEAD_GENERATION or WEBSITE_CONVERSION
campaigns that use the MAX_QUALIFIED_LEAD optimization target". It does not say whether that also limits `ALL_CAMPAIGNS`. Our LinkedIn
campaigns use `MAX_LEAD`, so results of this type may be accepted and not counted.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api?view=li-lms-2026-11 (fields: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api-schema?view=li-lms-2026-11)
read: 2026-12-22
confirmed: yes

### sendResults

`POST https://api.linkedin.com/rest/conversionEvents`, `X-RestLi-Method: BATCH_CREATE`. Common headers with `Content-Type`.

```json
{ "elements": [ { "conversion": "urn:lla:llaPartnerConversion:104012", "conversionHappenedAt": 1797760800000, "eventId": "res_01",
    "conversionValue": { "currencyCode": "USD", "amount": "50.00" },
    "user": { "userIds": [
        { "idType": "SHA256_EMAIL", "idValue": "<64 hexadecimal characters>" },
        { "idType": "SHA256_PHONE", "idValue": "e323ec626319ca94ee8bff2e4c87cf613be6ea19919ed1364124e16807ab3176" },
        { "idType": "LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID", "idValue": "df5gf5-gh6t7" } ],
      "lead": "urn:li:leadGenFormResponse:aaaabbbb-0000-cccc-1111-dddd2222eeee-5" } } ] }
```

- `userIds` must always be there; with only `lead` it is `[]` (else 422).
- `SHA256_EMAIL`: lower case, no white space, SHA-256, hexadecimal. `SHA256_PHONE` (from 202611): the digits of the E.164 number without `+`, SHA-256,
  hexadecimal; the value above is the page's for `16505551212`.
- `lead` is the URN; the id is the `id` of `listLeads`.
- `conversionValue` and `eventId` are optional. The time is within the past 90 days.

Answer: 201 for the whole batch; the page shows no body. 400 refuses the whole batch, with `batchIndex` in the message:

```json
{ "status": 400, "message": "Validation failed because [{field=Invalid Conversion time, batchIndex=0, type=INVALID_CONVERSION_TIME_FIELD_VALUE, message=Conversion time should be within 90 days.}]" }
```

A message can name several entries. Other errors: `INVALID_USER_IDENTIFICATION_FIELD_VALUE`; 400 when the rule is disabled or deleted; 401
`EMPTY_ACCESS_TOKEN`; 403 `USER_NOT_AUTHORIZED`; 422 for a missing or malformed field (its message has no `batchIndex` in the samples). Limits: 5,000
events a request, 600 requests a minute, 500,000 a day per member token.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api?view=li-lms-2026-11 (fields: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api-schema?view=li-lms-2026-11)
read: 2026-12-22
confirmed: yes

### manager.createAccount

`POST https://api.linkedin.com/rest/adAccounts`. Common headers with `Content-Type`.

```json
{ "name": "Example Roofing [ab12]", "currency": "USD", "type": "BUSINESS", "reference": "urn:li:organization:2414183" }
```

Required: `name` and `type`, only `BUSINESS`. `currency` is `USD` when left out. No field for time zone, country, address, trade or payment. `test: true` makes a
test account, one per app, and cannot be changed later. "The Ad Account ID is returned back in the x-restli-id response header if creation is successful."
Errors: 400 `CURRENCY_NOT_SUPPORTED`, `BLANK_ACCOUNT_NAME`; 403. Development access can create only the one test account; standard access has no limit
(https://learn.microsoft.com/en-us/linkedin/marketing/integrations/marketing-tiers?view=li-lms-2026-11).

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11
read: 2026-12-22
confirmed: no, the status of a single create is not named; the batch sample shows `"status": 201` for each entry, and the other creating endpoints say 201

### manager.findAccounts

The request and answer of `listAccounts`. The marker is compared in `parse`; the page has a search by name but does not say how it matches.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11
read: 2026-12-22
confirmed: yes

### manager.requestIdentity

`PUT https://api.linkedin.com/rest/organizationAcls/(organization:urn%3Ali%3Aorganization%3A2414183,role:DIRECT_SPONSORED_CONTENT_POSTER,roleAssignee:urn%3Ali%3Aperson%3AaBcD_12)`.
Common headers with `Content-Type`; the brackets and commas of the key stay plain, the URNs are encoded (the page says "encoded" for the
organization only; the same kind of key on the conversions page has both URNs encoded).

```json
{ "organization": "urn:li:organization:2414183", "role": "DIRECT_SPONSORED_CONTENT_POSTER", "roleAssignee": "urn:li:person:aBcD_12", "state": "REQUESTED" }
```

All four members are required; only this role and this state are taken, and only for the signed-in member. Answer: 204. Errors: 401 "Malformed
requests" (here the page uses 401 for wrong fields), 403 not allowed, 404 no such role entry. What happens on a second request is not described.

page: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role?view=li-lms-2026-11
read: 2026-12-22
confirmed: yes

### manager.identityState

`GET https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&role=DIRECT_SPONSORED_CONTENT_POSTER&count=500&start=0`. Common headers; the answer is that of
`listIdentities`, with every state when `state` is not asked. States: `APPROVED`, `REQUESTED`, `REJECTED`, `REVOKED`. Success 200. Our reading: the answer
is full when it holds as many elements as `paging.count` says, or has a `links` entry with `rel: "next"` (LinkedIn may allow less than we ask).

page: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role?view=li-lms-2026-11
read: 2026-12-22
confirmed: no, the greatest `count` is not named (500 is a guess of the spec)

### manager.closeAccount

`POST https://api.linkedin.com/rest/adAccounts/510000001`, `X-RestLi-Method: PARTIAL_UPDATE`.

```json
{ "patch": { "$set": { "status": "PENDING_DELETION" } } }
```

Answer 204. "Only the billing admin can delete the Ad Accounts." Errors: 400 `INVALID_STATUS_TRANSITION`; 403.

page: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11
read: 2026-12-22
confirmed: yes

### leadHook

LinkedIn sends a `POST` with a JSON body to our address; the wire answers nothing. Header `X-LI-Signature`: lower-case hexadecimal HMAC-SHA256, key the app's client
secret, message the bytes `hmacsha256=` followed by the raw body as received. The header holds only the hexadecimal digits. Compare in constant time.

```json
{ "type": "LEAD_ACTION", "leadAction": "CREATED", "leadType": "SPONSORED", "occurredAt": 1797760800000,
  "leadGenFormResponse": "urn:li:leadGenFormResponse:aaaabbbb-0000-cccc-1111-dddd2222eeee-5",
  "leadGenForm": "urn:li:versionedLeadGenForm:(urn:li:leadGenForm:6755260984438374400, 1)",
  "owner": { "sponsoredAccount": "urn:li:sponsoredAccount:510000001" },
  "associatedEntity": { "sponsoredCreative": "urn:li:sponsoredCreative:120000001" } }
```

One lead a notification. `leadAction` is `CREATED` or `DELETED`. For leads from ads the owner is always the account; for others an organization. The form's URN can
hold a blank after the comma. The same notification can come twice: the key against repeats is `leadGenFormResponse` with `occurredAt`. Our server answers with
any 2xx. The webhook page speaks of a "Notification ID included in the payload"; the lead payload shows none.

page: https://learn.microsoft.com/en-us/linkedin/shared/api-guide/webhook-validation?view=li-lms-2026-11 (payload: https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/lead-sync-api-migration-guide?view=li-lms-2026-11; https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync?view=li-lms-2026-11)
read: 2026-12-22
confirmed: yes

## Settled questions

"Spec" is `autobuild/SPEC.md`. Where nothing else is said, the spec stands.

1. **`WEBSITE_VISIT` or `WEBSITE_VISITS`: `WEBSITE_VISIT`.** The field table of LinkedIn campaigns and one line of the recent changes write
   `WEBSITE_VISITS`; the campaign groups page, the bid combinations, the objectives page (`objectiveType: WEBSITE_VISIT`) and the pricing sample
   (`objectiveType=WEBSITE_VISIT`, https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing?view=li-lms-2026-11) write the first. As the spec.
2. **A lead form created as `PUBLISHED`: not shown, not forbidden.** The only sample sends `"state": "DRAFT"`. The field table calls `state` read-only and not
   required on writing. The one documented change is "from PUBLISHED to ARCHIVED"; no page describes publishing a draft, or says that
   a second request is needed. `PUBLISHED` "has gone through processing (e.g. manual review) and is ready to be used". **Decision:** the spec stands, send
   `PUBLISHED`, `confirmed: false`: a refusal is a 4xx and creates nothing, while a draft would be a form nobody can publish through the contract. If the
   live check refuses it, `DRAFT` and a second request (a gap in the contract) are the way back. `parse` promises only the id;
   `listLeadForms` shows the state LinkedIn gave.
3. **`distribution` in the post of `createInline`: send it.** The post schema: "create-only required"; the three `createInline` samples leave it out. The words of
   `feedDistribution` are `NONE` ("Do not distribute within LinkedIn via feed") and `MAIN_FEED`. The posts page (https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11): a dark post is
   made by "feedDistribution as NONE". The creatives page refuses other values: "UGC content should set NONE feed distribution for dark post".
   **Decision:** `"distribution": { "feedDistribution": "NONE", "thirdPartyDistributionChannels": [] }`, as in the image ads sample
   (https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/image-ads-integrations?view=li-lms-2026-11).
4. **URN form of each facet** (key `urn:li:adTargetingFacet:<name>`), from
   https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/targeting-criteria-facet-urns?view=li-lms-2026-11:

   | Facet | Value | Note |
   | --- | --- | --- |
   | `locations` | `urn:li:geo:103644278` | The only form to send, and what `findTargets` gives. The facet page still lists `urn:li:countryGroup:NA`, `urn:li:country:us`, `urn:li:state:(urn:li:country:us,CA)`, `urn:li:region:84`, but the recent changes (August 2026) say: "Requests to create campaigns using legacy geo will result in a 400 error with the INVALID_VALUE_FOR_FIELD code", from 31 August 2026. **Decision:** any other form is a `TypeError` |
   | `interfaceLocales` | `urn:li:locale:en_US` | Include only |
   | `ageRanges` | `urn:li:ageRange:(18,24)`, `(25,34)`, `(35,54)`, `(55,2147483647)` | Include only. The page writes the last with a blank after the comma; the firm sizes with the same number have none, so none is sent |
   | `genders` | `urn:li:gender:FEMALE`, `urn:li:gender:MALE` | Include only |
   | `interests` | `urn:li:interest:689290` | |
   | `industries` | `urn:li:industry:9` | |
   | `jobFunctions` | `urn:li:function:22` | Not `jobFunction` |
   | `seniorities` | `urn:li:seniority:7` | |
   | `staffCountRanges` | `urn:li:staffCountRange:(1,1)`, `(2,10)`, `(11,50)`, `(51,200)`, `(201,500)`, `(501,1000)`, `(1001,5000)`, `(5001,10000)`, `(10001,2147483647)` | |
   | `audienceMatchingSegments` | `urn:li:adSegment:10001` | Website and engagement audiences belong to the facet `dynamicSegments` with the same URN form |

   The structure is `include.and[]` with one `or` object each, and `exclude.or`; `include` cannot be empty; at least 300 members must remain
   (https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/targeting-criteria?view=li-lms-2026-11).
5. **Order of the finders: yes, by id.** Accounts, campaign groups, LinkedIn campaigns and creatives take `sortOrder=ASCENDING` (default) or `DESCENDING`; "Sorting will
   only be supported by ID". `DESCENDING` is newest first.
6. **`BATCH_PARTIAL_UPDATE` for LinkedIn campaigns.** Their own page lists only batch create and batch get. The error page shows two answers of
   "batch operation BATCH_PARTIAL_UPDATE" for them, and the campaign groups page the request: `POST …/adCampaigns?ids=List(1,2)` with
   `{ "entities": { "1": { "patch": … } } }`, bare numbers as keys. The answer has `results` (`{ "1": { "status": 204 } }`) and `errors` (the full error form for each id).
7. **HTTP status of that batch answer.** Not named for LinkedIn campaigns. The groups page says "a successful response returns a 204 code" for its batch, which can hold no
   results; for another batch the page of conversion tracking
   (https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversion-tracking?view=li-lms-2026-11) shows `HTTP/1.1 200 OK` with the same `results`. **Decision:** read a 200 by its
   entries. A 204 is LinkedIn's documented full success for the sibling, without entries: the fixture for it is `confirmed: false`, and the spec's
   rule stands that every id needs its success, so a 204 to a batch is not `ok` before the live check has shown it.
8. **Nested patch of `runSchedule`: not shown, but the form is, on the same endpoint.** The page of LinkedIn campaigns patches another member that way:
   `"patch": { "offsitePreferences": { "$set": { "publisherRestrictionFiles": … } } }`; the images page does it with `mediaLibraryMetadata`. The
   only sample with `runSchedule` sets it whole, to start a `COMPLETED` LinkedIn campaign again: "You must also pass in start, which is an immutable
   field", and `status` `ACTIVE` goes with it. As the spec: nested, `confirmed: false`. No page shows that a new end alone restarts a completed one.
9. **`CAP_COST_AND_MAXIMIZE_LEADS`.** The LinkedIn campaigns page: cost type `CPM`, "keeping average cost per lead under the advertiser-specified cost cap", `unitCost` is
   the cap, and with 0 "the campaign does not deliver". The page of combinations leaves it out for `LEAD_GENERATION` (it lists `NONE`, `ENHANCED_CONVERSION`, `MAX_LEAD`,
   `MAX_QUALIFIED_LEAD`), and so does the objectives page. As the spec, `confirmed: false`; a refusal is a 400 (likely
   `INVALID_CAMPAIGN_CONFIGURATION`) and creates nothing.
10. **The 31 currencies** (https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/supported-currencies?view=li-lms-2026-11): AED ARS AUD BRL CAD CHF CLP CNY COP DKK EGP EUR GBP HKD IDR
    INR JPY KRW MXN MYR NOK NZD PEN PLN SAR SEK SGD THB TRY USD ZAR. An account in BRL is billed in USD.
11. **Locales** (https://learn.microsoft.com/en-us/linkedin/shared/references/reference-tables/language-codes?view=li-lms-2026-11, linked from the LinkedIn campaigns page as "supported locales"; 25, last changed
    in 2023): en_US ar_AE zh_CN zh_TW cs_CZ da_DK in_ID ms_MY nl_NL fr_FR fi_FI de_DE it_IT ja_JP ko_KR no_NO pl_PL pt_BR ro_RO ru_RU es_ES
    sv_SE th_TH tl_PH tr_TR. For our BCP 47 words: `id` is `in_ID`; `no`, `nb` and `nn` are `no_NO`; `fil` and `tl` are `tl_PH`; `zh` and `zh-Hans` are
    `zh_CN`; `zh-Hant` is `zh_TW`; `ar` is `ar_AE`; `pt` is `pt_BR`. The rest is the language and its region. No page lists the values of `interfaceLocales`
    apart from the finder itself (`q=adTargetingFacet`, facet `interfaceLocales`).
12. **The image's id.** In the answer of `initializeUpload` it is `value.image` (`urn:li:image:<id>`). In `uploadUrl` it is the path's segment after `/dms-uploads/`; both samples of
    the images page have the same id in both places, but no sentence promises it. As the spec. Its form is letters, digits, `_` and `-`.
13. **Question fields of a lead form.** Predefined words: `FIRST_NAME`, `LAST_NAME`, `EMAIL`, `PHONE_NUMBER` (not `PHONE`), `ZIP_CODE` (not `POSTAL_CODE`), `CITY`; also `STATE`, `COUNTRY`,
    `JOB_TITLE`, `WORK_EMAIL`, `WORK_PHONE_NUMBER` and others. A free question has no `predefinedField`; every question has `questionDetails.textQuestionDetails` (may be
    `{}`). An answer is 1 to 300 characters. The older sample under "Custom Text Questions" (`typeSpecificQuestionDetails`) is the old API's shape: the migration page
    says it was "renamed to questionDetails". **The spec does not name `postSubmissionInfo.message`, but it is required** when
    `postSubmissionInfo` is sent: a fixed English text goes to `src/vendor/form-labels.json`.
14. **URN of a form.** `urn:li:adForm:<id>` in `leadgenCallToAction.destination` (type `AdFormUrn`, sample on the event ads page of 202611). `urn:li:leadGenForm:<id>` inside
    `urn:li:versionedLeadGenForm:(…,<version>)` in leads and notifications. The migration page: `id` "is still the unique identifier of the form", so
    the number is the same.
15. **Older organization URN in page roles: not seen.** The page shows only `urn:li:organization:<id>` (and `urn:li:organizationBrand:<id>` for a brand page). The older form
    `urn:li:company:<id>` stands on the pages of LinkedIn campaigns (facet `employers`) and images (`owner`), and the campaign groups page says both "are
    interchangeable representations of the same entity". As the spec: read both, send the new one.
16. **Numbers above the safe integer** (9007199254740991): the form's `id` (`6755260984438374400`, a JSON number). Share and post ids are as large but stand in
    text as URNs. Accounts, groups, LinkedIn campaigns, conversions, times and `questionId` are small in every sample, but all typed `long`.
17. **A draft campaign holds only draft ad groups: the spec's request is impossible.** The error page of `adCampaigns`: `ONLY_DRAFT_CAMPAIGNS_ALLOWED_IN_DRAFT_CAMPAIGN_GROUPS`, 400,
    "Only draft campaigns are allowed in draft campaign groups". The spec creates the campaign as `DRAFT` and leaves open whether an active ad group is
    accepted in it; brief TADLS07b sends `PAUSED` for `paused`, which LinkedIn refuses there. **Decision for `createAdGroup`:** `paused` is sent as
    `DRAFT` (read back as `paused`, cannot spend, accepted in a draft and in an active group); `active` is sent as `ACTIVE` and works only after the
    campaign itself was made `ACTIVE`. To start: `setStatus` for the campaign, then for each ad group, then the ads. `setStatus`
    `paused` on an ad group inside a draft campaign is refused with 400 and changes nothing: it already does not run. `WIRE_NOTES` of
    `createCampaign`, `createAdGroup` and `setStatus` say this; TADK and TADL2 must know the order.
18. **Typeahead does not exist for three facets.** Table under `findTargets`. The spec asks `q=typeahead` whenever there is a query, which LinkedIn does not support for
    `jobFunctions`, `seniorities` and `staffCountRanges`. **Decision:** these three always use `q=adTargetingFacet`, and `parse` keeps the names that hold the
    query (without case). For `locations` with an empty query and for `audienceMatchingSegments` no finder exists: the
    spec's request is built and LinkedIn's refusal is an error; `WIRE_NOTES.findTargets` says so. Audiences are listed by another API (ad segments), out of scope.
19. **The member's id**: letters, digits, `-` and `_`, also at the start (`-f_Ut43FoQ`, `_mVMF2Kp8p`, `fGcyYDdglZ`), as `urn:li:person:<id>`. The spec's form
    `^[A-Za-z0-9_-]{1,64}$` covers it. It differs from app to app ("for your developer app").
    Pages: https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/urns?view=li-lms-2026-11 and
    https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-account-users?view=li-lms-2026-11.
20. **Words of statuses and hold reasons.**
    - Accounts: under `listAccounts`. LinkedIn campaigns: under `createAdGroup`.
    - `intendedStatus` of creatives: `ACTIVE`, `PAUSED`, `DRAFT`, `ARCHIVED`, `CANCELED`, `PENDING_DELETION`, `REMOVED`.
    - Campaign groups: `ACTIVE`, `ARCHIVED`, `CANCELLED`, `DRAFT`, `PAUSED`, `PENDING_DELETION`, `REMOVED`. **The field table writes `CANCELLED` with two L, the search `CANCELED`.** Read both as
      `removed`; by the spec's rule for unknown words the first would become `active`.
    - `servingStatuses` of groups: `RUNNABLE`, `STOPPED`, `BILLING_HOLD`, `ACCOUNT_TOTAL_BUDGET_HOLD`, `ACCOUNT_END_DATE_HOLD`, `CAMPAIGN_GROUP_TOTAL_BUDGET_HOLD`,
      `CAMPAIGN_GROUP_START_DATE_HOLD`, `CAMPAIGN_GROUP_END_DATE_HOLD`.
    - `servingStatuses` of LinkedIn campaigns: `RUNNABLE`, `STOPPED`, `ACCOUNT_TOTAL_BUDGET_HOLD`, `ACCOUNT_END_DATE_HOLD`, `ACCOUNT_SERVING_HOLD`, `CAMPAIGN_START_DATE_HOLD`,
      `CAMPAIGN_END_DATE_HOLD`, `CAMPAIGN_TOTAL_BUDGET_HOLD`, `CAMPAIGN_AUDIENCE_COUNT_HOLD`, `CAMPAIGN_GROUP_START_DATE_HOLD`, `CAMPAIGN_GROUP_END_DATE_HOLD`,
      `CAMPAIGN_GROUP_TOTAL_BUDGET_HOLD`, `CAMPAIGN_GROUP_STATUS_HOLD`.
    - `servingHoldReasons` of creatives: `STOPPED`, `UNDER_REVIEW`, `REJECTED`, `FORM_HOLD`, `PROCESSING`, `PROCESSING_FAILED`, `REFERRED_CONTENT_QUALITY_HOLD`,
      `JOB_POSTING_ON_HOLD`, `JOB_POSTING_INVALID`, `CAMPAIGN_STOPPED`, and the campaign, group and account words above.
    - `review.status`: `PENDING`, `APPROVED`, `REJECTED`, `NEEDS_REVIEW`. The page describes `NEEDS_REVIEW` as "rejected by content model or policy checker" or not decided; the spec reads
      it as `pending`, and that stands.
    - `rejectionReasons`: about 70 words such as `NONFUNCTIONAL_SITE`, `LOANS_AND_FINANCIAL_SERVICES`, `DISCRIMINATION`, `UNDISCLOSED`; passed on as they come.
21. **A phone number alone is enough.** The spec (decision 10) leaves it open. The schema page of 202611 lists "A valid userId with idType SHA256_PHONE, starting with the 202611
    version" among the identifiers of which one is needed; only the error's text is older. As the spec sends it.
22. **408 and 412.** The spec makes every other 4xx `invalid` with `not_applied`. The error page lists 408 `TIMEOUT` "Request Timeout"; after a timeout the change may have
    happened. The contract wins over the spec: `not_applied` only "when the platform certainly did nothing". **Decision:** 408 is `transient` with
    `outcome: 'unknown'`; 412 stays `invalid`.
23. **Disabled conversion rules.** The spec filters by method only; the page asks for `enabled` too. Drop rules with `enabled: false`: events to them are refused.

## The challenge of LinkedIn's notifications

Out of scope for this package (https://learn.microsoft.com/en-us/linkedin/shared/api-guide/webhook-validation?view=li-lms-2026-11):

1. When the address is registered, LinkedIn sends `GET <address>?challengeCode=<uuid>` (for parent and child apps also `applicationId`).
2. The answer is 200 within 3 seconds, `Content-Type: application/json`, body `{ "challengeCode": "<the same>", "challengeResponse": "<hex>" }`.
3. `challengeResponse` is the lower-case hexadecimal HMAC-SHA256 of the code alone (no `hmacsha256=` before it), key the app's client secret.
4. It is repeated every 2 hours; after 3 failures in a row the address is blocked, developers get an e-mail, and a new check is started by hand.
5. Only `https`; lead subscriptions are made with `POST /rest/leadNotifications`, and since 16 March 2026 only checked addresses get leads.

## Not confirmed

- `findTargets`: any finder for `audienceMatchingSegments`; `locations` without a query; the greatest number of rows.
- `createCampaign`: the success status and the header `x-restli-id` (201 taken from the sibling page).
- `createAdGroup`: `CAP_COST_AND_MAXIMIZE_LEADS` with `LEAD_GENERATION`; `urn:li:ageRange:(55,2147483647)` without the blank.
- `createAd`: `distribution` and `leadgenCallToAction` together with `createInline`; an ad for a lead form without or with `contentLandingPage`.
- `setStatus`: `PENDING_DELETION` on a draft, or on an ad in a draft LinkedIn campaign (the pages say `DELETE`); it is likely a 400 and leaves a draft that spends nothing.
- `setEndDay`: the nested patch of `runSchedule`; the HTTP status of the batch answer.
- `setBid`: a patch with `costType`.
- `createConversion`: whether `ALL_CAMPAIGNS` ties a `QUALIFIED_LEAD` rule to LinkedIn campaigns without `MAX_QUALIFIED_LEAD`.
- `uploadImage`: `Content-Type`; that the segment after `/dms-uploads/` is always the image's id.
- `createLeadForm`: `state` `PUBLISHED` on creation.
- `listLeads`: `count` and `start`, the greatest `count`, the form of `submittedAtTimeRange`, whether its end is inclusive, `name` in an answer.
- `sendResults`: the body of the 201; an empty `elements` (never sent).
- `manager.createAccount`: the success status of a single create (201 is shown for the entries of a batch).
- `manager.identityState` and `listIdentities`: the greatest `count`.
- `requestIdentity`: the answer to a second request.
- All: `retry-after`; the text of a 429 for a day limit; the text of an error with `BILLING_HOLD`.

Every page named in the sections and in the spec's table answered 200 on 22 December 2026. The pages under `shared/` have no versions: they answer 200 with
the `view` parameter and show their one text. Guessed addresses that answered 404, no source for anything here:
`shared/references/v2/ads/adcampaigns`, `shared/references/v2/ads/adforms`, `shared/references/v2/standardized-data/locales`,
`marketing/integrations/ads/campaign-objectives` (the right one is under `account-structure/`), and under
`marketing/integrations/ads/advertising-targeting/version/`: `lead-gen-ads`, `lead-gen-ads-integrations`, `video-ads-integrations`.
