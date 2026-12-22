# Spec of track TADB: the wire package for Microsoft Advertising (`@erp/ads-wire-microsoft`)

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Design:
`docs/design/part-41.md`, sections 3 and 3.1 (Microsoft), 4.8, 5 (the wire tracks' outline), 9
(KAD14), 11 ("Notes for tracks"), 13.2, 13.3 and **14.1 and 14.2 (the contract; it wins over this
file)**. Step ids `TADBS01a` to `TADBS15`. No migration, no online step, no procedure, no job, no
screen. Branch `claude/final-build-tadb`. Needs: `main` only. The chain rules of this track are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`.

Words:

- *Wire*: a pure package that builds requests and reads answers. It never opens a connection.
- *Gate*: `packages/egress`, the only way out of the server. It puts the secrets in.
- *Fault*: an answer that refuses the whole request. *Partial error*: one refused item in a `200`.
- *Customer*: Microsoft's word for the firm that holds accounts; its id is `managerId`.
- *Criterion*: a targeting row of a campaign (a place, a radius, an age range).
- *Goal*: a conversion goal at Microsoft; results are sent to it by its name.
- *Side operation*: a `WireOperation` this package exports beside `AdsWire`, never through it.
- *Marker*: our 12 characters in a name or landing address, by which we find our own object again.

## Where the track starts

What `main` has:

- `packages/stock`: the pattern of a pure package (`package.json`, `tsconfig.json`, one entry
  `src/index.ts`, `test/imports.test.ts`), and its lines in `tools/checks/layout.mjs`
  (`expected.packages`) and `.dependency-cruiser.cjs` (`folders`, `allowed`).
- `packages/egress/src/types.ts` and `request.ts`: the gate. Body at most 262,144 bytes, answer
  1 MiB unless asked for more, placeholders `{{secret:<name>}}` in path, query and headers, never
  in the body. `DELETE` with a JSON body passes.
- The catalog of `pnpm-workspace.yaml` with `@noble/hashes`, `libphonenumber-js`, `fflate`, `zod`.
- `docs/research/advertising-apis-search.md` section 2 and
  `docs/research/advertising-managed-accounts.md` section 3.

What it does not have: `packages/ads-wire-microsoft`, `csv-parse`, `tools/ads/`, any code that
calls Microsoft. The owner's customer-support repository has none either.

Beside this track run TADK, TADN, TADW, TADH, TADY, TADG, TADF, TADT and TADL. Do not create or
edit `packages/ads`, `packages/ads-signals`, `packages/ads-text`, another `packages/ads-wire-*`,
`packages/egress`, or anything in `packages/server`.

Existing files the track edits, one added line or entry each:

| File | Edit | Others |
| --- | --- | --- |
| `tools/checks/layout.mjs` | `'ads-wire-microsoft'` in `expected.packages` | every new package of parts 40, 41 |
| `.dependency-cruiser.cjs` | `'packages/ads-wire-microsoft'` in `folders`, and with `[]` in `allowed` | the same |
| `pnpm-workspace.yaml`, `pnpm-lock.yaml` | catalog line `csv-parse` | part 40, TADK, TADN, TADT, TADW, TADY |
| `tools/checks/pins.mjs` | `'csv-parse': '7',` in `allowedMajor` (`autobuild/CHAIN_E.md` difference 10) | the same; TADT writes the same line |
| the documents of Q41.824 | added lines | all |

## Vendor facts read for this spec

Read on 21 December 2026 on learn.microsoft.com (view `bingads-13`) and in its source,
`github.com/MicrosoftDocs/Advertising`. They were a start for TADBS01, not its result: where they differ, `docs/research/advertising-wire-microsoft.md` counts. Pages are
`https://learn.microsoft.com/en-us/advertising/<path>?view=bingads-13`.

| Fact | Page |
| --- | --- |
| SOAP ends 31 January 2027, REST replaces it. No end is named for version 13 | `guides/migrate-to-rest` |
| Sign-in: `https://login.microsoftonline.com/common/oauth2/v2.0/{authorize,token}`, scopes `https://ads.microsoft.com/msads.manage offline_access`; access needs a second sign-in factor (for TADH) | `guides/authentication-oauth-consent`, `-get-tokens` |
| Headers `Authorization: Bearer`, `DeveloperToken`, `CustomerId`, `CustomerAccountId`. Customer Management reads only the first two. `CustomerAccountId` must equal `AccountId` in the body | each operation's page |
| Ids are JSON strings. The answer header `TrackingId` names the call | the same |
| 117 `CallRateExceeded`: wait 60 seconds | `guides/handle-service-errors-exceptions` |
| Code 0 means a temporary fault **or** an unmapped refusal | the same |
| A search campaign's own `EndDate` is not honoured; the ad group's is, last day included | `campaign-management-service/campaign`, `/adgroup` |
| Targeting is a second call, `AddCampaignCriterions`, that needs the campaign's id. Without it the campaign is shown **in the whole world** | `guides/show-ads-target-audience` |
| By default people who only search *about* a place see the ad too; `PeopleIn` stops that | `campaign-management-service/locationintentcriterion` |
| `MaxCpc` is refused on campaigns without a portfolio strategy: 611274 | `guides/operation-error-codes` |
| Microsoft writes its own ad texts unless `AutoGeneratedAssetsEnabled` is `false` | `campaign-management-service/responsivesearchadssetting` |
| A report's link works 5 minutes, may be empty when there is no data, and its domain "is subject to change" | `guides/reports`, `reporting-service/reportrequeststatus` |
| Place ids come from a file, not from a search | `campaign-management-service/getgeolocationsfileurl` |
| A result goes to a goal by its **name**, at most 1,000 a call, 90 days old, 2 hours after the goal was made. There is no consent field | `campaign-management-service/applyofflineconversions`, `/offlineconversion` |
| `SignupCustomer` needs the aggregator role ("typically" on its page, "required" in a guide); an account made under us can never be unlinked | `docs/research/advertising-managed-accounts.md` section 3 |

## Requirements

Ids `Q41.801` to `Q41.824` (the chain session's rule: the track's row in design section 5, times
100). They serve the design's Q41.2, Q41.3, Q41.10, Q41.14 and Q41.17.

### Package and contract

- **Q41.801 The vendor's pages first.** `docs/research/advertising-wire-microsoft.md` holds, per
  operation of Q41.803 and per side operation: method and address, fields sent and read, limits,
  error codes, page, date read, and what could not be confirmed. It answers by name these open
  points: the body of a fault in REST; whether an answer with a partial error is `200`; whether an
  explicit `LocationIntent` in the first criterion call is kept; the time zone of a daily report's
  days; how e-mail is normalised before hashing; the image size limit; the numeric codes for
  payment refusals. The MIT-licensed Python package `msads` 13 holds machine-readable shapes and
  may be read for names (13.0.31 was, on 22 December 2026, as text; no code copied). An unreachable
  page stops nothing: the shape is marked unconfirmed.
- **Q41.802 The package.** `packages/ads-wire-microsoft` (`@erp/ads-wire-microsoft`), only entry
  `src/index.ts`, `"sideEffects": false`. Dependencies: `@noble/hashes`, `libphonenumber-js`,
  `fflate`, `csv-parse` 7. No import of another `@erp` package, no Node built-in, no `fetch`, no
  vendor SDK, no clock (`Date.now`, `new Date()` without a value), no random value.
  `test/imports.test.ts` proves it. `csv-parse` is imported from
  `csv-parse/browser/esm/sync`, because `csv-parse/sync` uses the global `Buffer`; a test that takes
  `Buffer` away proves it.
- **Q41.803 The contract.** `src/wire.ts` is `autobuild/specs/part-41/wire.ts.txt` byte for byte
  (`autobuild/CHAIN_E.md` difference 9), and nothing else (TADS compares the copies). `src/index.ts` exports
  `wire: AdsWire`, all of `wire.ts`, `WIRE_NOTES` as design 14.2 says, and the side operations of
  Q41.814 and Q41.815. `operations` has exactly: `listAccounts`, `getAccount`, `listObjects`,
  `getObject`, `findByMarker`, `findTargets`, `submitReport`, `pollReport`, `downloadReport`,
  `createCampaign`, `createAdGroup`, `createAd`, `createKeywords`, `addNegativeKeywords`,
  `setStatus`, `setBudget`, `setEndDay`, `setBid`, `uploadImage`, `listConversions`,
  `createConversion`, `sendResults`. `manager` has exactly `createAccount` and `findAccounts`.
  Constants: `platform: 'microsoft'`, `apiVersion: 'v13'`, `apiVersionSunset: null`,
  `mediaBy: 'bytes'`, `leadHook: null`. `maxResults` is not the 1,000 of design 14.2: it is the
  largest multiple of 50 of full entries that fits the gate's body of 262,144 bytes, measured by a
  named test (`autobuild/CHAIN_E.md` difference 11); number and test name stand in `WIRE_NOTES`. `hosts`:
  `campaign.api.bingads.microsoft.com`, `reporting.api.bingads.microsoft.com`,
  `clientcenter.api.bingads.microsoft.com`, `*.blob.core.windows.net`.
- **Q41.804 Every request.** JSON, `Content-Type: application/json`, ids as strings, both secrets
  as `{{secret:oauthAccessToken}}` and `{{secret:developerToken}}`, listed in `secrets`. Requests
  to `campaign.` and `reporting.` carry `CustomerId` (`ctx.managerId`) and `CustomerAccountId`
  (`ctx.accountId`); a null `managerId` there is a `TypeError`. Requests to `clientcenter.` carry
  neither. No other header (`Api-Revision` is not sent: no field we read needs it). Every `long` is text, a radius too. Several
  values in one enumeration field are one string joined with `, `, as Microsoft's own client writes them.
  A download carries no header with an id and no secret, and an address that holds `{{` is refused. Every body stays under the
  gate's 262,144 bytes, the picture too, so no operation sets `maxRequestBytes`; a contract breach is a `TypeError`. Words the `no-crm-code` check refuses stand in
  `src/vendor/words.json`.
- **Q41.805 Errors.** `src/errors.ts` turns faults and partial errors into a `WireError`. 401, 403 and
  429 decide alone; for every other status of 400 and above the body's code decides, and only without
  a known one the status. Ten numbers are used twice by different services, so the symbolic name
  (`ErrorCode`) goes before the number. The numeric code is `code`, or the symbolic one where no number is
  given. The table is data; the research document's "Error codes" gives the rest of the rows:

  | Class | Codes |
  | --- | --- |
  | `auth` | 401; 105, 109, 120, 122 |
  | `permission` | 403; 106, 1001, and names ending in `NotEnabledForCustomer` (5613 among them) |
  | `rate` | 429; 117 with `retryAfterMs` 60,000; 207 only with the name `ConcurrentRequestOverLimit` (too many reports at once), with 60,000 |
  | `policy` | 1042 and every error of type `EditorialError`; the name `PoliticalCampaignsAreNotSupported` (it has no number) |
  | `billing` | 1143, 2204; a held account shows only in `getAccount` |
  | `notFound` | 1044, 1100, 1201, 1308, 1501, 2101, 5314 |
  | `conflict` | 807, 1043, 1115, 1129, 1214, 1313, 1517, 1542, 5316, 5317 |
  | `invalid` | 1008, 1102, 1159, 4912, 5600 to 5627 except 5612 and 5613, 611274, 205, 207 and 209 without a name (address lines), and every other known code |
  | `transient` | 5xx; 0; 5612 |
  | `unknown` | no readable error |

  A `500` with a readable known code takes the class of the code: Microsoft's client expects a fault
  body there. An unlisted code in a readable error is `invalid`; with a 5xx status it is `transient`.
  Message, code and `outcome` follow design 14.1 and 14.2. An access token in a message is cut out.
  An editorial message names the refused text from `DisapprovedText` and `field` from `FieldPath`.
- **Q41.806 `accountOf`.** Reads the header `CustomerAccountId`, `AccountId` in the body, and
  `ReportRequest.Scope.AccountIds`. All present must agree, else it throws; more than one account
  in a scope throws. For `clientcenter.` the account in the body, else `ParentCustomerId`, else
  null. A download gives null. A JSON body that cannot be read throws.
- **Q41.807 Money and time zones.** `src/money.ts` turns minor units into Microsoft's decimal
  numbers and back, with `ctx.currencyDigits`, by whole-number arithmetic on the text, never by
  multiplying a float: 0.29 is 29. `src/vendor/time-zones.json` maps IANA names to Microsoft's
  names (75, in three lists: campaign, account and report spell some differently; two names have no partner) and back, all US zones but `America/Adak` among them. In a request an unknown zone is
  a `TypeError`. A read account with an unknown zone keeps Microsoft's name in `timeZone` and is
  `usable: false`. `src/vendor/languages.json` maps BCP 47 tags to Microsoft's names (`es-US` is
  `Spanish`); an unknown tag, or a language search campaigns do not take, is a `TypeError`; an empty list is sent as `All`.

### Reading

- **Q41.808 Accounts.** `listAccounts`: with `cursor` null it is `POST User/Query` and gives no
  item and a `nextCursor` with the user's id; then `POST Accounts/Search` by `UserId`, 100 a page.
  `getAccount`: `POST Account/Query`. Both ask for `AccountMode`. `managerId` is `ParentCustomerId`. `usable` is false unless
  the life cycle is `Active`, and false when `AccountMode` is there and not `Expert`. `payable`: false for `Hold`, `WriteOff` and a pause for billing; true
  for `ClearFinancialStatus`; else null. `cap` is null.
- **Q41.809 Structure.** `listObjects` and `getObject` by `Campaigns/QueryByAccountId` and
  `/QueryByIds`, `AdGroups/QueryByCampaignId`, `Ads/QueryByAdGroupId`, `Keywords/QueryByAdGroupId`
  and their `QueryByIds`. There is no paging: `nextCursor` is null and `maxResponseBytes`
  8,388,608. Campaigns are asked for **all** types with the fourteen additional fields of the research
  document: Microsoft's default shows search campaigns only, and without `LifetimeBudgetFields` and `CpvCpmBiddingScheme`
  it leaves whole campaigns out of the answer, whose spending the guard would not see. A list that is `null`,
  missing or holds `null` is an unreadable answer, never "none". Ad groups need a campaign as `parentId`, ads and keywords an ad
  group, else `TypeError`. An unknown id gives null.
  - Status: `Active`, `BudgetPaused`, `Suspended` and anything unknown are `active`; `Paused` and
    `BudgetAndManualPaused` `paused`; `Deleted` `removed`; an ad group `Expired` is `paused`.
  - Review: `Active` `approved`, `ActiveLimited` `limited`, `Disapproved` `rejected`, `Inactive`
    `pending`, else `unknown`; campaigns and ad groups `unknown`. `reviewReasons` holds what the
    same answer gives, else `[]`.
  - `endDay` is null on campaigns and set on ad groups. `sharedBudgetId` when `BudgetId` is above
    0. With `BudgetType` `LifetimeBudgetStandard` Microsoft puts the lifetime amount in `DailyBudget`:
    it goes to `lifetimeMinor`, and `dailyMinor` is null. A budget that cannot be read is null. Ads are
    asked for with all ad types but `Image`, which Microsoft reserves for the future.
- **Q41.810 `findByMarker`.** The same requests as `listObjects`; campaigns and ad groups match on
  the name, ads on the landing address, because Microsoft's ads have no name. Case-sensitive.
- **Q41.811 `findTargets`.** Not possible in one request. `build` makes the smallest harmless read
  (`User/Query`); `parse` answers `invalid`, `not_supported`, whatever came back. Q41.814 does it.

### Creating and changing

- **Q41.812 Campaign, ad group, ad.**
  - `createCampaign`: `POST Campaigns`, one campaign, `Status: 'Paused'`, `CampaignType: 'Search'`,
    `BudgetType: 'DailyBudgetStandard'`, own `DailyBudget`, `TimeZone` (deprecated, but required when adding; the ad
    groups' days are in it), `UseCampaignLevelDates: false`,
    `AudienceAdsBidAdjustment: -100`, `Languages`, the setting that switches Microsoft's own ad
    texts off (`ResponsiveSearchAdsSetting`), `IsPolitical` true only for the category `political`. In `BiddingScheme`, `max_clicks` has the
    `Type` `MaxClicks`; `max_conversions` and `target_cost` have `MaxConversions`,
    the second with `TargetCpa`. Another `kind` than `search` is a `TypeError`.
  - It cannot send `targeting.places`, `excludedPlaces`, `negativeKeywords`, `endDay` or
    `bid.maxClickMinor`. Each stands in `WIRE_NOTES` with the operation that does it, or that
    nothing does. The answer never claims more than an id.
  - `createAdGroup`: `POST AdGroups`, `StartDate`, `EndDate` (last day included), `Status`,
    `Network: 'OwnedAndOperatedOnly'`. Its `dailyMinor` must be null, else `TypeError`.
  - `createAd`: `POST Ads`, `Type: 'ResponsiveSearch'`, 3 to 15 headlines, 2 to 4 descriptions,
    `Path1`, `Path2`, `FinalUrls` with one address of at most 2,048 characters. `{` or `}` in it is
    a `TypeError`. `phone`, `businessName` and media are not sent and noted.
  - `uploadImage`: `POST Media`, base64, `GenericImage`. Over 76,800 bytes (the smaller of the two limits
    Microsoft names) is a `TypeError`; the limits are exported as `IMAGE_LIMITS`.
- **Q41.813 Keywords and changes.** `createKeywords`: `POST Keywords`, at most 100, one entry per
  input in order, errors by index. `addNegativeKeywords`: `POST EntityNegativeKeywords` on the
  campaign, match `Phrase`, nested errors by index. `setStatus`: `PUT` for `active` and `paused`,
  `DELETE` for `removed`, on all four kinds; ad groups, ads and keywords need `parentId`.
  `setBudget`: `PUT Campaigns` with `DailyBudget` and `BudgetType: 'DailyBudgetStandard'`; for an ad
  group a `TypeError`. A change is done only when a 2xx body **has** `PartialErrors` (`NestedPartialErrors` for `setIntent`)
  and it is `[]`, `null` or holds only `null`; one function says so. Every other body, `{}` too, is class and outcome `unknown`:
  a pause wrongly believed costs money, one wrongly doubted costs a read. Unconfirmed for the live check. `setEndDay`: one
  `PUT AdGroups` with **all** `adGroupIds`; an empty list or more than 1,000 is a `TypeError`; if
  one ad group is refused the whole answer is an error with outcome `unknown`. An end on 2 January 2050 or later is a `TypeError`, because it removes the end. `setBid`:
  `PUT Campaigns`; for an ad group a `TypeError`; an old `TargetCpa` probably stays when it is left out (noted). The other fields of the object are not sent.
- **Q41.814 Side operations: places.** `src/targeting.ts` exports `microsoftTargeting` with:
  `setTargets` (change): input `{ campaignId; targeting: WireTargeting; hasPlace: boolean }`, `POST CampaignCriterions`
  with `CriterionType: 'Targets'`, places and excluded places only, at most 100 rows; places as
  `LocationCriterion` or `RadiusCriterion` (whole kilometres 1 to 800, rounded up), excluded places
  as `NegativeCampaignCriterion`. No row at all, an excluded radius, an age or gender limit, or a
  non-empty `targets` is a `TypeError`: for the last three, search campaigns only change bids. So is a list without
  a wanted place while `hasPlace` is false: **a campaign with only excluded places runs in the rest of the world.**
  `readTargets` (read): input `{ campaignId; type: 'Location' | 'Radius' | 'LocationIntent' }`,
  because a request takes one type; output the places with their criterion ids, excluded or not, in force or not, and the intent with its criterion id.
  `setIntent` (change): `PUT CampaignCriterions` to `PeopleIn` with that id, because Microsoft adds its
  own wide intent with the first place, even when another was asked for. The order, on a paused
  campaign: `setTargets`, `readTargets`, `setIntent`, `readTargets`. A repeat sends only missing rows. `placesFileUrl` (read): `POST GeoLocationsFileUrl/Query`.
  `placesFile` (read): downloads without secrets, unpacks (GZip), reads the CSV and gives
  `{ id; label; kind; country }[]`, only active rows; its input can narrow to one country and one
  text. The file has no country column: `country` comes from the last part of the English name and is empty where that is no known
  country; such a row is always given out. It serves the search only, the id decides. All obey the rules of design 14.1, and `accountOf` reads them.
- **Q41.815 Side operations: phone.** `src/call.ts` exports `microsoftCall` with `createPhone`
  (`POST AdExtensions`, a call extension with country and number, no tracking number) and
  `attachPhone` (`POST AdExtensionsAssociations/Set`, association `Campaign`). Without them a goal
  `calls` shows no number, because the ad itself carries none.

### Figures

- **Q41.816 Submit.** `POST GenerateReport/Submit`: the `…PerformanceReportRequest` of the level,
  CSV, format 2.0, `Aggregation: 'Daily'`, own `from` and `to`, `ReportTimeZone` always sent (the
  account's, in the spelling of the report list; it only settles what today is. Whether a row is a day in UTC or in the campaign's
  zone is open, so the wire shifts nothing and notes it), no header and no footer, column names on, `ReturnOnlyCompleteData: false`, scope one
  account. `reportId` is refused above 40 characters.
- **Q41.817 Poll.** `POST GenerateReport/Poll`. `Pending` `running`; `Success` `done`; `Error`
  `failed`. `Success` without a link is `done` with `downloadUrl: null` and means **no rows**.
- **Q41.818 Download.** `GET` on the link, no secret, `maxResponseBytes` 8,388,608. An address that
  is not `https` on `*.blob.core.windows.net` is a `TypeError` with the text `unexpected_host`.
  `parse` unzips with `fflate` and reads with `csv-parse/sync` by column **name**. It stops at 64
  MiB unzipped, more than one file, or a missing column: class `unknown`, code `report_unreadable`;
  too large: `report_too_large`. A row with a foreign `AccountId` or a day outside the range is an
  error, never dropped. Every number is read with and without thousands separators. An empty value or `--` is 0, but in `Spend` it makes the
  file unreadable. `leads` is `ConversionsQualified` (rounded half
  up where Microsoft gives a fraction) at every level and never `Conversions`, which has been 0 since 2022; `valueMinor` is `Revenue`.
  Rows of the same day and id are added up.

### Results out

- **Q41.819 Goals.** `listConversions`: offline goals only. `createConversion`: `POST
  ConversionGoals`, type offline, count all, window 90 days, variable revenue in `ctx.currency`,
  enhanced conversions on, scope account; category `Purchase` for `won`, `SubmitLeadForm` for
  `qualified`. **`id` is the goal's name** (at most 100 characters), because results name the goal
  so; the numeric id is not kept. The name must be unique in the whole customer, not only in the account (5317, `conflict`).
- **Q41.820 `sendResults`.** `POST OfflineConversions/Apply`. Refused by the wire itself, with class
  `invalid`, outcome `not_applied` and these codes: `no_consent` (not `granted`), `not_supported`
  (`lost`), `bad_time`, `too_old` (over 90 days before `ctx.now`), `in_future`, `bad_value`, `currency_mismatch`, `no_match_key` (no `msclkid`, e-mail or phone; other click ids do not count). The rest is sent; `parse` works out the same refusals again and puts partial
  errors back on the right input by their index. If nothing is left the list is sent empty and the
  answer is only the refusals: no personal data leaves and `build` does not throw. A fault puts the
  same error on every sent entry. Microsoft has no field for `key`; it ignores a repeat of the same click id and time, so `at` is always sent as
  given; for entries with only a hash that is unconfirmed. This stands in `WIRE_NOTES`.
- **Q41.821 Hashing.** E-mail trimmed; before the `@` the part from the first `+` and all dots removed, for every
  domain; lower case (the rules of Microsoft's guide on website events; unconfirmed for this operation). Phone to E.164 with
  its `+`, with `libphonenumber-js`; both SHA-256, lower-case hex, with `@noble/hashes`. A phone without
  country code or an unreadable value is left out, never sent plain and never quoted in an error.
  A test searches every built request for the plain values, also URL-encoded and in base64.

### Our manager account

- **Q41.822 Creating and finding accounts.** `createAccount`: `POST Customer/Signup` with
  `Customer` (name, at most 90 characters; `Industry` = `advertiser.trade` unchanged; market; its language from the country by
  Microsoft's table), `Account` (name, currency, time zone, and `BusinessAddress` with the legal name and the address,
  the street split into lines of at most 35 characters) and `ParentCustomerId` = `ctx.accountId`. There is no
  field for `phone` and `websiteUrl`: noted.
  `PaymentMethodId` is never sent; a `billingId` that is not null is a `TypeError`. The answer is
  the account id. `findAccounts`: `Accounts/Search`, by name containing the marker, or by our
  customer id when `marker` is null, 100 a page (unconfirmed whether that finds accounts in the customers under us, so it proves nothing by
  being short); this is where the new `managerId` is read.
  `WIRE_NOTES` says: the aggregator role is needed by one page, "typically" by another; Microsoft wants the address of the payer; the new
  account can be missing from lists for 5 minutes; it can never be unlinked. Nothing in the package
  relies on the role being granted.

### Proof and documents

- **Q41.823 Fixtures and conformance.** `test/fixtures/<operation>/{build,answer,error}*.json`: each
  names `page`, `read`, `confirmed`. They are written before the code by an agent that does not
  write the code. `test/conformance.test.ts` proves for every operation and side operation: the
  three fixtures exist; `build` twice gives the same bytes; hosts, secrets and sizes are in range;
  only `effect: 'change'` changes; `accountOf` agrees with the context; `parse` survives empty,
  cut, wrong-typed and binary answers without throwing; `WIRE_NOTES` is complete. It prints the
  KAD14 table. All values are invented: no real account, token, address or phone number.
- **Q41.824 Documents.** `docs/research/advertising-wire-microsoft.md`; `docs/ARCHITECTURE.md` (the
  package, one paragraph); `docs/HOWTO.md` (raising the API version); `docs/BUILD_REPORT.md`;
  `docs/KPI_LOG.md`; `docs/DECISIONS.md` (the choices below that others meet); `THIRD_PARTY.md` if
  a file was copied; `docs/HUMAN_TODO.md` with `TADB-1`: once TADB2 has built it and test
  credentials exist, run `node tools/ads/live-microsoft.mjs` (makes a paused campaign, reads it
  back, removes it, spends nothing) and check the shapes marked unconfirmed.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD14 operations with a build, an answer and an error fixture, each naming page and date | 100 % | `pnpm test packages/ads-wire-microsoft` |
| Plain e-mail or phone in a built request | 0 | the same command |
| K6 bundle | not worse | `pnpm kpi:k6 --gate` |

K1 and K2 do not move: there is no table, procedure or job.

## What changes for people using the app

Nothing. No app imports the package. The "Ready" message carries `Deploy: nothing`: nothing new
runs until a feature key is on and the platform's variables are set. It also carries the deletion
diff reading of `autobuild/CHAIN_C.md` difference 9.

## Frozen clauses changed

None.

## Out of scope

- Sending, pacing, retries, sign-in, token refresh (TADH). Registering the platform, order of
  requests, `tools/ads/live-microsoft.mjs` (TADB2).
- **Insertion orders** (Microsoft's hard limit): `src/insertion-order.ts` is TADB2's, only with
  invoicing (design section 11). TADBS01 notes the pages it read; no code.
- Performance Max, audience and shopping campaigns; lead forms; the account property for click id tagging (TADB2); portfolio strategies and shared
  budgets; the upload of results in files; website tags; Microsoft's sandbox.

## Decisions taken by default

- **The design lets `createCampaign` carry the targeting. Microsoft cannot.** A campaign switched
  on without the second call advertises worldwide. The contract stays as it is; the second call is
  a side operation (Q41.814), as design section 11 does for other platforms. TADS and TADB2 need a
  place for follow-up requests, because `applyChange` sends one request per change and
  `AdsBinding` has no such member. **A Microsoft campaign may be set active only after `readTargets`
  shows a wanted place in force and the intent `PeopleIn`.** An excluded place is no proof. The planner must give at least one place.
- **The end day is on the ad groups**, although the budget is on the campaign: a search campaign's
  own end date is not honoured. The mirror must read the end from the ad groups, as for Meta, and
  `set_end_day` must name all ad groups.
- **No cap per click**: 611274. The planner leaves `maxClickMinor` null for Microsoft.
- **No age and gender limits**: in search campaigns they only change bids. TADK should refuse them
  for Microsoft; the wire refuses them in `setTargets`.
- **Own search pages only** at the start (`OwnedAndOperatedOnly`), and no audience network: fewer
  clicks of unknown origin. One constant to change.
- **Unknown code 0 is `transient`** as the design says, although Microsoft uses it for refusals too:
  TADH's limit on repeats ends it.
- **Many requests name the account only in the header** (ad groups, ads, keywords). Microsoft may
  not notice an object of another account of the same customer. TADS should always pass its own
  check of the object as well.
- **Download host.** The design fixes `*.blob.core.windows.net`; Microsoft says not to rely on it.
  The list stays closed, and a new host shows as `unexpected_host`, not as empty figures.
- **`leads` is `ConversionsQualified`**, the count that bidding uses, not `AllConversions`, and without a fallback:
  `Conversions` returns 0 since 2022, which would look like "no leads". The newer column is not yet open to every account, so
  TADB2's live check looks at it.
- **Places and intent in two steps** (Q41.814).
- **Housing, employment, financial services, insurance and education:** Microsoft forbids targeting these by personal traits, place among
  them, and names no exception for the size of a place. The contract has no category for the last two. `setTargets` does not see the category; TADK and TADA decide which places they may use.
- **Click ids need auto-tagging** (`MSCLKIDAutoTaggingEnabled`): on for a new account, and switched on by itself when a goal is
  made or changed. Only an older account without such a goal can have it off; TADB2 reads and sets the property.
- **`listAccounts` starts with an empty page**, because the user's id must be read first. A caller
  must follow `nextCursor` even when `items` is empty.
- **Aggregator's address.** Microsoft wants the payer's address; TADM decides which (design A23).
- **Requirement ids** 801 to 824 by the chain session's rule.
- **`csv-parse`** (MIT, no dependencies) is the design's choice for the report file.

## Screens for later

None.

## Step outline

Gates follow `autobuild/CHAIN_C.md` difference 8: the package's tests, `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check`, the track's checks and the report line `Verify: exit 0`, which
every step that changes code or tests has (`CLAUDE.md`). In TADBS14 the gate runs the phases of
`pnpm verify` itself, the tests in two halves, because the whole passes the 1,000 s limit of
`accept:run --only verify` on this machine (T18PS11a's form). The full run comes again at closing.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADBS01a | Read Microsoft's pages: common part, errors, accounts, structure, manager | design | `docs/research/advertising-wire-microsoft.md` | opus, high | opus, medium | Q41.801 |
| TADBS01b | The same: creating, changing, places, figures, results | design | the same file, complete | opus, high | opus, medium | Q41.801 |
| TADBS02 | Package and contract | build | the package, `wire.ts`, `note.ts`, `imports.test.ts`, a test that compares `wire.ts` with `wire.ts.txt`; the lines in the shared lists | sonnet, medium | opus, medium | Q41.802, Q41.803 |
| TADBS03a | Fixtures: format, loader, errors, accounts, structure, manager | test | `test/fixtures.ts`, `test/fixtures/` | opus, high | opus, medium | Q41.823 |
| TADBS03b | Fixtures: creating, changing, places, phone | test | `test/fixtures/` | opus, high | opus, medium | Q41.823 |
| TADBS04 | Request frame, errors, account, money, zones, languages | build | `request.ts`, `errors.ts`, `account-of.ts`, `money.ts`, `time-zones.ts`, `languages.ts`, `vendor/*.json` with tests | opus, high | opus, high, independent; Fable owed (credentials) | Q41.804 to Q41.807 |
| TADBS05 | Accounts, structure, marker, manager account | build | `accounts.ts`, `objects.ts`, `manager.ts` with tests | opus, high | opus, high | Q41.808 to Q41.811, Q41.822 |
| TADBS06 | Creating | build | `create.ts`, `media.ts` with tests | opus, high | opus, high, independent; Fable owed (money) | Q41.812 |
| TADBS07 | Keywords and changes | build | `keywords.ts`, `change.ts` with tests | sonnet, high | opus, high, independent; Fable owed (money) | Q41.813 |
| TADBS08 | Places and phone | build | `targeting.ts`, `call.ts` with tests | opus, high | opus, high, independent; Fable owed (money) | Q41.814, Q41.815 |
| TADBS09 | Fixtures: reports, places file, goals, results | test | the rest of `test/fixtures/`, zipped files made by a small script, hashes from another tool | opus, high | opus, medium | Q41.823 |
| TADBS10 | Figures and the places file | build | `report.ts`, `report-file.ts`, `places-file.ts`, `unpack.ts` with tests | opus, high | opus, high | Q41.814, Q41.816 to Q41.818 |
| TADBS11 | Goals and results, hashing, `maxResults` measured | build | `results.ts`, `hash.ts` with tests | opus, high | opus, high, independent; Fable owed (personal data) | Q41.803, Q41.819 to Q41.821 |
| TADBS12 | Join: exports, notes, conformance | integrate | `notes.ts`, `conformance.test.ts`, `wire` complete, the KAD14 table | opus, medium | none: TADBS13 reads the same code | Q41.803, Q41.823 |
| TADBS13 | Harden | harden | attacks by an agent that did not see the work; each finding a named test, repaired | opus, high | opus, high, independent | Q41.804 to Q41.822 |
| TADBS14 | Acceptance run | accept | licences, KPI readings, the whole of `pnpm verify` | haiku, medium | none: the gate runs it again | Q41.802, Q41.803, Q41.823 |
| TADBS15 | Documents | accept | the lines of Q41.824 | sonnet, medium | opus, medium | Q41.824 |

Order: as numbered; the needs are in `autobuild/plan.json`. Each "Fable owed" is a line in
`autobuild/FABLE_OWED.md`.
