# Spec of track TADG: the wire package for Google Ads (`@erp/ads-wire-google`)

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Design:
`docs/design/part-41.md`, sections 3 and 3.1 (Google), 4.8, 5 (the wire tracks' outline and TADG's
differences), 9 (KAD14), 11 ("Notes for tracks"), 13.2, 13.3 and **14.1 and 14.2 (the contract; it
wins over this file)**. Step ids `TADGS01` to `TADGS16`. No migration, no online step, no
procedure, no job, no screen. Branch `claude/final-build-tadg`. Needs: `main` only. The chain
rules of this track are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`.

Words:

- *Wire*: a pure package that builds requests and reads answers. It never opens a connection.
- *Gate*: `packages/egress`, the only way out of the server. It puts the secrets in.
- *GAQL*: Google's query language for reading. *Micros*: millionths of a currency unit.
- *Mutate*: Google's word for a request that creates, changes or removes.
- *Asset group*: in a Performance Max campaign, the thing that is ad group and ad in one.
- *Marker*: our 12 characters (a to z, 2 to 7) by which we find our own object again.
- *Side operation*: a `WireOperation` this package exports beside `AdsWire`, never through it.
- *Refusal*: an answer the wire gives by itself, whatever Google says (Q41.606).
- *Link*: a row that ties an asset (a lead form, a phone number) to a campaign or ad group.

## Where the track starts

What `main` has:

- `packages/stock`: the pattern of a pure package (`package.json`, `tsconfig.json`, one entry
  `src/index.ts`, `test/imports.test.ts`), and its lines in `tools/checks/layout.mjs`
  (`expected.packages`) and `.dependency-cruiser.cjs` (`folders`, `allowed`).
- `packages/egress/src/types.ts` and `request.ts`: the gate. Body at most 262,144 bytes, answer
  1 MiB unless asked for more, placeholders `{{secret:<name>}}` in path, query and headers, never
  in the body.
- The catalog of `pnpm-workspace.yaml` with `@noble/hashes` 2.4 and `libphonenumber-js` 1.13.
- `docs/research/advertising-apis-search.md` section 1 and
  `docs/research/advertising-managed-accounts.md` section 1.

What it does not have: `packages/ads-wire-google`, `tools/ads/`, any code that calls Google Ads.

Beside this track run TADK, TADN, TADW, TADH, TADY, TADF, TADB, TADT and TADL. Do not create or
edit `packages/ads`, `packages/ads-signals`, `packages/ads-text`, another `packages/ads-wire-*`,
`packages/egress`, or anything in `packages/server`. No catalog line is needed.

Existing files the track edits, one added line or entry each:

| File | Edit | Others |
| --- | --- | --- |
| `tools/checks/layout.mjs` | `'ads-wire-google'` in `expected.packages` | every new package of parts 40, 41 |
| `.dependency-cruiser.cjs` | `'packages/ads-wire-google'` in `folders`, and with `[]` in `allowed` | the same |
| `pnpm-lock.yaml` | written by `pnpm install` | the same |
| the documents of Q41.627 | added lines | all |

## Vendor facts read for this spec

Read on 21 December 2026. They are a start for TADGS01, not its result. Paths are under
`https://developers.google.com/`. Machine-readable definitions, both reachable without a key:
`https://googleads.googleapis.com/$discovery/rest?version=v26` and
`https://datamanager.googleapis.com/$discovery/rest?version=v1`.

| Fact | Page |
| --- | --- |
| `v26` is current; its end is November 2027, tentative, no day named. `v27` is due in January 2027 | `google-ads/api/docs/sunset-dates` |
| `POST /v26/customers/{id}/googleAds:search`, body `{ query, pageToken? }`. Pages are always 10,000 rows; `pageSize` is refused. `searchStream` has no pages | `google-ads/api/rest/common/search` |
| GAQL: only `AND`; `LIKE` on text fields; `[ ] % _` escaped in square brackets | `google-ads/api/docs/query/grammar` |
| `POST …/googleAds:mutate`: all or nothing unless `partialFailure`; negative ids name objects made in the same request; at most 10,000 operations | `google-ads/api/rest/common/mutate` |
| A search counts as one operation of the day, following pages as none; every changed object counts as one | `google-ads/api/docs/best-practices/quotas` |
| A new campaign is `ENABLED` and a new budget **shared** unless the request says otherwise. The end is `endDateTime`, in the account's time zone | the discovery document |
| Each campaign must declare whether it holds EU political advertising | the same |
| **From January 2027 a language criterion on a search campaign is refused.** Google matches by itself | `google-ads/api/docs/targeting/criteria` |
| Performance Max takes places, ages, languages, gender (as exclusion only) and negative keywords. A radius is not in its list. No place means all regions | `google-ads/api/performance-max/create-campaign-criteria`, `docs/targeting/criteria` |
| An asset group and all its texts and images must be created in one request | `google-ads/api/performance-max/asset-groups` |
| Demand Gen takes places and languages at the campaign only with `upgradedTargeting: false`; true, the default, moves them to the ad group (corrected 22 December 2026) | the discovery document; `google-ads/api/docs/targeting/criteria` |
| Google widens a Demand Gen ad group's audience by itself unless `optimizedTargetingEnabled: false` (read 22 December 2026) | the discovery document; Google Ads Help 10537509 |
| The metrics are `optional` in the proto files, so a zero cost is written; `AccountBudget.amount_served_micros` is not (read 22 December 2026) | `googleapis`, `v26/common/metrics.proto`, `v26/resources/account_budget.proto` |
| `target_cost` is `maximizeConversions.targetCpaMicros` on search and Performance Max, `targetCpa` on Demand Gen | `google-ads/api/docs/campaigns/bidding/strategy-types` |
| `listAccessibleCustomers` gives ids only | `google-ads/api/docs/account-management/listing-accounts` |
| `POST /v26/customers/{manager}:createCustomerClient`: name, currency, time zone; the last two can never change. There is no field for billing. Not at the Explorer level | `google-ads/api/docs/account-management/create-account` |
| Account budgets go through a proposal that Google reviews, need monthly invoicing, and name a billing setup or an account budget. One operation a request | `google-ads/api/docs/billing/account-budgets` |
| `POST https://datamanager.googleapis.com/v1/events:ingest`: at most 2,000 events. **One bad event refuses the whole request.** The same `transactionId` again changes the first result and does not add one | `data-manager/api/devguides/limits`, `/concepts/understand-errors` |
| Data Manager needs its own OAuth scope, `https://www.googleapis.com/auth/datamanager` | the discovery document |
| E-mail and phone rules before hashing, with examples | `data-manager/api/devguides/concepts/formatting` |
| The lead notification carries `google_key` in the body; there is no signature | `google-ads/webhook/docs/implementation` |
| Local Services inside Performance Max is **pay per lead** and needs terms accepted by hand and a linked Business Profile | `google-ads/api/performance-max/pay-per-lead` |

## Requirements

Ids `Q41.601` to `Q41.628` (the chain session's rule: the track's row in design section 5, times
100). They serve the design's Q41.2, Q41.3, Q41.10, Q41.14 and Q41.17.

### Package and contract

- **Q41.601 The vendor's pages first.** `docs/research/advertising-wire-google.md` holds, per
  operation of Q41.603 and per side operation: method and address, fields sent and read, limits,
  error codes, page, date read, and what could not be confirmed. It answers by name these open
  points: whether a second link of the same lead form to one campaign is an error and which;
  whether a radius works on Performance Max; whether setting a campaign's budget to the one it has
  is accepted (Q41.616); which `assetAutomationSettings` each campaign kind takes; whether
  `geoTargetTypeSetting` works on Performance Max and Demand Gen; the field `userInterest` on a
  Demand Gen ad group; whether a removed asset group and its ad can be read. An unreachable page
  stops nothing: the shape is marked unconfirmed.
- **Q41.602 The package.** `packages/ads-wire-google` (`@erp/ads-wire-google`), only entry
  `src/index.ts`, `"sideEffects": false`. Dependencies: `@noble/hashes` (MIT, SHA-256) and
  `libphonenumber-js` (MIT, phone numbers), both `catalog:`. No import of another `@erp` package,
  no Node built-in, no `fetch`, no vendor SDK, no clock (`Date.now`, `new Date()` without a
  value), no random value. `test/imports.test.ts` proves it. The SDK packages of design 13.2 may
  be read for names; nothing is copied. Vendor words the `no-crm-code` check refuses stand in
  `src/vendor/words.json`.
- **Q41.603 The contract.** `src/wire.ts` holds the two code blocks of design 14.1 and 14.2 in that
  order, joined by one blank line, with no added comment, then formatted by the repository's own
  `biome check --write`: the raw blocks do not pass `pnpm lint`. The formatted file has the
  SHA-256 `c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3`; a test checks it.
  `src/index.ts` exports `wire: AdsWire`, all of `wire.ts`, `WIRE_NOTES` as design 14.2 says, `IMAGE_LIMITS`
  (Q41.615), and `googleAds` with the four side operations of Q41.614 and Q41.626.
  - `operations` has exactly: `listAccounts`, `getAccount`, `listObjects`, `getObject`,
    `findByMarker`, `findTargets`, `readFigures`, `readSearchTerms`, `createCampaign`,
    `createAdGroup`, `createAd`, `createKeywords`, `addNegativeKeywords`, `setStatus`, `setBudget`,
    `setEndDay`, `setBid`, `setAccountCap`, `uploadImage`, `listLeadForms`, `createLeadForm`,
    `listLeads`, `listConversions`, `createConversion`, `sendResults`. `manager` has exactly
    `createAccount`, `findAccounts` and `closeAccount`. `leadHook` is set.
  - Constants: `platform: 'google'`, `apiVersion: 'v26'`, `apiVersionSunset: '2027-11-01'` (the
    first possible day; another if Google names one, as section 1 of the research document says), `hosts`: `googleads.googleapis.com`, `datamanager.googleapis.com`;
    `mediaBy: 'bytes'`, `maxResults` as measured (Q41.624).
- **Q41.604 Every request.** Method `POST` with JSON, except the `GET` of
  `customers:listAccessibleCustomers`. Header `Authorization: Bearer {{secret:oauthAccessToken}}`,
  `secrets` is `['oauthAccessToken']`, and no developer token (design A13). Requests to
  `googleads.` carry `login-customer-id` with `ctx.managerId` when it is not null; manager
  operations with `ctx.managerId ?? ctx.accountId`. Requests to `datamanager.` carry none. An
  account id that is not only digits is a `TypeError`. Every other id from an input is checked
  against its form (Q41.605) before it goes into an address, a resource name or a query. A body
  over the gate's limit is a `TypeError`.
- **Q41.605 Ids.** Our ids are opaque to every caller. `src/ids.ts` makes and reads them:

  | Object | Form |
  | --- | --- |
  | campaign | `<campaign>~<its budget>~<S, P, D or O>`: search, Performance Max, Demand Gen, other |
  | ad group, asset group | `<ad group>`, `g<asset group>` |
  | ad, the ad of an asset group | `<ad group>~<ad>`, `g<asset group>~ad` |
  | keyword | `<ad group>~<criterion>` |
  | image, lead form, conversion | the number |
  | target from `findTargets` | the number |

  All operations give and take the same forms, also in figures, search terms and leads. Each query
  therefore also reads the campaign's budget and kind. An id in another form is a `TypeError`.
- **Q41.606 Refusals.** What Google cannot do, or what the wire refuses to be safe, must not throw
  (the contract keeps `TypeError` for broken input). `build` then makes a request that changes
  nothing: a `googleAds:search` for `SELECT customer.id FROM customer LIMIT 1` on the same account.
  `parse` answers the refusal whatever came back, class `invalid`, outcome `not_applied`. `parse`
  works it out from context and input again and never from the answer.
- **Q41.607 Errors.** `src/errors.ts` reads `error.details[].errors[]` of Google Ads, and
  `error.details[]` (`ErrorInfo`, `BadRequest.fieldViolations`) of Data Manager. `code` is the
  deciding error's `<group>.<CODE>` (`quotaError.RESOURCE_EXHAUSTED`); `field` is its field path;
  `retryAfterMs` comes from `quotaErrorDetails.retryDelay` or the header `retry-after`. HTTP status
  first, then the code. The table is data:

  | Class | Codes |
  | --- | --- |
  | `auth` | 401; every `authenticationError` except `CUSTOMER_NOT_FOUND` (`notFound`) |
  | `permission` | every `authorizationError` (`USER_PERMISSION_DENIED`, `CUSTOMER_NOT_ENABLED`, `CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION`, `MISSING_TOS` and others); `resourceAccessDeniedError`; `notAllowlistedError`; `LEAD_FORM_MISSING_AGREEMENT`; `CREATION_DENIED_INELIGIBLE_MCC`; other 403 |
  | `rate` | `RESOURCE_TEMPORARILY_EXHAUSTED`, `EXCESSIVE_SHORT_TERM_QUERY_RESOURCE_CONSUMPTION`; Data Manager 429 whose `quota_limit` names a minute; other 429 |
  | `quota` | `RESOURCE_EXHAUSTED`, `EXCESSIVE_LONG_TERM_QUERY_RESOURCE_CONSUMPTION`, `TOO_MANY_ACCOUNTS`, `ACCOUNT_LIMIT`; Data Manager 429 whose `quota_limit` names a day |
  | `policy` | `policyFindingError`, `policyViolationError`, `CREATION_DENIED_FOR_POLICY_VIOLATION`; the topics stand in the message |
  | `billing` | `billingSetupError`; `accountBudgetProposalError.INVALID_BILLING_SETUP`, `CANCELED_BILLING_SETUP`, `NOT_AUTHORIZED`, `CANNOT_CREATE_BUDGET_THROUGH_API` |
  | `notFound` | `RESOURCE_NOT_FOUND`, `idError.NOT_FOUND`, other 404 |
  | `conflict` | `DUPLICATE_NAME`, `DUPLICATE_CAMPAIGN_NAME`, `DUPLICATE_ADGROUP_NAME`, `RESOURCE_ALREADY_EXISTS`, `CONCURRENT_MODIFICATION`, `PENDING_UPDATE_PROPOSAL_EXISTS` |
  | `invalid` | every other 400 |
  | `transient` | 5xx; `internalError` with any status |
  | `unknown` | no readable error |

  With several errors the first one that is not `invalid` decides class, code, message, field and
  waiting time together; if all are `invalid`, the first. Outcome, lengths and cleaning of
  text follow design 14.1 and 14.2. A token in a message is cut out.
- **Q41.608 `accountOf`.** Google Ads: the number after `/customers/` in the address. Then every
  whole string in the JSON body of the form `customers/<number>/…` must hold the same number, else
  it throws. A landing address or text that contains such words does not count. Data Manager:
  `operatingAccount.accountId` of every destination. `customers:listAccessibleCustomers` gives null
  and is the only one that does. A manager operation gives the manager's id. A body that cannot be
  read, or another host, throws.
- **Q41.609 Money, days, GAQL.** `src/money.ts`: micros = minor × 10^(6 − `currencyDigits`), as
  text, by whole-number arithmetic; back rounded half up; more than 6 digits is a `TypeError`.
  `src/gaql.ts` is the only place that writes values into a query: text is quoted and escaped, for
  `LIKE` also `[ ] % _`; days must be `YYYY-MM-DD`; ids digits only. A start is
  `<startDay> 00:00:00`, an end `<endDay> 23:59:59`, both in the account's time zone.

### Reading

- **Q41.610 Accounts.** `getAccount`: `FROM customer`. `usable` only for status `ENABLED` and no
  manager; `payable` null; `cap` null (Q41.626). `listAccounts` works in turns, each one request:
  with `cursor` null `listAccessibleCustomers`, which gives **no item** and a `nextCursor`; then
  for each id `FROM customer`, sent with that id as `login-customer-id`; for a manager then `FROM
  customer_client` without managers, whose rows get it as `managerId`. An account that answers with
  class `permission` or `notFound` is left out and the list goes on; other errors are given.
- **Q41.611 Structure.** `listObjects`, `getObject`, `findByMarker` by `campaign`, `ad_group`,
  `asset_group`, `ad_group_ad` and `keyword_view`.
  - All campaign kinds are read, also those we never make: the guard must see all spending. A
    foreign kind is `O`.
  - Pages: `ORDER BY` the object's own id, `LIMIT 500`, the next page by `id >` the last one, so an
    answer stays under 1 MiB. Keywords use Google's page token and `maxResponseBytes` 8,388,608,
    because their ids are unique only inside an ad group. `parentId` null means the whole account;
    ad groups and ads then read the asset groups in a second turn of the cursor. The cursor is
    opaque; a foreign text is a `TypeError`.
  - `listObjects` leaves removed objects out; `getObject` and `findByMarker` give them as
    `removed`. `getObject` finds a campaign by its number alone and gives the id as it is now; an
    empty answer is null.
  - Status `ENABLED` and anything unknown `active`, `PAUSED` `paused`, `REMOVED` `removed`. Review
    of an ad: `DISAPPROVED` `rejected`; `APPROVED_LIMITED` and `AREA_OF_INTEREST_ONLY` `limited`;
    `APPROVED` `approved`; `REVIEW_IN_PROGRESS` without one of these `pending`; else `unknown`.
    `reviewReasons` are the policy topics. Asset groups use `primaryStatus` and its reasons.
  - `dailyMinor` from a budget of period `DAILY`, `lifetimeMinor` from `totalAmountMicros`, on the
    campaign only. `sharedBudgetId` when the budget is `explicitlyShared` or used by more than one
    campaign. `finalUrl` is the first address with the suffix put back on.
  - `findByMarker`: campaigns, ad groups and asset groups by name; ads, and an asset group
    asked for as an ad, by `final_url_suffix` (design 14.2), because the name holds only the group's
    marker. A marker in another form is a `TypeError`.
- **Q41.612 `findTargets`.** `place`: `geo_target_constant` by name, `country` when given, only
  `ENABLED`, at most 25, label from the canonical name. `interest`: `user_interest` by name, at
  most 25. Both under the account's own address, so `accountOf` names it. Other facets: refusal
  `not_supported`.

### Creating and changing

- **Q41.613 `createCampaign`.** One `googleAds:mutate`, all or nothing, in this order: budget,
  campaign, criteria.
  - Budget: own name with the marker, `amountMicros`, `period: 'DAILY'`, `deliveryMethod:
    'STANDARD'`, `explicitlyShared: false`. `dailyMinor` null is a `TypeError`.
  - Campaign: `status: 'PAUSED'`; both dates; the kind; `containsEuPoliticalAdvertising` with the
    value "does not contain"; `geoTargetTypeSetting` with people **in** the place (`PRESENCE`);
    Google's own texts, videos and page choice switched off for every setting the kind takes
    (`assetAutomationSettings`, `aiMaxSetting`), because they would show words our text check never
    saw. Search: only Google's own search pages. Performance Max: `brandGuidelinesEnabled: false`.
    Demand Gen: `upgradedTargeting: false`, always sent, so that places and languages hold on the
    campaign. `paymentMode` is never sent (design 4.2).
  - Bid: `max_clicks` is `targetSpend` with `maxClickMinor` as ceiling; `max_conversions` is
    `maximizeConversions`; `target_cost` as the facts table says. Refusals `bid_not_supported`:
    `max_clicks` on Performance Max, `maxClickMinor` with any other strategy.
  - Criteria: places, excluded places, languages, ages, gender, negative keywords as phrase match.
    Search campaigns get **no language**. Ages and gender are exclusions of the groups outside, on
    Demand Gen with the ad group. An age limit must fall on Google's steps (from 18, 25, 35, 45,
    55, 65; to 24, 34, 44, 54, 64), else `age_not_supported`; with `ageMin` above 18 people of
    unknown age are excluded too. Languages are looked up in `src/vendor/languages.json` (BCP 47 to
    Google's number, exact, then the base language); unknown: `language_not_supported`.
  - Other refusals: `places_required` when no place is given, because Google would advertise
    worldwide; `radius_not_supported` for a radius on another kind than search, or excluded;
    `target_not_supported` for `targets` on search and Performance Max, and for another facet than
    `interest` on Demand Gen; `local_services_not_supported`; `political_not_supported`;
    `kind_not_supported` for `feed` and `product`; `keyword_not_valid` for a negative keyword over
    80 characters or 10 words.
  - Where Google does not take a limit on a kind, the wire refuses it (`gender_not_supported`,
    `keyword_not_supported` for negative keywords on Demand Gen, or the code above) and never drops it.
  - The answer's `id` is built from the two resource names in the answer; if one is missing the
    answer is `unknown`.
- **Q41.614 Ad groups, ads, asset groups.** `src/create/`:
  - `createAdGroup`: search and Demand Gen, one `googleAds:mutate`, all or nothing. `campaignKind`
    must agree with the campaign's id, else `TypeError`. Its places and languages are not sent:
    they are on the campaign. Demand Gen adds `interest` targets, ages and gender, and always sends
    `optimizedTargetingEnabled: false`, or Google would go beyond them. `dailyMinor`
    must be null, else `TypeError`.
  - `createAd`, search: a responsive search ad, 3 to 15 headlines of 30, 2 to 4 descriptions of 90,
    `paths` up to 2 of 15. Demand Gen: a multi asset ad, 1 to 5 headlines, 1 to 5 descriptions,
    `businessName` of 25, 1 to 5 logos, 1 to 20 images, `adGroupAd.ad.name`. Too few or too many
    parts: refusal `ad_not_complete`. Text length is TADW's check; Google's own answer decides here.
  - Address: parameters that begin with `utm_` go to `final_url_suffix`, the rest to `finalUrls`.
    An address without the ad's marker in them is a `TypeError`.
  - `leadFormId` adds a link to the campaign, `phone` a call asset with a link to the ad group. The
    request then has `partialFailure: true`: a link that is there already is success; when the ad
    was made and a link failed for another reason, the answer is that error with outcome `unknown`,
    so the caller reads back.
  - Side operation `createAssetGroup`, effect `change`:
    `WireOperation<{ group: CreateAdGroupInput; ad: CreateAdInput },`
    `{ adGroupId: string; adId: string }>`.
    One atomic request with asset group, text assets, and links to all texts, images, logos and the
    business name, inside the numbers of Google's page (3 to 15 headlines, 1 to 5 long headlines, 2
    to 5 descriptions with one of at most 60, at least one image 1.91:1 and one 1:1, at least one
    logo). `ad.adGroupId` is not read. The marker of the group is in its name, that of the ad in
    the suffix. A lead form or phone here is refused: `link_separately`.
  - Side operation `linkCampaignAssets`, effect `change`:
    `WireOperation<{ campaignId: string; leadFormId: string | null; phone: string | null },`
    `{ ok: true }>`,
    for Performance Max; a link that is there already is success.
  - `createAdGroup` and `createAd` with `performance_max`: refusal `asset_group_needs_ad`.
- **Q41.615 `uploadImage`.** `assets:mutate` with the bytes in base64, `maxRequestBytes` 6,291,456,
  the only operation that sets it. More than 4,700,000 bytes: refusal `image_too_large`; the limit
  is exported as `IMAGE_LIMITS`. `bytes` null is a `TypeError`.
- **Q41.616 Changes.** Each changes only the named fields (`updateMask`).
  - `setStatus`: `ENABLED`, `PAUSED`, or a `remove` operation, for all four kinds; the ad of an
    asset group changes the asset group. A campaign's budget is not removed with it.
  - `setBudget`: one `googleAds:mutate`, all or nothing, of two operations: the budget's
    `amountMicros`, and the campaign's `campaignBudget` set to that same budget. So a budget that a
    person exchanged can never leave the campaign on another one unseen. `kind: 'ad_group'` is a
    `TypeError`.
    If several campaigns share the budget, it changes for all; the id does not say so, so the caller
    looks at `sharedBudgetId` first.
  - `setEndDay`: `endDateTime` of the campaign. `adGroupIds` is not read.
  - `setBid`: on the campaign, with the rules of Q41.613; the kind comes from the id. For an ad
    group a refusal `not_supported`.
- **Q41.617 Keywords.** `createKeywords`: `adGroupCriteria:mutate`; `addNegativeKeywords`:
  `campaignCriteria:mutate`, phrase match. Both with `partialFailure`, at most 100 (more is a
  `TypeError`), one entry per input in the same order, errors put back by operation index. A text
  over 80 characters or 10 words is not sent and gets `keyword_not_valid`; if none is left the
  request is that of Q41.606. A fault puts the class on the whole answer.

### Figures and leads

- **Q41.618 `readFigures`.** One day per row, both days included, by level: `customer`, `campaign`,
  `ad_group` then `asset_group`, `ad_group_ad` then `asset_group`, `keyword_view`. Only the fields
  needed: cost, impressions, clicks, conversions, value, and the ids. Google's page token is the
  cursor and `maxResponseBytes` is 8,388,608. `leads` is `metrics.conversions` as Google gives it,
  also as a fraction. More than 100 days, or `from` after `to`, is a `TypeError`. Removed objects
  stay in: their spending counts. A row without its cost makes the answer unreadable (class `unknown`);
  it is never read as 0.
- **Q41.619 `readSearchTerms`.** `search_term_view`, added up over the days by term, campaign and ad
  group, with the same paging. Rows of one group on two pages are the caller's to add.
- **Q41.620 Lead forms.** `listLeadForms`: assets of type `LEAD_FORM`. `createLeadForm`:
  `assets:mutate`, fields `FULL_NAME`, `EMAIL`, `PHONE_NUMBER`, `POSTAL_CODE`, `CITY`; `message` is
  refused (`field_not_supported`), because Google has no fixed field for it and the question's text
  is not in the contract. `thankYouUrl` is the asset's address with `VISIT_SITE`. `notify` becomes
  the webhook delivery with its key. **Google requires a business name and a call line that the
  contract lacks:** the business name is `name` without the marker, cut to 25 characters at a word;
  the call line is `headline` cut to 30; the button is `LEARN_MORE`.
- **Q41.621 `listLeads`.** `lead_form_submission_data` from `from` on, by form when given, page
  token, 8,388,608 bytes. `at` is turned into UTC. Google's field names become lower case
  (`full_name`). Ids in the forms of Q41.605, null where Google gives none. `test` is false: test
  leads come only as notifications. At most 60 days back; an older `from` is moved up.
- **Q41.622 `leadHook`.** `verify` reads `google_key` from the JSON body and compares the SHA-256 of
  both values over all bytes, without leaving early; a missing or empty key, or an empty secret, is
  false. `read` gives `[{ routeKind: 'form', routeId, leadIds: [lead_id] }]`, or null when `lead_id`
  or `form_id` is missing. `form_id` is read from the raw text, because it can be larger than a
  JavaScript number holds. A test notification is read the same way. Bodies over 262,144 bytes give
  false and null. Neither throws.

### Results out

- **Q41.623 Conversions.** `listConversions`: actions of type `UPLOAD_CLICKS` that are enabled.
  `createConversion`: `UPLOAD_CLICKS`, category `QUALIFIED_LEAD` or `CONVERTED_LEAD`, one per
  click, window 90 days, value from each result. `primaryForGoal` is true for `qualified` and false
  for `won`, so bidding does not count one person twice.
- **Q41.624 `sendResults`.** `events:ingest` with one destination: `accountType` `GOOGLE_ADS` (`product` is
  deprecated), operating
  account `ctx.accountId`, login account `ctx.managerId ?? ctx.accountId`, `conversionId`;
  `encoding: 'HEX'`.
  - An event: `transactionId` = `key`, time, source `WEB`, value in units of its currency, the first
    present of `gclid`, `gbraid`, `wbraid`, hashed e-mail and phone. `granted` sends both consent
    fields as granted; `unknown` leaves them out and never claims consent.
  - Refused per result, before sending: `not_supported` (`lost`), `too_old` (over 90 days before
    `ctx.now`), `in_future`, `no_match_key`, `click_id_too_long` (over 200), `key_too_long` (over
    100), `currency_not_valid` (not three capital letters). If none is left the request is that of Q41.606, and no personal data leaves.
  - One bad event refuses the request and Google processes nothing. `parse` puts each named
    violation on its result, by the event's index, as `invalid`; every other sent result gets
    `not_processed`, class `rate` (wait and repeat), outcome `not_applied`: send it again without
    the bad one. `transient` would be wrong: the contract ties it to outcome `unknown`.
    Any other error is given on the whole answer. `200` means accepted, not yet counted; this
    stands in `WIRE_NOTES`.
  - At most `maxResults` results; more is a `TypeError`. `maxResults` is the largest multiple of 50 full
    entries that fits the gate's 262,144 bytes, measured by a test (`autobuild/CHAIN_E.md` difference 11);
    the number stands in `WIRE_NOTES` with the test's name.
- **Q41.625 Hashing.** `src/hash.ts`. E-mail: all white space out, lower case; for `gmail.com` and
  `googlemail.com` dots and everything from `+` before the `@` out. Phone: E.164 with
  `libphonenumber-js`. SHA-256, lower-case hex. Google's own examples are fixtures:
  `john.smith@EXAMPLE.COM` begins `8e621e3d0368`, `+18005550199` begins `78724165620b`. An
  unreadable value is left out, never sent plain and never quoted in an error. A test searches every
  built request for the plain values, also URL-encoded and in base64.

### Our manager account

- **Q41.626 Accounts, cap, closing.** `src/manager.ts`, `src/cap.ts`:
  - `createAccount`: `createCustomerClient` with name, currency and time zone. The other fields of
    the input, `trade` and `billingId` among them, are not sent, whatever they hold: Google has no
    field for them here. The answer is the account id. `findAccounts`: `customer_client` below our
    manager, no managers, by name when a marker is given, pages as in Q41.611, closed ones with
    `usable: false`; `payable` null.
  - `closeAccount`: refusal `not_supported`. The state of an account is read-only in the API, and
    ending the link would leave it running with our payment. Closing is staff work.
  - `setAccountCap`: refusal `needs_account_budget`. Google wants the id of an account budget or a
    billing setup, and the contract carries none. The real one is the side operation
    `accountCapFor(ids: { billingSetupId: string; accountBudgetId: string | null })`, which gives a
    `WireOperation<{ moreMinor: number; spentMinor: number }, { ok: true }>`: a proposal
    (`accountBudgetProposals:mutate`, type `UPDATE`, or `CREATE` without a budget) with the limit
    `spentMinor + moreMinor`, without an end. A new budget counts from 0, so without a budget
    `spentMinor` must be 0; otherwise it comes from `readAccountBudget`.
  - Side operation `readAccountBudget`, effect `read`: `WireOperation<Record<string, never>,
    { accountBudgetId: string; billingSetupId: string; limitMinor: number | null; spentMinor:
    number; pending: boolean } | null>`, the approved budget that runs now.
  - `WIRE_NOTES` says for all of these: only with monthly invoicing; Google reviews a proposal,
    usually within an hour; `{ ok: true }` means proposed, not in force. Nothing may rely on it.

### Proof and documents

- **Q41.627 Documents.** `docs/research/advertising-wire-google.md`; `docs/ARCHITECTURE.md` (the
  package, one paragraph); `docs/HOWTO.md` (raising the API version); `docs/BUILD_REPORT.md`;
  `docs/KPI_LOG.md`; `docs/DECISIONS.md` (the choices below that others meet); `THIRD_PARTY.md` if a
  file was copied; `docs/HUMAN_TODO.md` with:
  - `TADG-1`: once TADG2 has built it and Google has approved the project, run
    `node tools/ads/live-google.mjs` (makes a paused campaign, reads it back, removes it, spends
    nothing) and check the shapes marked unconfirmed.
  - `TADG-2`: `v26` ends in November 2027; raise the version before.
  - `TADG-3`: in each account that uses lead forms or results, accept Google's terms for lead forms
    and for customer data once, by hand.
- **Q41.628 Fixtures and conformance.** `test/fixtures/<operation>/{build,answer,error}*.json`: each
  names `page`, `read`, `confirmed`, `note`. They are written before the code by an agent that does
  not write the code. `test/conformance.test.ts` proves for every operation and side operation: the
  three fixtures exist; `build` twice gives the same bytes; hosts, secrets and sizes are in range;
  an operation with `effect: 'read'` never builds a mutate; `accountOf` agrees with the context, and
  throws when one id in the body is exchanged; `parse` survives empty, cut, wrong-typed and binary
  answers without throwing; `WIRE_NOTES` is complete. Field names in the requests exist in a small
  extract of Google's discovery document, `test/fixtures/v26-fields.json` (names only, written by a
  script in `test/`). It prints the KAD14 table. All values are invented: no real account, token,
  address or phone number. No test calls Google.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD14 operations with a build, an answer and an error fixture, each naming page and date | 100 % | `pnpm test packages/ads-wire-google` |
| Plain e-mail or phone in a built request | 0 | the same command |
| K6 bundle | not worse | `pnpm kpi:k6 --gate` |

K1 and K2 do not move: there is no table, procedure or job.

## What changes for people using the app

Nothing. No app imports the package. The "Ready" message carries `Deploy: nothing`. It also carries
the deletion diff reading of `autobuild/CHAIN_C.md` difference 9.

## Frozen clauses changed

None.

## Out of scope

- Sending, pacing, retries, sign-in, token refresh (TADH). Registering the platform, joining ad
  group and ad for Performance Max, `tools/ads/live-google.mjs`, the Business Profile (TADG2).
- **Billing setups**: `src/billing.ts` is TADG2's, only with invoicing (design section 11).
- Local Services, Video, Shopping, app and display campaigns; videos and image parts of search ads;
  audiences and search themes for Performance Max; shared budgets and portfolio strategies.
- Reading later diagnostics of sent results (`requestStatus:retrieve`); TADC may ask for it.
- `searchStream`: pages serve better inside the gate's answer limit.

## Decisions taken by default

- **`wire.ts` is formatted.** The design wants copies byte for byte, and `pnpm lint` refuses the raw
  blocks. Formatting is fixed by the repository, so all copies are still equal (Q41.603).
- **Campaign ids carry budget and kind.** Google changes a budget by the budget's id and a bid by
  the kind, one operation is one request, and the contract passes only the campaign's id. Rejected:
  giving the campaign a new budget at each change, because the day's limit could start again. If a
  person exchanges the budget of a campaign, its id changes; the number before the first `~` stays.
- **Performance Max needs one request for ad group and ad.** Hence `createAssetGroup`. The contract
  stays as it is.
- **`localServices` is refused.** Design section 3 names Local Services, but 4.2 forbids pay per
  lead, and inside Performance Max it is nothing else. TADA must plan `localServices: false`.
- **`maxResults` is measured, not 2,000.** 2,000 events do not fit the gate's 262,144 bytes, and only
  `uploadImage` may ask for more.
- **`setAccountCap` and `closeAccount` stand in the table as required but cannot work** with what
  the contract carries. They exist and refuse (Q41.626).
- **`listAccounts` starts with an empty page.** A caller must follow `nextCursor` even when `items`
  is empty.
- **Figures, keywords, search terms and leads may be up to 8 MiB**, although the design wants lists
  under 1 MiB: Google fixes the page at 10,000 rows, and further pages cost no operation of the day.
- **No language on search campaigns**, no radius outside search, ages only on Google's steps.
- **People in the place, Google's own search pages only, Google's own texts off.** Three constants
  in `src/create/settings.ts`: fewer clicks that a small firm cannot use, and no unchecked words.
- **Lead form texts** that the contract lacks come from `name` and `headline` (Q41.620).
- **A refusal costs one harmless read** instead of a `TypeError`, so a plan Google cannot carry out
  ends as a failed change with a reason and not as a crash.
- **`apiVersionSunset`** is the first day of the month Google names.
- **Google's numbers for languages** are facts, typed as a small table; no file is copied.
- **Requirement ids** 601 to 628 by the chain session's rule.

What other tracks must agree with: TADS treats ids as opaque, reads back after `unknown`, and lets a
binding join the creation of ad group and ad; TADG2 wires `createAssetGroup`, `linkCampaignAssets`
and `accountCapFor`; TADH asks for both OAuth scopes; TADI names a form
`<business name> [<marker>]`, uses no `message` field and expects no lead older than 60 days; TADC
reads `maxResults`; TADM closes accounts by a staff task; TADK and TADA respect the refusals of
Q41.613.

## Screens for later

None.

## Corrected in this run

This copy was corrected on 22 December 2026 after the plan review (`autobuild/PLAN_REVIEW.md`):
the facts on Demand Gen and metrics, Q41.603, Q41.607, Q41.611, Q41.613, Q41.614, Q41.616, Q41.618,
Q41.624, Q41.626. `autobuild/specs/TADG/SPEC.md` keeps the first text. The steps are those of
`autobuild/plan.json` (23); the outline below is where they came from.

## Step outline

Gates follow `autobuild/CHAIN_C.md` difference 8: `pnpm test packages/ads-wire-google` plus
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and the report line
`Verify: exit 0`. The full `pnpm verify` runs in TADGS16 and at closing.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADGS01 | Read Google's pages | build | `docs/research/advertising-wire-google.md` | opus, high | opus, medium: opens the pages and compares | Q41.601 |
| TADGS02 | Package and contract | build | the package, `wire.ts` with its hash test, `imports.test.ts`; layout and dependency lines | sonnet, medium | sonnet, medium | Q41.602, Q41.603 |
| TADGS03 | Fixtures, first half | test | `test/fixtures/` for errors, accounts, structure, creates, asset groups, keywords, changes; `test/fixtures.ts`, `v26-fields.json` with its script | opus, high | opus, medium: against the pages | Q41.628 |
| TADGS04 | Request frame, ids, errors, account, money, GAQL | build | `request.ts`, `ids.ts`, `refuse.ts`, `errors.ts`, `account-of.ts`, `money.ts`, `gaql.ts`, `vendor/words.json` with tests | opus, high | opus, high, independent; Fable owed (credentials in a request, isolation) | Q41.604 to Q41.609 |
| TADGS05 | Accounts and targets | build | `accounts.ts`, `targets.ts` with tests | opus, high | opus, high | Q41.610, Q41.612 |
| TADGS06 | Structure, finding by marker | build | `objects.ts` with tests | opus, high | opus, high | Q41.611 |
| TADGS07 | Creating a campaign | build | `create/campaign.ts`, `create/criteria.ts`, `create/settings.ts`, `vendor/languages.json` with tests | opus, high | opus, high, independent; Fable owed (money) | Q41.613 |
| TADGS08 | Ad groups, ads, images | build | `create/ad-group.ts`, `create/ad.ts`, `create/address.ts`, `media.ts` with tests | opus, high | opus, high | Q41.614, Q41.615 |
| TADGS09 | Performance Max | build | `create/asset-group.ts`, `create/links.ts` with tests | opus, high | opus, high | Q41.614 |
| TADGS10 | Changes and keywords | build | `change.ts`, `keywords.ts` with tests | opus, high | opus, high, independent; Fable owed (money) | Q41.616, Q41.617 |
| TADGS11 | Fixtures, second half | test | fixtures for figures, search terms, lead forms, leads, notifications, conversions, results with hashes worked out with another tool, manager, cap | opus, high | opus, medium | Q41.628 |
| TADGS12 | Figures, lead forms, leads, notifications | build | `figures.ts`, `leads.ts`, `lead-hook.ts` with tests | opus, high | opus, high, independent; Fable owed (the key of a notification) | Q41.618 to Q41.622 |
| TADGS13 | Conversions and results, hashing | build | `results.ts`, `hash.ts` with tests | opus, high | opus, high, independent; Fable owed (personal data) | Q41.623 to Q41.625 |
| TADGS14 | Manager account and cap | build | `manager.ts`, `cap.ts` with tests | opus, high | opus, high, independent; Fable owed (money) | Q41.626 |
| TADGS15 | Conformance, then harden | harden | first `notes.ts`, `index.ts` complete, `conformance.test.ts`, the KAD14 table; then an agent that did not see the work: broken and huge answers, ids that disagree, query text that escapes, amounts at the edge, personal data in errors; each finding a named test, repaired | opus, high | opus, high, independent | Q41.603, Q41.628, and Q41.604 to Q41.626 |
| TADGS16 | Licences, acceptance, documents | accept | `pnpm check:licences`, `THIRD_PARTY.md` if needed; `pnpm accept:run --only verify,check:selftest --strict`; the KPI readings; the lines of Q41.627 | sonnet, high | sonnet, medium | Q41.627, and all |

Order: as numbered. TADGS03 may start beside TADGS02 once TADGS01 is reviewed, and TADGS11 may run
beside any of TADGS05 to TADGS10. TADGS05 to TADGS07 need TADGS03 and TADGS04 only; TADGS08 needs
TADGS07; TADGS09 needs TADGS08; TADGS12 to TADGS14 need TADGS11. TADGS07 may be split in two if it
passes 770 lines. Each "Fable owed" is a line in `autobuild/FABLE_OWED.md`. Sixteen steps against
the design's fifteen.
