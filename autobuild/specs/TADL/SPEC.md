# Spec of track TADL: the wire package for LinkedIn (`@erp/ads-wire-linkedin`)

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Design:
`docs/design/part-41.md`, sections 3 and 3.1 (LinkedIn), 5 (the wire tracks), 9 (KAD14), 11
(corrections and notes for tracks), 13.3 (shared files) and **14.1 and 14.2 (the contract; it wins
over this file)**. Step ids `TADLS01` to `TADLS15`. No migration, no online step, no procedure, no
job, no screen. Branch `claude/final-build-tadl`. Needs: `main` as it is; the track starts today.
The chain rules of this track are `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_E.md`.

Words:

- *Wire*: pure code that builds a request for a platform and reads its answer. It sends nothing.
- *Operation*: one member of `WireOperations` or `WireManager`, with `build` and `parse`.
- *Campaign*, *ad group*, *ad*: our common words. At LinkedIn a campaign is a **campaign group**, an
  ad group is a **LinkedIn campaign**, an ad is a **creative**. This file says "LinkedIn campaign"
  when it means theirs.
- *Page*: a LinkedIn Page, an "organization" in the API. *Member*: a person signed in at LinkedIn.
- *Marker*: the text in square brackets at the end of a name, by which we find our own objects.
- *Minor units*: whole cents, or whole yen where a currency has no decimals.
- *Fixture*: a file with an input, the expected request, an answer and the expected reading.
- *Encoded*: percent-encoded, as in `urn%3Ali%3AsponsoredAccount%3A123`.

## Where the track starts

What `main` has:

- `packages/egress`: the gate. A server track sends our requests through it. Its limits bind us:
  https on port 443, request body 262,144 bytes, answer 1,048,576 bytes unless asked for more. It
  refuses the headers `host`, `connection`, `transfer-encoding`, `upgrade` and `te`, and fills
  `{{secret:<name>}}` in the URL and headers only.
- `packages/stock` and `packages/country-packs`: the pattern of a small pure package
  (`package.json`, `tsconfig.json`), and `packages/country-packs/test/imports.test.ts`: the pattern
  of a test that proves what a package imports.
- `@noble/hashes` 2.4.0 (MIT) in the catalog of `pnpm-workspace.yaml`; used as in
  `packages/records/src/rollup/match.ts`.
- `docs/research/advertising-apis-social.md` section 3 and
  `docs/research/advertising-managed-accounts.md` section 5: a start, not the truth.

What does not exist: `packages/ads-wire-linkedin`, any other `packages/ads-wire-*`, any
`packages/ads*`, and any code that uses this package.

Beside it, in sessions of their own: TADK, TADN, TADW, TADH, TADY, TADG, TADF, TADB, TADT. Import
nothing from them and do not wait for them.

Files the track writes:

- everything in `packages/ads-wire-linkedin`, and `docs/research/advertising-wire-linkedin.md`;
- one line in `expected.packages` of `tools/checks/layout.mjs`;
- one line in `folders` and one in `allowed` of `.dependency-cruiser.cjs`;
- its own part of `pnpm-lock.yaml`;
- added lines in `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`,
  `docs/HUMAN_TODO.md` and `docs/DECISIONS.md`; `THIRD_PARTY.md` only if a file was copied.

It must not touch: `tools/checks/no-crm-code.mjs`, `packages/egress`, `packages/server`,
`packages/config`, `docs/design/**`, `autobuild/specs/**`, `e2e/**`, `apps/**`.

## Requirements

### The package

- **Q41.1001 The vendor's pages are read first.** Before any code, `TADLS01` writes
  `docs/research/advertising-wire-linkedin.md`: for each operation the endpoint, method, headers,
  fields sent and read, limits, error answers, the page's address, the day it was read, and what
  could not be confirmed. It starts from "Facts read on 21 December 2026" at the end of this file
  and checks them again with `?view=li-lms-2026-11`. A page that cannot be reached stops nothing:
  the shape is marked `confirmed: false` in `WIRE_NOTES` and in the fixture's `note`, and gets a
  line in `docs/HUMAN_TODO.md` (Q41.1026).
- **Q41.1002 The package.** `packages/ads-wire-linkedin`, name `@erp/ads-wire-linkedin`,
  `"type": "module"`, `"sideEffects": false`, `exports` `{".": "./src/index.ts"}`, script
  `typecheck`. One dependency: `@noble/hashes` (`catalog:`). Development: `typescript`, `vitest`
  (`catalog:`). No import of another workspace package: `'packages/ads-wire-linkedin': []` in
  `.dependency-cruiser.cjs`. No Node built-in, no `fetch`, no `node:http`, no vendor SDK in `src`;
  no reading of the clock and no randomness (`Date.now`, `new Date()` without an argument,
  `Math.random`, `crypto`). `test/imports.test.ts` proves all of this over every file in `src`.
- **Q41.1003 The contract is copied, never changed.** `src/wire.ts` holds the code block of design
  14.1, one empty line, then the code block of design 14.2, and nothing else. It is formatted once
  by the repository's formatter, because `pnpm lint` refuses the design's own layout. Made with:

  ```sh
  mkdir -p packages/ads-wire-linkedin/src
  awk '/^### 14.1/{p=1} /^### 14.3/{p=0} p&&/^```$/{c=0} c&&p{print} \
    p&&/^```ts$/{if(n++)print "";c=1}' docs/design/part-41.md \
    > packages/ads-wire-linkedin/src/wire.ts
  pnpm exec biome check --write packages/ads-wire-linkedin/src/wire.ts
  sha256sum packages/ads-wire-linkedin/src/wire.ts
  ```

  With the design of 21 December 2026 and Biome 2.6.10 the sum is
  `c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3`. A test holds that sum. If
  the sum differs because sections 14.1 or 14.2 changed, stop and report; do not go on with a copy
  of your own. If a mistake is found in the contract, stop the step and report it.
- **Q41.1004 The public surface.** `src/index.ts` exports `wire: AdsWire`, everything of `wire.ts`,
  and `WIRE_NOTES`: a record from operation name (manager operations as `manager.<name>`, the hook
  as `leadHook`) to `{ page: string; read: string; confirmed: boolean; note: string }`. Nothing
  else. Nothing is added to `AdsWire`.
- **Q41.1005 Constants.**

  | Member | Value |
  | --- | --- |
  | `platform` | `'linkedin'` |
  | `apiVersion` | `'202611'` |
  | `apiVersionSunset` | `'2027-11-16'` |
  | `hosts` | `['api.linkedin.com', 'www.linkedin.com']` |
  | `mediaBy` | `'uploadUrl'` |
  | `maxResults` | `250` (Q41.1022) |

  Operations present: `listAccounts`, `getAccount`, `listIdentities`, `listObjects`, `getObject`,
  `findByMarker`, `findTargets`, `readFigures`, `createCampaign`, `createAdGroup`, `createAd`,
  `setStatus`, `setBudget`, `setEndDay`, `setBid`, `uploadImage`, `startImageUpload`,
  `listLeadForms`, `createLeadForm`, `listLeads`, `listConversions`, `createConversion`,
  `sendResults` (23); `manager`: `createAccount`, `findAccounts`, `requestIdentity`,
  `identityState`, `closeAccount` (5); `leadHook`. A test holds that no other operation is present:
  no `submitReport`, `pollReport`, `downloadReport`, `readSearchTerms`, `createKeywords`,
  `addNegativeKeywords`, `setAccountCap`, `uploadVideo`, `videoState`, `subscribeLeads`, `getLead`,
  `readBalance` or `moveBalance`. No payment call and no cap for a whole account was found at
  LinkedIn, so the wire has none. The total budget of a campaign group is not set here: TADL2 adds
  it in `src/group-budget.ts` (design section 11).
- **Q41.1006 LinkedIn's own words, without weakening the check.** `tools/checks/no-crm-code.mjs`
  reads code files under `packages/*/src/` and refuses the identifiers `deal`, `contact`, `company`
  and `companies`, and any string that holds one of them as a whole word, in any case. It does not
  read comments, JSON files or `test/`. The package lives with that so:
  - A vendor value that holds such a word stands only in `src/vendor/words.json`, a flat object
    from a neutral key to the value, for example
    `{ "legacyOrganizationPrefix": "urn:li:company:" }`. Code imports it with
    `import words from './vendor/words.json' with { type: 'json' }` and uses `words.<key>`.
  - A property with such a name in an answer is read by its key from that file
    (`body[words.<key>]`), never as `.company`.
  - Values in which the word is joined by an underscore or by letters pass the check
    (`contact_us`, `VISIT_COMPANY_WEBSITE`, `companyName`) and are written in the code.
  - Texts in `src` (`WIRE_NOTES`, messages of a `TypeError`) say "organization" or "firm".
  - `test/vendor-words.test.ts` proves for every entry of the file: the check would refuse its
    value, and code in `src` uses its key. So the file cannot become a way around the check. If no
    such value is needed, the file does not exist.
  - The check is not edited and gets no exception. Proof: `node tools/checks/no-crm-code.mjs`.
- **Q41.1007 Rules for every request.** One operation is one HTTP request. Every request to
  `api.linkedin.com` starts with `https://api.linkedin.com/rest/` and carries
  `Authorization: Bearer {{secret:oauthAccessToken}}`, `LinkedIn-Version: 202611`,
  `X-Restli-Protocol-Version: 2.0.0`, and with a body `Content-Type: application/json`.
  `X-RestLi-Method` is sent where this file names it. `secrets` is `['oauthAccessToken']`; no
  placeholder stands in a body. Two helpers write addresses, and no other code joins one:
  - a value (an id, a URN, a text) is encoded in full, also `(`, `)`, `,`, `:` and `'`;
  - the signs of Rest.li around values (`List(…)`, `(start:…,end:…)`) are written plain.

  A request address is at most 8,000 bytes and its query at most 4,000 (LinkedIn's limits are 8 KB
  and 4 KB); a longer one throws a `TypeError`. Ids at our side are the bare number
  (`'123'`, not the URN); the wire adds and removes the URN prefix. An id that is not digits throws
  a `TypeError`, except a member's id (`^[A-Za-z0-9_-]{1,64}$`) and a lead's id
  (`^[A-Za-z0-9-]{1,100}$`).
- **Q41.1008 Errors.** `parse` never throws. Each error answer becomes a `WireError`:

  | Answer | Class | Code |
  | --- | --- | --- |
  | 401 whose message says that the member is not authorized or lacks lead access | `permission` | vendor code, else `401` |
  | any other 401 | `auth` | the same |
  | 403 | `permission` | the same |
  | 404 | `notFound` | the same |
  | 409 | `conflict` | the same |
  | 429 whose message names a day or daily limit | `quota` | the same |
  | any other 429 | `rate` | the same |
  | any 4xx whose code or message holds `BILLING_HOLD` | `billing` | `BILLING_HOLD` |
  | 426 (the version has ended) | `invalid` | `426` |
  | 400, 422 and other 4xx | `invalid` | the vendor's code |
  | 5xx | `transient` | the same |
  | anything else, a body that is not JSON, a missing required field | `unknown` | `unreadable` |

  The vendor's code is `code`, else `serviceErrorCode`, else the status. `message` is cut to 1,000
  characters without control characters, `code` to 100. `field` comes from the vendor's error
  details when they name one. `retryAfterMs` comes from a `retry-after` header if there is one; for
  `quota` it is the time from `ctx.now` to the next midnight UTC; else null. `outcome` is `unknown`
  for `transient` and `unknown`, else `not_applied`. A create that answers 2xx without the header
  `x-restli-id` is class `unknown`: the object may exist.
- **Q41.1009 `accountOf`.** Reads the account's number back from the finished request: the path
  `/rest/adAccounts/<id>`; the query members `accounts`, `account` and `owner`; in a JSON body
  `account`, `owner`, `dscAdAccount` and `associatedAccount`, at any depth. Null for
  `sendResults`, `uploadImage`, `findTargets`, `listIdentities`, `listAccounts`, `findAccounts`,
  `createAccount`, `requestIdentity` and `identityState`. Two different ids throw. A test runs it
  over every request fixture, and over requests changed to name a second account. It works on the
  encoded and the plain form of a URN.

### Reading

- **Q41.1010 Accounts.** `listAccounts`: `GET /rest/adAccounts?q=search`, type `BUSINESS`, status
  `ACTIVE` and `CANCELED`, `pageSize=100`, the cursor as `pageToken`, `metadata.nextPageToken` as
  `nextCursor`. `getAccount`: `GET /rest/adAccounts/{id}`. Reading: `managerId` null; `timeZone`
  always `'UTC'` (LinkedIn's budget day and figures are in UTC and the account has no zone); `cap`
  null; `usable` only for status `ACTIVE` without `RESTRICTED_HOLD` or `INTERNAL_HOLD`; `payable`
  false with `BILLING_HOLD`, true with `RUNNABLE`, else null.
- **Q41.1011 Pages.** `listIdentities`: `GET /rest/organizationAcls?q=roleAssignee&state=APPROVED`
  with `count=100` and `start` from the cursor. Keeps the roles `ADMINISTRATOR` and
  `DIRECT_SPONSORED_CONTENT_POSTER`, each organization once per answer, `kind: 'organization'`.
  Reads the organization from `organization` or `organizationTarget`, and takes the older URN form
  of Q41.1006. The answer holds no name, so `name` is the id.
- **Q41.1012 Structure.** `listObjects`, 100 a page, cursor `pageToken`:

  | Kind | Request | Parent |
  | --- | --- | --- |
  | `campaign` | `GET /rest/adAccounts/{a}/adCampaignGroups?q=search` | none |
  | `ad_group` | `GET /rest/adAccounts/{a}/adCampaigns?q=search`, by campaign group when given | campaign group |
  | `ad` | `GET /rest/adAccounts/{a}/creatives?q=criteria`, `X-RestLi-Method: FINDER`, by LinkedIn campaign when given | LinkedIn campaign |

  All statuses are asked for except `REMOVED`, so nothing that could spend is hidden. `getObject`
  reads one by its id (a creative by its encoded URN with `fields` that include `metadata`); 404
  is `ok` with null. Kind `keyword` throws a `TypeError`. Reading:
  - Status: `PAUSED`, `DRAFT`, `ARCHIVED` are `paused`; `CANCELED`, `REMOVED`, `PENDING_DELETION`
    are `removed`; `ACTIVE`, `COMPLETED` and every unknown word are `active`.
  - Review of an ad: `PENDING` and `NEEDS_REVIEW` are `pending`; `APPROVED`; `REJECTED` is
    `rejected` with `rejectionReasons`; else `unknown`. Campaigns and ad groups: `unknown`, with
    their serving hold reasons in `reviewReasons`.
  - `dailyMinor` from `dailyBudget`, `lifetimeMinor` from `totalBudget`; an amount that does not
    fit the currency's digits, or whose currency is not `ctx.currency`, is null.
  - `endDay` is the UTC day of `runSchedule.end` less one millisecond, or null. `sharedBudgetId`
    null. `finalUrl` from `metadata.landingPage` in `getObject`; null in lists.
- **Q41.1013 `findByMarker`.** The request of `listObjects`, newest first where the finder has an
  order. `parse` keeps the objects whose name ends with ` [<marker>]`, or whose landing address
  holds the marker when it is in the answer. `nextCursor` is passed on also when nothing on the page
  matched, so the caller reads to the end before it says "not there".
- **Q41.1014 `findTargets`.** `GET /rest/adTargetingEntities` with
  `queryVersion=QUERY_USES_URNS`, the encoded facet and `locale=(language:en,country:US)`.
  `q=typeahead` with `query` when the query is not empty, else `q=adTargetingFacet`. Facets: place
  `locations`, interest `interests`, industry `industries`, job function `jobFunctions`, seniority
  `seniorities`, firm size `staffCountRanges`, audience `audienceMatchingSegments`. The id is the
  URN as LinkedIn gives it. `country` cannot be sent and is not used to filter; `WIRE_NOTES` says
  so. At most 100 rows are returned.
- **Q41.1015 Figures.** `GET /rest/adAnalytics?q=analytics`, `timeGranularity=DAILY`, `accounts`
  the one account, `pivot` `ACCOUNT`, `CAMPAIGN_GROUP`, `CAMPAIGN` or `CREATIVE`, `fields`:
  `dateRange`, `pivotValues`, `costInLocalCurrency`, `impressions`, `clicks`, `oneClickLeads`,
  `conversionValueInLocalCurrency`. LinkedIn has no pages here and gives at most 15,000 rows, so the
  wire cuts by time: 31 days for `account`, 7 for `campaign` and `ad_group`, 1 for `ad`. The cursor
  is the first day of the next window; a cursor outside `from` to `to` throws. An answer of 15,000
  rows or more is class `unknown`, code `truncated`: figures are never silently short.
  `maxResponseBytes` 8,388,608. Costs are read as decimal text, never as a floating number, and
  rounded **up** to a minor unit. Days are UTC. Level `keyword` throws.

### Changing

- **Q41.1016 `createCampaign`.** `POST /rest/adAccounts/{a}/adCampaignGroups` with `account`,
  `name`, `runSchedule.start` and `status: 'DRAFT'`. LinkedIn lets a campaign group be created only
  as `ACTIVE` or `DRAFT`; `DRAFT` is the one that cannot spend, and it is never `ACTIVE`. The end
  and the budget stand on the ad group. `kind` must be `feed`, `dailyMinor` null and
  `localServices` false; else a `TypeError`.
- **Q41.1017 `createAdGroup`.** `POST /rest/adAccounts/{a}/adCampaigns`. Sent always:
  - `account`, `campaignGroup`, `associatedEntity` (the page of `ctx.identityId`; null throws),
    `type: 'SPONSORED_UPDATES'`, `format: 'STANDARD_UPDATE'`, `name`, `locale`, `status`;
  - `dailyBudget` as decimal text with the currency; null, zero or less throws;
  - `runSchedule` with **both** `start` and `end`; the end is 00:00 UTC of the day after `endDay`,
    so the last day runs in full. The start is the later of `startDay` 00:00 UTC and `ctx.now`. An
    end that is not after the start throws. No request without an end can be built;
  - `offsiteDeliveryEnabled`, `audienceExpansionEnabled` and `connectedTelevisionOnly` false,
    `creativeSelection: 'OPTIMIZED'`;
  - `politicalIntent`: `POLITICAL` when `categories` holds `political`, else `NOT_POLITICAL`. It is
    never left out and never a false statement; TADK and TADW refuse political advertising before
    this point.

  Goal `leads` is `LEAD_GENERATION`; `visits`, `calls` and `sales` are `WEBSITE_VISIT`. Bids,
  always all three fields together:

  | Bid | Goal `leads` | Other goals |
  | --- | --- | --- |
  | `max_clicks` without a click limit | `MAX_LEAD`, `CPM`, 0 | `MAX_CLICK`, `CPM`, 0 |
  | `max_clicks` with `maxClickMinor` | `NONE`, `CPC`, the limit | `NONE`, `CPC`, the limit |
  | `max_conversions` | `MAX_LEAD`, `CPM`, 0 | `MAX_CLICK`, `CPM`, 0 |
  | `target_cost` | `CAP_COST_AND_MAXIMIZE_LEADS`, `CPM`, the target | `TARGET_COST_PER_CLICK`, `CPC`, the target |

  A `target_cost` without `targetMinor` throws.
- **Q41.1018 Targeting.** `include.and` holds one `or` group per facet: `locations`,
  `interfaceLocales` (always; `en_US` when no language is given), `ageRanges`, `genders`, and one
  per target facet. `exclude.or` holds the excluded places. A target id must be a URN of its own
  facet, else a `TypeError`.
  - No place, or a place of kind `radius`, throws: LinkedIn has no radius.
  - An age limit becomes the smallest set of LinkedIn's ranges (18 to 24, 25 to 34, 35 to 54, 55 and
    over) that covers it; both null sends no age.
  - With `housing`, `employment` or `credit` in `categories`, an age or gender limit throws.
  - Languages map to LinkedIn's locales by a table in `src/vendor/locales.json`; a language that is
    not in it throws.
- **Q41.1019 `createAd`.** `POST /rest/adAccounts/{a}/creatives?action=createInline`: a creative
  with an inline post by the page of `ctx.identityId`, `intendedStatus`, the name with its marker,
  the LinkedIn campaign.
  - The first primary text is the commentary, escaped with a backslash before
    `\ | { } @ [ ] ( ) < > # * _ ~`; the first headline is the media title; one image.
  - `finalUrl` is `contentLandingPage`; over 500 characters throws.
  - `learn_more`, `contact_us`, `book_now` and `call_now` are `LEARN_MORE`; `get_quote` is
    `VIEW_QUOTE`; `shop_now` is `SHOP_NOW`; `sign_up` is `SIGN_UP`.
  - With `leadFormId`, `leadgenCallToAction` names the form and the label.
  - No image, any video, no primary text or no headline throws. Further texts and images are not
    sent; the kernel plans one ad per text.
- **Q41.1020 Images.** `startImageUpload`: `POST /rest/images?action=initializeUpload` with the page
  as owner and `mediaLibraryMetadata` naming the account; answers the image's id and address.
  `uploadImage`: `PUT` of the bytes to `uploadUrl` with only `Authorization` and `Content-Type`.
  The token goes to that address, so it is accepted only when it is https, the host is exactly
  `www.linkedin.com`, there is no port, user or fragment, the path starts with `/dms-uploads/` and
  no `{{` stands in it; anything else throws. The id in the answer is the path's segment after
  `/dms-uploads/`; `parse` answers class `unknown` when it has no such form. Bytes missing, or over
  262,144 without `maxRequestBytes`, or over 6,291,456: the first and last throw, the middle case
  sets `maxRequestBytes` to 6,291,456.
- **Q41.1021 Later changes.** All are `POST` with `X-RestLi-Method: PARTIAL_UPDATE` and
  `{"patch":{"$set":{…}}}`; 204 is `ok` with the input's id.
  - `setStatus`: `active` is `ACTIVE`, `paused` is `PAUSED`, `removed` is `PENDING_DELETION`; for
    an ad the field is `intendedStatus`. Kind `keyword` throws.
  - `setBudget`: `dailyBudget` of an ad group. Kind `campaign`, or an amount of zero or less,
    throws.
  - `setBid`: `optimizationTargetType`, `costType` and `unitCost` together. The input does not name
    the goal, so `max_clicks` takes the column "Other goals" of Q41.1017 and `max_conversions` and
    `target_cost` take the column `leads`. Kind `campaign` throws.
  - `setEndDay`: on the ad groups. One id is a `PARTIAL_UPDATE`; several are one
    `BATCH_PARTIAL_UPDATE` with `?ids=List(…)`. The patch is nested,
    `{"patch":{"runSchedule":{"$set":{"end":…}}}}`, because `start` may not change and the input
    does not hold it. No id throws. In a batch answer one failed id makes the whole answer an error
    with `outcome: 'unknown'`: some ad groups may have the new end.
- **Q41.1022 Names and amounts.** A name is at most 200 bytes of UTF-8. A longer one is cut before
  the marker, never inside a character, and always ends with ` [<marker>]`; a name that does not end
  with its marker throws. Amounts are whole minor units inside the safe range, written as decimal
  text with exactly `ctx.currencyDigits` decimals, without floating arithmetic.

### Leads, results and accounts of ours

- **Q41.1023 Lead forms, leads and the notification.**
  - `listLeadForms`: `GET /rest/leadForms?q=owner` for the account, `count=100`, `start` from the
    cursor; `active` is state `PUBLISHED`.
  - `createLeadForm`: `POST /rest/leadForms`, state `PUBLISHED`, `creationLocale` `en_US`,
    `hiddenFields: []`, headline, description, `privacyPolicyUrl`, and `thankYouUrl` with
    `VISIT_COMPANY_WEBSITE`. `full_name` is two questions (`FIRST_NAME`, `LAST_NAME`), `email`,
    `phone`, `postal_code` and `city` are LinkedIn's own fields, `message` is a text question.
    English labels stand in `src/vendor/form-labels.json`. `notify` that is not null throws.
  - `listLeads`: `GET /rest/leadFormResponses?q=owner`, `leadType` `SPONSORED`,
    `submittedAtTimeRange` from `from` to `ctx.now` in epoch milliseconds, 100 a page. `formId` is
    filtered in `parse`, because LinkedIn asks for a form **and version**. `adGroupId` is the
    LinkedIn campaign, `campaignId` null, `adId` the creative, `clickId` null, `test` from
    `testLead`. Field names are our seven words where the question is known, else
    `question_<id>`; first and last name are joined into `full_name`.
  - `leadHook.verify`: the header `x-li-signature` equals the lower-case hexadecimal HMAC-SHA256,
    with the secret, of the bytes `hmacsha256=` followed by the raw body. Compared in constant time;
    a missing header, a wrong length or an empty secret is false. It never throws.
  - `leadHook.read`: `routeKind: 'account'`, the number of `owner.sponsoredAccount`, the lead's id.
    A `DELETED` action gives an entry without lead ids. Not JSON, another type or an owner that is
    only an organization gives null.
- **Q41.1024 Results.** `listConversions`: `GET /rest/conversions?q=account`; only rules with the
  method `CONVERSIONS_API`. `createConversion`:
  `POST /rest/conversions?autoAssociationType=ALL_CAMPAIGNS`, type `QUALIFIED_LEAD` or `PURCHASE`,
  method `CONVERSIONS_API`, both windows named. `sendResults`:
  `POST /rest/conversionEvents`, `X-RestLi-Method: BATCH_CREATE`.
  - **Plain e-mail addresses and phone numbers never leave.** `SHA256_EMAIL` is the hash of the
    address in lower case without white space; `SHA256_PHONE` of the digits of the E.164 number
    without `+`. LinkedIn's own test value: `16505551212` gives
    `e323ec626319ca94ee8bff2e4c87cf613be6ea19919ed1364124e16807ab3176`. A phone that is not E.164,
    or an address without one `@`, is left out as if absent. A test searches the whole request of
    every generated result for the plain values, also encoded, and finds none; no error message
    holds one.
  - `li_fat_id` is `LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID`; `platformLeadId` is `user.lead`; `key`
    is `eventId`; `at` in epoch milliseconds; a value only when value and currency are both there.
  - Refused by the wire itself, class `invalid`: older than 90 days before `ctx.now` (`too_old`),
    after `ctx.now` (`in_future`), no identifier left (`no_identifier`), kind `lost`
    (`not_supported`), a click or lead id outside `^[A-Za-z0-9._:-]{1,100}$` (`bad_identifier`).
    They are not sent, and `parse` gives them their error in place, from the input. When all are
    refused, the body has an empty `elements`, and the caller need not send it (see "Decisions
    taken by default", 9).
  - Consent: LinkedIn has no field for it. The wire sends what it is given; TADC decides first
    (design 10.4). `WIRE_NOTES` says so.
  - One output entry per input, same order. A 400 that names `batchIndex` gives that entry its
    `invalid`, and every other sent entry class `conflict`, code `batch_rejected`,
    `outcome: 'not_applied'`: LinkedIn refused the whole batch. The index counts the entries sent.
  - At most 250 results; more, or a `key` outside `^[A-Za-z0-9._:-]{1,100}$`, throws. A test builds
    250 results of the greatest length and holds the body under 262,144 bytes.
- **Q41.1025 Manager operations.** LinkedIn has no manager account. The accounts belong to the
  member of ours who signed in, so for these operations **`ctx.accountId` is that member's id**.
  - `createAccount`: `POST /rest/adAccounts` with `name` (with marker), `currency` (one of
    LinkedIn's 31, else a `TypeError`), `type: 'BUSINESS'` and, when `identityId` is given,
    `reference`. LinkedIn has no field for the time zone, the country, the advertiser's address,
    the trade or a payment profile: they are left out, also when `billingId` is not null.
    `WIRE_NOTES` lists them.
  - `findAccounts`: the request of `listAccounts`; with a marker, `parse` keeps the matching names
    and passes the cursor on.
  - `requestIdentity`:
    `PUT /rest/organizationAcls/(organization:…,role:<poster>,roleAssignee:…)`
    with the poster role `DIRECT_SPONSORED_CONTENT_POSTER` and state `REQUESTED`,
    for the member itself.
  - `identityState`: the finder by member and that role, 500 rows. `APPROVED` is `granted`,
    `REQUESTED` is `pending`, everything else `none`. When the page is missing from a **full**
    answer, the result is class `unknown`, code `truncated`, never `none`.
  - `closeAccount`: status `PENDING_DELETION`.

### Proof and hand-over

- **Q41.1026 Fixtures and the live check.** Fixtures lie in `test/fixtures/<operation>/`, one JSON
  file each for `build`, `answer` and `error`:
  `{ "page", "read", "confirmed", "note", "ctx", "input", "request" | "response", "expected" }`.
  They are written from the vendor's page **before** the operation's code, in a commit of their own,
  with made-up names and numbers and no token. `test/conformance.test.ts` walks the operations of
  `wire`, not a list by hand, prints a table and "KAD14 <n> of 28", and fails when a fixture, page
  or date is missing. It also holds for every request: a host of `hosts`, https, no refused header,
  no body over the limit, `secrets` equal to the placeholders used, none in the body.
  Every shape with `confirmed: false` is listed in one `docs/HUMAN_TODO.md` line `41-TADL-1` with
  the command `node tools/ads/live-linkedin.mjs`, which TADL2 builds. This track calls no LinkedIn
  API.
- **Q41.1027 Nothing makes `parse` throw.** Generated answers (cut bodies, wrong types, missing
  members, bytes that are not UTF-8, unknown words, very deep JSON, 5,000 cases, fixed seed) never
  throw, and none is read as a success of a change without the vendor's own success status.
- **Q41.1028 Documents and licences.** `docs/ARCHITECTURE.md` (the package, its rule, what TADL2 and
  others must know from "Decisions taken by default"); `docs/HOWTO.md` "Move the LinkedIn wire to a
  new monthly version"; `docs/BUILD_REPORT.md`; `docs/DECISIONS.md`
  (decisions 1 to 5); `docs/HUMAN_TODO.md`: `41-TADL-1` above, and
  `41-TADL-2`: the version ends on 16 November 2027, and the access rights to ask for (`rw_ads`,
  `r_ads_reporting`, `rw_organization_admin`, `w_organization_social`, `rw_conversions`,
  `r_marketing_leadgen_automation`), beside the existing line 41-6. Nothing is copied from
  LinkedIn's client library, whose licence is not on our list. `@noble/hashes` (MIT) hashes; nothing
  else is needed from outside. `pnpm check:licences` passes.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD14 operations with a build, an answer and an error fixture, each naming page and date | 100 % (28 of 28) | `pnpm test packages/ads-wire-linkedin` (prints the table) |
| Plain personal data in a request | 0 cases | the same run (Q41.1024) |
| Exceptions of `parse` | 0 of 5,000 cases | the same run (Q41.1027) |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing. No app and no server code uses the package until TADL2.

## Frozen clauses changed

None.

## Out of scope

- Sending, retries, pacing and tokens (TADH). Binding, capability data, the live check tool and the
  total budget of a campaign group (TADL2, TADK).
- Registering for LinkedIn's lead notifications, and answering its challenge. The contract has no
  operation that could do it; leads are read with `listLeads`. The rules of the challenge are
  written down in the research document.
- Tying a later LinkedIn campaign to a conversion rule; offers by LinkedIn's conversion objective.
- Video, message, text and carousel ads, lookalike audiences, uploads of customer lists.
- Payment methods and account caps: LinkedIn has no call for them.
- Any screen (builder rule 16), any test under `e2e/`, any deploy.

## Decisions taken by default

1. **Version `202611`, not `202610`.** The design names 202610 (ends 15 October 2027). 202611 is
   live, ends 16 November 2027 and is the first that takes hashed phone numbers.
2. **`wire.ts` is the design's text after the formatter** (Q41.1003). The design's own layout fails
   `pnpm lint`, so all wires and TADS must format the same way to stay equal byte for byte.
3. **A "paused" campaign is created as `DRAFT`** and read as `paused`. Whether an active LinkedIn
   campaign is accepted inside a draft group is not confirmed; a leftover draft spends nothing.
   LinkedIn documents `DELETE` for drafts and `PENDING_DELETION` for the rest; the input does not
   say which it is, so the second is sent and an error stays an error.
4. **`setEndDay` uses a nested patch.** LinkedIn shows that form for other fields, not for
   `runSchedule`. If the live check refuses it, the contract needs the start day as an input.
5. **`maxResults` is 250, not 5,000.** 5,000 is LinkedIn's limit, but one result takes up to about
   830 bytes and the gate takes 262,144. Only `uploadImage` may ask for more.
6. **Goals `visits`, `calls` and `sales` aim at clicks.** LinkedIn's conversion objective needs a
   conversion tied to the LinkedIn campaign, and no operation does that.
7. **`setBid` guesses the goal** (Q41.1021). A wrong guess is refused by LinkedIn with a 400 and
   nothing changes. TADL2 should prefer to replace the ad group.
8. **`createConversion` covers only LinkedIn campaigns that exist when it is called** (at most 200).
   TADC must know that results for later ones are accepted but not counted.
9. **A batch in which nothing can be sent.** The contract gives `build` no way to say "nothing to
   send". The request then has an empty `elements`, as in the Meta wire's spec (Q41.726). `parse`
   with the same input and an empty 200 answer gives each result its reason, without a call.
10. **A phone number alone counts as an identifier.** The page says to send it, but LinkedIn's error
    text does not list it. If it is refused, the entry is named by its index and TADC sends the
    rest again.
11. **401 can mean "no right"** at the lead endpoints. Reading it as `auth` would ask a customer to
    sign in again for nothing.
12. **A full, unfinished answer is an error**, never an empty or short result (figures, page roles).
13. **LinkedIn asks for two texts on screens** (see below). The wire cannot show them.

## Screens for later

Lines for `autobuild/UI_DEFERRED.md`, written by the track that builds the terms (TADS or TADO):
LinkedIn wants advertisers to see a statement that the advertising is not political, and a notice
that its tools may not be used to discriminate by gender, age, race or ethnicity. This track adds
none.

## Step outline

Tier and effort are suggestions. No step changes isolation or sign-in. No step runs on `fable`.
"Independent" means a reviewer that did not see the work; "Fable owed" is written into the step's
report. Gates: `autobuild/CHAIN_C.md` difference 8, that is the step's own checks, then
`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`; the full `pnpm verify`
runs in the acceptance step. "Own tests" is `pnpm test packages/ads-wire-linkedin`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADLS01 | Read the vendor's pages | docs | `docs/research/advertising-wire-linkedin.md`, one section per operation; every address answered 200 or is marked | opus, medium | opus, medium | Q41.1001 |
| TADLS02 | Package, contract, constants | build | the package files, `src/wire.ts` with its sum test, constants, `WIRE_NOTES` types, the lines in the layout check and dependency rules, `test/imports.test.ts` | sonnet, high | sonnet, high | Q41.1002, Q41.1003, Q41.1004, Q41.1005 |
| TADLS03 | Fixture format and the first fixtures | test | `test/conformance.test.ts` with its table (operations still missing are printed, not failed, until S14), fixtures of accounts, structure, `createCampaign`, `createAdGroup` and Q41.1021 | opus, high | opus, high | Q41.1026 |
| TADLS04 | Addresses, errors, `accountOf` | build | `src/restli.ts`, `src/request.ts`, `src/errors.ts`, `src/account-of.ts`, amounts and names; `accountOf` and the credential placeholder are money and secret safety | opus, high | opus, high, independent, Fable owed | Q41.1007, Q41.1008, Q41.1009, Q41.1022 |
| TADLS05 | Accounts and pages | build | `src/accounts.ts`, `src/identities.ts`, `src/vendor/words.json` with its test | opus, medium | opus, medium | Q41.1006, Q41.1010, Q41.1011 |
| TADLS06 | Structure and `findByMarker` | build | `src/objects.ts`, all three kinds, paging, the careful readings | opus, high | opus, high | Q41.1012, Q41.1013 |
| TADLS07 | Create campaign and ad group, targeting, `findTargets` | build | `src/create.ts`, `src/targeting.ts`, `src/bids.ts`, `src/vendor/locales.json`; a generated test: no request without an end, a budget and `politicalIntent` | opus, high | opus, high, independent, Fable owed | Q41.1014, Q41.1016, Q41.1017, Q41.1018 |
| TADLS08 | Ads and images | build | fixtures first; `src/ads.ts`, `src/images.ts`; the token leaves only to the checked upload address | opus, high | opus, high, independent, Fable owed | Q41.1019, Q41.1020 |
| TADLS09 | Status, budget, bid, end day | build | `src/changes.ts` | opus, high | opus, high, independent, Fable owed | Q41.1021 |
| TADLS10 | Figures | build | fixtures first; `src/figures.ts`, windows, rounding up, the truncation error | opus, high | opus, high | Q41.1015 |
| TADLS11 | Lead forms, leads, notification | build | fixtures first; `src/leads.ts`, `src/lead-hook.ts` with a signature vector made by `node:crypto` in the test | opus, high | opus, high, independent, Fable owed | Q41.1023 |
| TADLS12 | Results with hashing | build | fixtures first; `src/results.ts`, `src/hash.ts`; LinkedIn's phone vector, the search for plain values, the size test | opus, high | opus, high, independent, Fable owed | Q41.1024 |
| TADLS13 | Manager operations | build | fixtures first; `src/manager.ts` | opus, medium | opus, medium | Q41.1025 |
| TADLS14 | Harden | harden | by an agent that did not see the work: Q41.1027, injection through ids, names, cursors and texts, the reviews' open points; the conformance test now fails on any gap: KAD14 100 % | opus, high | opus, high | Q41.1026, Q41.1027 |
| TADLS15 | Licences, acceptance, documents | accept | in this order: `pnpm check:licences` and `THIRD_PARTY.md`; `pnpm accept:run --only verify,check:selftest --strict`; KAD14, the two zero counts and `pnpm kpi:k6 --gate` in the report; the documents of Q41.1028 | sonnet, high | sonnet, high | Q41.1028 |

Order: as numbered. TADLS02 may run beside TADLS01. TADLS10 to TADLS13 depend only on TADLS04 and
may run two at a time. Each step stays under about 770 changed lines; a step that would pass it is
split at an operation, never dropped. The design estimated 12 steps; the three more are the reading
step, the fixtures before the code, and the hardening the brief asks for.

## Facts read on 21 December 2026

Base address `https://learn.microsoft.com/en-us/linkedin/`, with `?view=li-lms-2026-11`. All pages
below answered. `ADS` stands for `marketing/integrations/ads/account-structure`, `REP` for
`marketing/integrations/ads-reporting`.

| Subject | Page | What it says |
| --- | --- | --- |
| Versions | `marketing/versioning`, `marketing/integrations/migrations`, `marketing/integrations/recent-changes` | 202611 until 16 November 2027, 202610 until 15 October 2027; an ended version answers 426 |
| Accounts | `ADS/create-and-manage-accounts` | type `BUSINESS` only; created id in `x-restli-id`; no time zone, no cap; one test account per app; 5,000 LinkedIn campaigns and 15,000 creatives per account |
| Access levels | `marketing/integrations/marketing-tiers` | development: real accounts are made by hand, 5 can be edited; standard: no limit |
| Campaign groups | `ADS/create-and-manage-campaign-groups` | name 200 bytes; start required; created as `ACTIVE` or `DRAFT` |
| LinkedIn campaigns | `ADS/create-and-manage-campaigns` | required fields; `politicalIntent` required, `NOT_DECLARED` refused; budget day resets at midnight UTC; up to 150 % of a day's budget in one day; 1,000 active per account |
| Bids | `REP/ad-budget-pricing-type-combinations` | which optimisation goes with which objective. It does not list `CAP_COST_AND_MAXIMIZE_LEADS`; the page of LinkedIn campaigns does |
| Creatives | `ADS/create-and-manage-creatives` | `createInline`; `metadata` on a single read; an ad in review cannot be paused; address 500 characters |
| Posts and their text | `marketing/community-management/shares/post-api-schema`, `…/little-text-format` | the call-to-action words; signs to escape. The post's schema calls `distribution` required, the creative's sample leaves it out: `TADLS01` settles it |
| Images | `marketing/community-management/shares/images-api` | the upload address on `www.linkedin.com`; JPG, PNG, GIF under 36,152,320 pixels; a nested patch |
| Targeting | `marketing/integrations/ads/advertising-targeting/ads-targeting`, `shared/references/v2/ads/targeting-criteria-facet-urns` | facets; typeahead; no radius |
| Figures | `REP/ads-reporting`, `REP/ads-reporting-schema` | no pages, 15,000 rows, days in UTC, 20 metrics; also empty when the member may not read |
| Leads | `marketing/lead-sync/leadsync`, `marketing/lead-sync/lead-sync-schema` | forms by owner; the sample creates `DRAFT`, and a published form can only be edited in part or archived; answers hold question ids |
| Notification | `shared/api-guide/webhook-validation` | signature over `hmacsha256=` and the body; a challenge by `GET` at registration and every 2 hours |
| Conversions | `REP/conversions-api`, `REP/conversions-api-schema` | 5,000 events a call, 90 days, one wrong event refuses all; `SHA256_PHONE` from 202611 |
| Page roles | `marketing/community-management/organizations/organization-access-control-by-role` | finder by member; a member may request the poster role only for itself |
| Errors and limits | `shared/api-guide/concepts/error-handling`, `shared/api-guide/concepts/rate-limits` | 429; day limits reset at midnight UTC; their numbers are not published |
| Long addresses | the page on query tunnelling | 8 KB address, 4 KB query, then 414 |

Two contradictions to settle in `TADLS01`: the schema table of LinkedIn campaigns writes
`WEBSITE_VISITS`, its samples and the bid page `WEBSITE_VISIT` (this file takes the second); and
whether a lead form may be created as `PUBLISHED` or needs a second request. If it needs one,
`createLeadForm` sends `DRAFT`, `WIRE_NOTES` says so, and the report names it: publishing would then
be a gap in the contract.
