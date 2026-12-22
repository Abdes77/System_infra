# Spec of track TADT: the wire of TikTok (`@erp/ads-wire-tiktok`)

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Design:
`docs/design/part-41.md`, sections 3 and 3.1 (TikTok), 4.4, 4.5, 4.8, 5 (row and outline of the wire
tracks), 6 (A5, A16, A21 to A25), 9 (KAD14), 11 ("Notes for tracks"), 13.3 and **14.1 and 14.2 (the
contract; it wins over this file)**. Vendor facts: `docs/research/advertising-apis-social.md`
section 2 and `docs/research/advertising-managed-accounts.md` section 4. Step ids `TADTS01` to
`TADTS15`. No migration, no online step, no procedure, no job, no screen. Branch
`claude/final-build-tadt`. Needs: nothing; the track starts on `main` as it is. The chain rules of
this track are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`.

Words:

- *Wire*: pure code that turns a common input into one HTTP request and the answer into a common
  output. It opens no connection.
- *Operation*: one `WireOperation`: `build` and `parse`.
- *Gate*: `@erp/egress`, which later sends the request and puts the credential in.
- *Smart+*: TikTok's automatic campaigns; here always the "Upgraded Smart+" paths `/smart_plus/`.
- *Business Center* (BC): TikTok's manager account, `ctx.managerId`.
- *Identity*: the name and picture an ad is shown under.
- *Instant Form*: TikTok's lead form. TikTok calls it a page, with a `page_id`.
- *Marker*: our short text in a name, by which a lost creation is found again.
- *Refusal*: a `TypeError` thrown by `build` because TikTok cannot do what the input asks (Q41.906).
- *Stage*: a part of a cursor. Some lists need several requests; each is one page (Q41.907).

## Where the track starts

What `main` has:

- `packages/egress/src/types.ts`: the gate's request. A body holds at most 262,144 bytes; secrets
  stand in path, query or header as `{{secret:<name>}}`, **never in the body**; an answer holds
  1,048,576 bytes unless asked otherwise; response header names are lower-case.
- `packages/stock`: the pattern of a small pure package (`package.json`, `tsconfig.json`, `src`,
  `test`). `vitest.config.ts` runs a package that is not in `nodePackages` in the `browser` project.
- The catalog of `pnpm-workspace.yaml` has `@noble/hashes`, `libphonenumber-js` and `fflate` (MIT).
- The checks a new package meets under `tools/checks/`: `layout`, `no-crm-code`, `no-eval`,
  `egress-only`, licences, literal text. `no-crm-code` reads code files, not JSON.

What it does not have: any `packages/ads*`, a CSV reader in the catalog, any TikTok code.

Beside this track run TADK, TADN, TADW, TADH, TADY, TADG, TADF, TADB and TADL. Do not create
`packages/ads`, `packages/ads-signals`, `packages/ads-text`, another `packages/ads-wire-*` or
`packages/server/src/advertising/`. No package of this part is imported.

Every existing file the track edits:

| File | Edit | Others with unmerged work there |
| --- | --- | --- |
| `tools/checks/layout.mjs` | `'ads-wire-tiktok'` in `expected.packages` | parts 40 and 41 |
| `.dependency-cruiser.cjs` | `'packages/ads-wire-tiktok'` in `folders`; `'packages/ads-wire-tiktok': []` in `allowed` | the same |
| `pnpm-workspace.yaml` | one catalog line, `csv-parse` 7, the same line as TADB; the later merged keeps one | part 40, TADK, TADN, TADB, TADW, TADY |
| `pnpm-lock.yaml` | what `pnpm install` writes | all |
| `docs/HUMAN_TODO.md`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md` | added lines | all |

**Not edited:** `packages/server/**`, `packages/egress/**`, `packages/config/src/features.ts`,
`.env.example`, every check, the design.

## Requirements

Ids `Q41.901` to `Q41.920`: the ninth row of the tracks table, times 100. All page references
`doc <number>` are TikTok's documentation pages. A page is read by a person at
`https://business-api.tiktok.com/portal/docs?id=<number>` and by a program, without signing in, at
`https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=<number>` (JSON; the text
is `data.content`). The writer of this spec read them there on 21 December 2026.

Every path below starts with `https://business-api.tiktok.com/open_api/v1.3`.

### The package and what holds for every operation

- **Q41.901 The package.** `packages/ads-wire-tiktok` (`@erp/ads-wire-tiktok`), only entry
  `src/index.ts`, `"sideEffects": false`, no workspace import, no Node built-in in `src`. Runtime
  dependencies: `@noble/hashes`, `libphonenumber-js`, `fflate`, `csv-parse` (`csv-parse/sync`; if
  its browser build needs a Node built-in, use its `browser/esm/sync` export). All MIT.
  `src/wire.ts` holds the two code blocks of design 14.1 and 14.2 **word for word**, in this order,
  and nothing else. `src/index.ts` exports all of `wire.ts`, `wire: AdsWire` and `WIRE_NOTES`, and
  nothing else. `test/imports.test.ts` proves the import rule; `test/wire-copy.test.ts` compares
  `wire.ts` byte for byte with the two blocks read from the design file. A mistake found in the
  contract stops that step and is reported; the copy is never changed.
- **Q41.902 The constants.** `platform: 'tiktok'`; `apiVersion: 'v1.3'`; `apiVersionSunset: null`;
  `hosts: ['business-api.tiktok.com']`; `mediaBy: 'url'`; `maxResults: 1000`. v1.3 is the newest
  version, since 15 August 2022, "available until TBD" (doc 1740578661644289). Present are:
  `listAccounts`, `getAccount`, `listIdentities`, `listObjects`, `getObject`, `findByMarker`,
  `findTargets`, `readFigures`, `createCampaign`, `createAdGroup`, `createAd`, `setStatus`,
  `setBudget`, `setEndDay`, `setBid`, `uploadImage`, `uploadVideo`, `videoState`, `listLeadForms`,
  `listLeads`, `listConversions`, `createConversion`, `sendResults`; `manager` with `createAccount`,
  `findAccounts`, `readBalance`, `moveBalance`; and `leadHook`. **Absent** (the member does not
  exist): `submitReport`, `pollReport`, `downloadReport`, `readSearchTerms`, `createKeywords`,
  `addNegativeKeywords`, `setAccountCap`, `startImageUpload`, `createLeadForm`, `subscribeLeads`,
  `getLead`, `requestIdentity`, `identityState`, `closeAccount`. A test compares this list with the
  object. **Nothing is added to `AdsWire`.** Extra operations belong to later files of TADT2.
- **Q41.903 Every request.** Header `Access-Token: {{secret:oauthAccessToken}}`, `secrets:
  ['oauthAccessToken']`, never in the body or the URL. `GET` puts arrays and objects as JSON text in
  the query; `POST` sends `application/json`. A body over 262,144 bytes is refused. Ids are text
  everywhere, never numbers. `maxResponseBytes` is set only where Q41.912, Q41.915 and Q41.917 say
  so. Amounts leave as decimal numbers made from the minor units with `currencyDigits` by integer
  arithmetic, never by dividing a float, and come back the same way. An amount that TikTok states
  with more decimals than the currency has is rounded **up** for spending and budgets, down for a
  balance that can be taken back. The table of digits (doc 1772544628718594) says that TikTok gives
  HUF, IDR, TWD and others its own precision: an amount TikTok cannot state exactly is refused
  (`amount_precision`).
- **Q41.904 Reading an answer.** TikTok answers 200 with an error in `code`, so `code` decides, and
  the HTTP status only when the body cannot be read. `code` 0 with a missing required field is class
  `unknown`. `outcome` is `unknown` for `transient` and `unknown`, else `not_applied`. An answer
  that confirms **part** of a change is never a success: Q41.911. Whole numbers of 16 digits and
  more are read without loss (`JSON.parse` with the reviver's `context.source`, tested in both test
  projects). Unknown statuses, reviews and budgets follow the design: `active`, `unknown`, `null`.
  `parse` never throws, whatever the bytes are.
- **Q41.905 The error table.** `src/errors.ts`, one table from code to class. The source is doc
  1737172488964097; it **corrects the design** in three places, marked *:

  | Class | Codes |
  | --- | --- |
  | `auth` | 40101 to 40106, 40110; HTTP 401 without a readable body |
  | `permission` | 40001, 40113, 40118, 40119, 40124, 40125 |
  | `rate` | 40100, 40132, 40133 and 40016* ("requests too frequent"; the design has it as `quota`); `retryAfterMs` 300,000, because TikTok asks for five minutes after the limit per minute |
  | `quota` | 40502 (most ads reached) |
  | `policy` | 40065 |
  | `billing` | no code is documented; see Decisions |
  | `invalid` | 40000, 40002, 40006, 40008, 40010, 40011, 40051, 40053, 40700; 40900 to 40915 except those named below |
  | `notFound` | 40007, 40300, 40301. The design's 40044 is not on the page* |
  | `conflict` | 40050 (repeated request), 40202, 40911 (file name taken). The design's 40042 is not on the page* |
  | `transient` | 40201, 40901, 40902, 40903, 40913, 50000, 50002, 51305, 60001, every other 5xxxx; HTTP 5xx |
  | `unknown` | every other code, 20001 (partly done), an unreadable body |

  `code` is TikTok's code as text; `message` and `field` are cut and cleaned as the contract says.
  TADTS01 reads the page again and corrects the table where the page says otherwise.
- **Q41.906 Refusals.** What the contract allows and TikTok cannot do is refused in `build`, before
  any request: `new TypeError('ads-wire-tiktok: <code>: <field>', { cause })`, where `cause` is a
  complete `WireError` of class `invalid`, outcome `not_applied`, with the same `code` and `field`.
  So a caller can treat it as an answer. The codes of this package are: `not_supported`,
  `place_radius`, `place_excluded`, `place_missing`, `age_range`, `restricted_targeting`,
  `political_not_allowed`, `bid_not_supported`, `text_not_supported`, `emoji`, `too_long`,
  `lead_form_missing`, `identity_missing`, `identity_shape`, `video_missing`, `cover_missing`,
  `amount_precision`, `amount_zero`, `range_too_long`, `ad_group_count`, `industry_needed`,
  `too_many`, `body_too_large`, `cursor`. Each has a test. Nothing the input asked for is ever left
  out silently, except `businessName` (Q41.910).
- **Q41.907 Cursors with stages.** A cursor is text: a stage name, then its values. Where a list
  needs several requests, one page is one request and may hold **no rows and still a `nextCursor`**;
  a caller stops only at `nextCursor: null`. A cursor the package did not make is refused
  (`cursor`). A list never returns the cursor it was given, except `listLeads` while it waits.
- **Q41.908 `accountOf`.** From the finished request alone: `bc_id` for `/bc/*` and
  `/advertiser/balance/get/`; else `advertiser_id`, or the single entry of `advertiser_ids`, from
  the query or the body; null for `/bc/get/`. `/event/track/` names no account, only an event set:
  null. Two different `advertiser_id`s, two `bc_id`s, or a list of several accounts throws. A
  transfer names our Business Center **and** the account that gets the money: the answer is the
  Business Center, as `ctx.accountId` is for manager operations. Tests run it over the request of
  every operation and over tampered copies.

### Accounts and identities

- **Q41.909 Accounts and identities.**
  - `getAccount`: `GET /advertiser/info/` with `advertiser_ids: [ctx.accountId]` (doc
    1739593083610113). `usable` only for `STATUS_ENABLE`; every other status, in review or rejected
    after creation included, is false. `payable` null, `cap` null. `managerId` is `owner_bc_id` or
    `ctx.managerId`.
  - `listAccounts` with a `ctx.managerId`: as `manager.findAccounts` with `marker: null`. Without
    one, in stages: `GET /bc/get/`, then for each Business Center `GET /bc/asset/get/` with
    `asset_type: 'ADVERTISER'` (doc 1739432717798401, at most 50 rows), then one
    `GET /advertiser/info/` per account. Rows come only from the last stage. TikTok's own list,
    `/oauth2/advertiser/get/` (doc 1738455508553729), needs the app's secret in the query, and
    `WireSecretName` has no name for it: not used (see Decisions).
  - `listIdentities`: `GET /identity/get/` (doc 1740218420781057), 100 rows, in stages by
    `identity_type`, because paging is right only with a type: `TT_USER`; `BC_AUTH_TT` when there is
    a `managerId` (sent as `identity_authorized_bc_id`); `CUSTOMIZED_USER`. `AUTH_CODE` belongs to
    single posts of others and is left out. An identity whose `available_status` is present and not
    `AVAILABLE` is left out. `kind` is `identity`.
  - **The text of an identity id** is `<identity_type>:<identity_id>` and for `BC_AUTH_TT`
    `<identity_type>:<identity_id>:<bc_id>`, because an ad needs all three and the contract has one
    field. `ctx.identityId` takes the same text; anything else is `identity_shape`.

### Creating

- **Q41.910 Campaign, ad group, ad: created stopped unless told otherwise.** TikTok creates all
  three **active** when `operation_status` is left out ("Default value: `ENABLE`", docs
  1843312852800706, 1843314887930946, 1843317390059522). So it is always sent, `DISABLE` for
  `paused` and `ENABLE` for `active`, and a test reads every create request for it.
  - **Repeats.** Campaign and ad group need a `request_id`, "a string representation of a 64-bit
    integer", and TikTok creates once per value. It is made from the contract's `requestId`: the
    first 8 bytes of its SHA-256 with the top bit cleared, as a decimal number; 0 becomes 1. The ad
    has **no** such field: after a lost answer only `findByMarker` tells whether it exists, and
    `WIRE_NOTES.createAd` says so.
  - **Names** are at most 512 characters without emoji; Chinese, Japanese and Korean count 2.
    Longer or with emoji: refused, never cut, because the marker is at the end.
  - **`createCampaign`**: `POST /smart_plus/campaign/create/`. `kind` must be `feed`,
    `dailyMinor` not null, `negativeKeywords` empty, `localServices` false. Goal `leads`:
    `objective_type: 'LEAD_GENERATION'`; `visits` and `sales`: `'WEB_CONVERSIONS'` with
    `sales_destination: 'WEBSITE'`; `calls`: `not_supported`. Always sent: `budget_optimize_on:
    true`, `budget_mode: 'BUDGET_MODE_DYNAMIC_DAILY_BUDGET'` (at most 125 % on a day and 7 times the
    amount in a week, as the kernel counts), `budget`, and **`budget_auto_adjust_strategy:
    'UNSET'`**: `AUTO_BUDGET_INCREASE` would raise the budget by itself up to tenfold.
    `special_industries` is the categories in capitals (`HOUSING`, `EMPLOYMENT`, `CREDIT`);
    `political` is `political_not_allowed`. Start, end, bid and targeting are the ad group's and are
    checked here already, so that no campaign is made whose ad group must fail.
  - **`createAdGroup`**: `POST /smart_plus/adgroup/create/`. `dailyMinor` must be null, because the
    budget is the campaign's. Goal `leads`: `promotion_type: 'LEAD_GENERATION'`,
    `promotion_target_type: 'INSTANT_PAGE'`, `optimization_goal: 'LEAD_GENERATION'`. Goals `visits`
    and `sales`: `promotion_type: 'WEBSITE'`, `optimization_goal: 'TRAFFIC_LANDING_PAGE_VIEW'`, or
    `'CLICK'` for `max_clicks`. `billing_event` is `CPC` for `CLICK`, else `OCPM`. Placement:
    `placement_type: 'PLACEMENT_TYPE_NORMAL'`, `placements: ['PLACEMENT_TIKTOK']`.
  - **Bid.** `BID_TYPE_NO_BID` without an amount. `max_clicks` with `maxClickMinor`:
    `BID_TYPE_CUSTOM` with `bid_price`. `target_cost`: `BID_TYPE_CUSTOM` with
    `conversion_bid_price`. `max_clicks` for leads, `target_cost` without an amount, or
    `maxClickMinor` with another strategy: `bid_not_supported`.
  - **Dates.** Always `schedule_type: 'SCHEDULE_START_END'`; TikTok allows no later change from an
    open end to a fixed one. The end is 23:59:59 of `endDay` in `ctx.timeZone`, the start 00:00:00
    of `startDay` or `ctx.now` when that is later; both are sent as `YYYY-MM-DD HH:MM:SS` in
    **UTC**. The change uses `Intl.DateTimeFormat`, no package; days with a clock change are tested
    in both directions, also for `Etc/GMT+5` zones.
  - **Targeting.** `location_ids` from `platform` places, at least one (`place_missing`). TikTok has
    no radius and no excluded places here: `place_radius`, `place_excluded`. `languages`: the BCP 47
    language part, from a table in `src/vendor/words.json`; unknown is refused. Ages: only spans
    that are a union of 18-24, 25-34, 35-44, 45-54 and 55+ (`age_range`); 13 to 17 is never sent.
    `interest` targets go to `interest_category_ids`, `audience` to `audience_ids`, all others are
    `not_supported`. With age, gender or targets `targeting_optimization_mode` is `MANUAL`, because
    TikTok **silently ignores** them in the automatic mode; else `AUTOMATIC` with
    `suggestion_audience_enabled: false`. With a restricted category any age, gender or target is
    `restricted_targeting`.
  - **`createAd`**: `POST /smart_plus/ad/create/`. Each video becomes one `creative_list` entry of
    format `SINGLE_VIDEO` with a cover: the first image of the same ratio, else the first image;
    none is `cover_missing`. No video is `video_missing`: a picture-only ad needs a piece of music
    (`music_id`), which the contract cannot carry. At most 50 entries. `ad_text_list` from
    `primaryTexts` (1 to 5). `call_to_action_list` with the one value, from `words.json`. For a lead
    campaign `page_list` with `leadFormId`, or `lead_form_missing`; else `landing_page_url_list`
    with `finalUrl`. `headlines`, `longHeadlines`, `descriptions`, `paths`, `logos` or `productIds`
    that are not empty: `text_not_supported`. `businessName` is not sent, because the identity
    carries the name; the note says so. Always sent: `ad_configuration.dark_post_status: 'ON'` and
    **`creative_auto_add_toggle: false`**, and every member of `auto_add_rule` at its "do not add"
    value for lead campaigns: else TikTok adds texts and pictures of its own that nobody checked.
  - **Both kinds of identity.** `TT_USER` and `BC_AUTH_TT` go into each entry's `creative_info`;
    `CUSTOMIZED_USER` goes into `ad_configuration`, as doc 1843317390059522 has it. The wire builds
    both and prefers none; `null` is `identity_missing`. The same page says that new accounts can no
    longer use a custom identity on TikTok itself (see Decisions). TADT2 tests it.

### Changing

- **Q41.911 Status, budget, end, bid.**
  - `setStatus`: `POST /smart_plus/campaign/status/update/`, `/smart_plus/adgroup/status/update/`,
    `/smart_plus/ad/status/update/` (docs 1843312888885314, 1843314908153858, 1843317423164482)
    with one id: `ENABLE`, `DISABLE`, `DELETE` for `removed`. `keyword` is `not_supported`.
    **TikTok answers `code` 0 also when it stopped nothing, and names the failure in
    `data.error_list`.** Success is only: our id is in the answer's list of changed ids, with the
    asked status where the answer states one, and not in `error_list`. An entry in `error_list` is
    an error with its own code and message; an answer without our id is `unknown`.
  - `setBudget`: `campaign` by `POST /smart_plus/campaign/update/`, which changes only what is sent:
    `campaign_id` and `budget`; `ad_group` by `POST /smart_plus/adgroup/budget/update/`, one entry,
    never `scheduled_budget`. The rule for part answers holds here too.
  - `setEndDay`: `POST /smart_plus/adgroup/update/` (doc 1843314894279682) with `adgroup_id` and
    `schedule_end_time` only. TikTok changes one ad group per request, so `adGroupIds` must hold
    exactly one (`ad_group_count`); the kernel allows one per TikTok campaign.
  - `setBid`: the same path, `ad_group` only (`campaign` is `not_supported`), with
    `conversion_bid_price` for `target_cost` or `bid_price` for `max_clicks` with an amount. The way
    of bidding cannot be changed at TikTok: all else is `bid_not_supported`.

### Reading

- **Q41.912 Structure.** `listObjects`, in two stages, so that campaigns made by hand in a connected
  account are seen too: first `/smart_plus/campaign/get/`, `/smart_plus/adgroup/get/` or
  `/smart_plus/ad/get/`, then `/campaign/get/`, `/adgroup/get/` or `/ad/get/`, of which rows with
  `campaign_automation_type: 'UPGRADED_SMART_PLUS'` are dropped. Rows per page 200 for campaigns and
  ad groups, 20 for ads; `maxResponseBytes` 4,194,304. `getObject` reads the Smart+ path by id;
  nothing found is `null`. `parentId`: the campaign for ad groups, the ad group for ads.
  - Status: `ENABLE` active, `DISABLE` paused, `FROZEN` and deleted objects removed. Review from the
    secondary status by a table in `words.json`; what is not in it is `unknown`. `reviewReasons`
    holds that status when it is `limited` or `rejected`; TikTok's own reasons need another request
    (`/smart_plus/ad/review_info/`, doc 1843317465695233) and are for TADT2.
  - Budget: `BUDGET_MODE_DAY` and `BUDGET_MODE_DYNAMIC_DAILY_BUDGET` give `dailyMinor`,
    `BUDGET_MODE_TOTAL` gives `lifetimeMinor`. An auto adjust strategy that is not `UNSET` gives
    `dailyMinor: null`, because the budget raises itself. An ad group below a campaign budget has
    null. `endDay` from `schedule_end_time` (UTC) in the account's zone.
  - An ad's id is `smart_plus_ad_id`, never the id of one of its creatives. `finalUrl` is the first
    landing address.
- **Q41.913 `findByMarker`.** `campaign`: `/smart_plus/campaign/get/` filtered by `campaign_name`,
  which TikTok matches loosely, so the rows are filtered again: the marker must stand in the name or
  the landing address, exactly. `ad_group` and `ad`: the list of Q41.912 under the parent, first
  stage only, filtered the same way, because TikTok has no name filter for ads. **All** matches are
  returned; an empty page with a `nextCursor` is not "nothing found".
- **Q41.914 `findTargets`.** `place`: `POST /tool/targeting/search/` (doc 1761236883355649) with
  `search_type: 'FUZZY_SEARCH'`, one keyword, `region_codes` from `country`, `placements` as above,
  `geo_types` without `ZIP_CODE`; `effect` is `read` although it is a POST. Only `ENABLED` rows; the
  label names the place, its kind and its country. `interest`: `GET /targeting/search/` (doc
  1796638342793218) with `GENERAL_INTEREST`. Other kinds are `not_supported`.
- **Q41.915 Figures.** `readFigures`: `GET /report/integrated/get/` (doc 1740302848100353),
  `report_type: 'BASIC'`, 1,000 rows, `dimensions` the id and `stat_time_day`, days in the account's
  zone, at most 30 days (`range_too_long`). Levels `account`, `campaign`, `ad_group`, `ad`; for ads
  the dimension is **`ad_id_v2`**: `ad_id` is the creative and matches nothing we made. `keyword` is
  `not_supported`. Spending is `spend`, never `billed_cost`, which leaves out credit. `leads` is
  `onsite_form` plus `form`: not `conversion`, which for our website campaigns counts page views.
  `valueMinor` is `total_complete_payment_rate`, which is, against its name, "Purchase value
  (website)". A metric given as `-` is 0 for counts; an unreadable `spend` is an error, never 0.
  `maxResponseBytes` 4,194,304.

### Media

- **Q41.916 Media.** `uploadImage`: `POST /file/image/ad/upload/` (doc 1739067433456642) and
  `uploadVideo`: `POST /file/video/ad/upload/` (doc 1737587322856449), both `UPLOAD_BY_URL` in JSON.
  `bytes` without `url` is `not_supported`. File names are at most 100 characters and unique per
  account; a taken name is `conflict`. The video answer is a list with one entry. `flaw_detect` and
  `auto_fix_enabled` are sent as false, so that TikTok changes no video. `videoState`:
  `GET /file/video/ad/info/` (doc 1740050161973250): displayable is `ready`; missing in the answer
  is `running`, because TikTok needs up to minutes to show it (the caller sets the time limit);
  present and not displayable is `failed`.

### Leads and results

- **Q41.917 Lead forms, leads, notification.**
  - `listLeadForms`: `GET /page/get/` (doc 1820826387779586), `business_type: 'LEAD_GEN'`, 100 rows;
    `active` is `PUBLISHED`. Forms are made by a person: TikTok offers only an editor for browsers.
  - `listLeads` in stages, one request each: `POST /page/lead/task/` with `page_id` makes a task
    (doc 1739052936772610); the same path with `task_id` asks for it;
    `GET /page/lead/task/download/` brings the file (doc 1739053563877378). While the task runs, the
    page is empty and `nextCursor` **equals** the cursor given: the caller waits at least 5 seconds.
    `FAILED` is `transient`. The file lives 10 minutes. `formId: null` is `lead_form_missing`. Rows
    older than `from` are dropped; ids `0` or empty are null; `created_time` is UTC. The file is
    CSV, or a zip above 10 MB: `csv-parse/sync` and `fflate`, `maxResponseBytes` 8,388,608, at most
    33,554,432 bytes unpacked, checked **before** unpacking; more is `invalid`, `too_large`. An
    error may come as JSON or as text inside the CSV: a file without the column `lead id` is an
    error. All columns but TikTok's own become `fields`, with the names as they are. `clickId` null,
    `test` false.
  - Header `x-lead-region`: `us` for accounts in a time zone of the United States, `eu` for the
    European Economic Area, Switzerland and the United Kingdom, none for others; by `ctx.timeZone`
    from `src/vendor/lead-region.json`, and for `Etc/GMT` zones by currency (USD `us`; EUR, GBP,
    CHF, SEK, DKK, NOK, PLN, CZK, HUF, RON `eu`).
  - `leadHook.read`: doc 1810521739537409, `object` 1. Per entry `routeKind: 'account'`,
    `routeId: advertiser_id`, `leadIds: [id]`, or, when the lead lies in a form library without an
    account, `routeKind: 'form'` and `page_id`. Ids are larger than JavaScript's safe numbers and
    must come out digit for digit. Anything else is null.
  - `leadHook.verify`: header `tiktok-signature: t=<seconds>,s=<hex>`, HMAC-SHA256 over
    `<t>.<raw body>` with the app secret (doc 1759978341579777), compared in constant time. A header
    that is missing, malformed or has two `s` values is false. The page describes it for account
    webhooks; for lead notifications it is marked unconfirmed. The contract gives no time, so the
    age is not checked here; TADI drops repeats by lead id.
- **Q41.918 Results.** Events API 2.0, `POST /event/track/` (doc 1771101303285761), at most 1,000
  (`too_many`).
  - `conversionId` is `crm:<event set id>` or `offline:<event set id>`. `listConversions`: stage one
    `GET /crm/list/`, stage two `GET /offline/get/`. `createConversion`: `POST /crm/create/`, name
    at most 40 characters; the answer is `crm:<id>`.
  - `crm` needs `platformLeadId` as `lead.lead_id`; event names are `qualified`, `won`, `lost`, and
    `lead_event_source` is `crm`. `offline` needs a hashed e-mail or phone and takes `won` as
    `Purchase` only. `event_id` is the result's key, `event_time` whole seconds, value and currency
    in `properties` when both exist.
  - **Personal data.** E-mail: trimmed, lower case, SHA-256 as hex. Phone: E.164 with `+` by
    `libphonenumber-js`, then SHA-256; a number that does not parse is left out. Tests hold the two
    pairs printed on TikTok's page. With consent `unknown` neither is sent, only the lead id. No
    plain address, number or part of one stands in a request, an error or a refusal; a test searches
    every built request for them.
  - A result that cannot go gets its own error in the output, in its place, and is not in the
    request: `too_old` (over 28 days before `ctx.now`), `in_future`, `no_match_key`,
    `kind_not_supported`, all class `invalid`. When none is left the body
    has an empty `data`, and the caller need not send it (as TADF does). After `code` 0
    all sent ones have `error: null`; after 20001 each sent one has an error `unknown`. A click
    id alone is `no_match_key`: TikTok takes `ttclid` only for web events, which need the address of
    the page, and the contract has none.

### The manager account

- **Q41.919 The manager.** Our Business Center is `ctx.accountId` and is sent as `bc_id`.
  - `createAccount`: `POST /bc/advertiser/create/` (doc 1739939020318721), one account per request:
    `advertiser_info` with `name` (at most 100), `currency`, `timezone`, `type: 'AUCTION'`;
    `customer_info` with `company` from `legalName` (at most 255), `industry_id` from
    `advertiser.trade`, `registered_area` from `country`; `qualification_info.promotion_link` from
    `websiteUrl` (at most 255), which an agency must send; `contact_info.number` from `phone` when
    present. `trade` is TikTok's own industry id: only digits, else `industry_needed`; the old field
    `industry` ends on 1 February 2027 and is never sent. `billingId` goes to
    `payment_info.payment_portfolio_id`; **null leaves the field out**. TikTok has **no** key
    against repeats here, so a lost answer is read back with `findAccounts` by the marker in the
    name. The new account may be in review or rejected; `usable` then stays false (Q41.909).
  - `findAccounts`: `GET /advertiser/balance/get/` (doc 1739939106470913), 50 rows,
    `filtering.keyword` the marker, rows filtered again by the marker in the name; it brings name,
    currency and time zone in one request. `usable` only for `SHOW_ACCOUNT_STATUS_APPROVED`.
  - `readBalance`: the same path with the account id as keyword; the row whose `advertiser_id` is
    exactly the account. `balanceMinor` is `account_balance`, the higher of TikTok's readings, so a
    ceiling counts too much and never too little. `payment_portfolio_type: 'SHARED'` is an error of
    class `billing`, `shared_portfolio`: the figure is then not this account's.
  - `moveBalance`: `POST /bc/transfer/` (doc 1739939095321601), `transfer_level: 'ADVERTISER'`,
    `transfer_type: 'RECHARGE'` above zero and `'REFUND'` below, `cash_amount` always positive;
    0 is `amount_zero`. `request_id` is "a 32-bit string", example `123456789`: a decimal number
    from the first 4 bytes of the SHA-256 of `requestId`, top bit cleared, 0 becomes 1. TikTok
    protects against repeats for 30 minutes and only for approved partners, so the note says: **an
    answer that is lost is never sent again**; balance and transaction list decide (design 4.4).
    Success needs `code` 0 and an entry in `transaction_infos`; else `unknown`.

### Proof and documents

- **Q41.920 Fixtures, notes, conformance, documents.**
  - Fixtures: `packages/ads-wire-tiktok/test/fixtures/<operation>/{build,answer,error}*.json`, each
    `{ source: { page, read, confirmed, note }, … }` with `page` an `https` address of the vendor
    and `read` a day. Written before the code of their operation. Ids, names and addresses in them
    are made up; no credential, only the placeholder. An operation with stages has a build and an
    answer fixture per stage; `setStatus` has the `error_list` one.
  - `WIRE_NOTES`, for each operation, manager operation and the lead hook: `page`, `read`,
    `confirmed`, `note`. What was only read and never tried is `confirmed: true` when the vendor's
    page states it, else false.
  - `test/conformance.test.ts` (KAD14): every member of `wire` has the three kinds of fixtures and a
    note; every built request uses a host of `hosts`, exactly the secrets it names, no secret in the
    body, a body within the limit; `accountOf` agrees; every `create` has its status; `parse` over
    2,000 damaged answers per operation never throws. It prints the fixture table and the share.
  - `docs/research/advertising-wire-tiktok.md` (TADTS01): per operation the path, fields, limits,
    codes, page, day, and what could not be confirmed. It also describes, for later tracks, the four
    paths this package does not have: `/identity/create/` (doc 1740654203526146),
    `/bc/account/transaction/get/` (doc 1792849810925569), `/bc/industry/get/` (doc
    1883256234796033) and `/bc/advertiser/disable/` (doc 1752349244331009).
  - `docs/ARCHITECTURE.md`: one entry. `docs/HOWTO.md`: how to follow a new TikTok version.
    `docs/DECISIONS.md`: the corrections below. `docs/HUMAN_TODO.md`, added lines:

    | Id | What the owner does |
    | --- | --- |
    | TADT-1 | Ask TikTok (a sales representative) to allow **managing** Upgraded Smart+ campaigns by API for our app and accounts; doc 1853452461203458 says it needs approval. Without it nothing can be created on TikTok |
    | TADT-2 | Each customer needs a TikTok account linked to our Business Center, or ask TikTok to let us create Organization Accounts for customers by API (doc 1855027199571138, on request only), which would spare the customer this |
    | TADT-3 | Keep the Business Center prepaid: never switch on Balance Sharing or a shared payment portfolio. The person who connects it is Admin and Finance Manager. Ask for repeat protection on transfers |
    | TADT-4 | Make the Instant Forms in TikTok's editor, per account; set up the lead notification in the developer portal with our address |
    | TADT-5 | After TADT2 is built, run once `node tools/ads/live-tiktok.mjs`: a stopped campaign is made, read, removed; nothing is spent. It confirms the shapes marked unconfirmed |

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD14 operations with a build, an answer and an error fixture, each naming page and day | 100 % | `pnpm test packages/ads-wire-tiktok` prints the table and the share |
| Requests that hold a credential value, a plain e-mail or a plain phone number | 0 | the same run |
| Creations without an explicit status; part answers read as success | 0 | the same run |
| K6 bundle | not worse than at the start (no app imports the package) | `pnpm kpi:k6 --gate` |

K1 and K2 do not move: there is no table, procedure or job. KAD14 proves the shapes against TikTok's
pages, not against TikTok; the report says so and names TADT-5.

## What changes for people using the app

Nothing. No code calls the package before TADT2. Deploy: nothing new runs until a feature key is on
and the platform's variables are set.

## Frozen clauses changed

None.

## Out of scope

- Sending, signing in, keeping tokens, pacing (TADH: 8 requests a second, 4 for new ads). Deciding
  budgets, dates or stops (TADK, TADS). Which identity, industry or form a tenant uses (TADM,
  TADT2).
- `packages/ads-wire-tiktok/src/identity.ts` and any other file of extra operations (TADT2, TADM).
- Text lengths and forbidden words (TADW). Old manual campaigns, search campaigns, catalog and app
  campaigns, posts of other people (Spark Ads by code), leads from direct messages, web pixels.
- The vendor's SDK; copying from it. Any screen; any call to TikTok's API.

## Decisions taken by default

- **Custom identities are ending; the design hopes for them.** Sections 3.1 and 14.4 say the tenant
  needs nothing, and leave open whether Smart+ accepts a name and picture. TikTok's page for this
  very call answers it: "All new ad accounts created on or after January 15, 2026 cannot create
  non-Spark Ads using Custom Identities" where TikTok itself is a placement (doc 1843317390059522);
  its help page says that since January 2026 all new campaigns must be linked to a TikTok account
  (`ads.tiktok.com/help/article/about-changes-coming-to-custom-identity`, updated March 2026). The
  wire supports both; TADT2 still tests first, and should expect "no".
- **Smart+ only.** Two pages differ on what ends on 1 January 2027: one names three objectives, one
  says no manual campaign at all can be created (doc 1853452461203458). Smart+ is right for both.
- **No objective for traffic exists in Smart+.** `visits` and `sales` both use the website
  objective and aim at page views. Aiming at sales needs a pixel (`pixel_id`,
  `optimization_event`), and `CreateAdGroupInput` has none.
- **Refusals carry a `WireError` as `cause`.** The contract wants `not_supported` as an answer but
  lets `build` only return a request or throw. The other wires should do the same.
- **`listAccounts` without the app secret.** The stages find every account inside a Business Center.
  An account outside one is missed; TikTok names those as `advertiser_ids` in the answer of the
  sign-in (doc 1739965703387137), which TADH can keep, and `getAccount` reads each.
- **Leads in three requests.** `GET /lead/get/` brings one lead per form, not a list, and there is
  no call that reads a lead by id. The file task is the only full way; stages fit it into `Page`.
- **The careful reading everywhere.** A part answer is an error; a self-raising budget is null; the
  higher balance counts; an unreadable spending is an error.
- **`billing` has no documented code.** An empty Business Center may answer 40002. The message is
  kept in full so that staff see it; TADT-5 may name a code later.
- **No emoji filter, no cutting.** TADW and TADK check texts; the wire refuses what is left.
- **`csv-parse` here too**, with the same catalog line as TADB: the repo's own CSV reader lies in a
  package this one must not import.
- **28 days for results** is the design's figure; TikTok's pages name no age. Unconfirmed.
- **The live tool belongs to TADT2**: this package must open no connection, and the design names no
  owner for the tool.
- **15 steps, the design says 13.** Reading the pages is a step of its own, and hardening too.

## Screens for later

None. This track has no row in the design's table.

## Step outline

Tier and effort are suggestions. The gates follow `autobuild/CHAIN_C.md` difference 8: the step's
own checks with `node tools/verify.mjs --only typecheck`, `lint` and `check`; the full `pnpm verify`
at acceptance and closing. In each step the fixtures of its operations are written first, by the
builder, from the vendor's page, and the review compares them with the page. Each plan's Deploy line
is: "nothing new runs until a feature key is on and the platform's variables are set".

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADTS01 | Read TikTok's pages | docs | `docs/research/advertising-wire-tiktok.md`: every operation of Q41.902 and the four extra paths, with page, day and what is open; corrections to this spec's tables noted there | opus, high | opus, medium | Q41.920 (research), Q41.905 (source) |
| TADTS02 | Package, contract, constants | build | `packages/ads-wire-tiktok` with `src/wire.ts`, `src/index.ts`, `src/notes.ts`, `src/vendor/words.json`, the import and copy tests, the lines in the shared lists | sonnet, high | sonnet, high | Q41.901, Q41.902 |
| TADTS03 | Requests, answers, errors | build | `src/{request,answer,errors,refuse,cursor,amount,account-of}.ts` with tests; the conformance test with the operations not built yet listed as open | opus, high | opus, high, independent; Fable owed (credential, account check) | Q41.903 to Q41.908 |
| TADTS04 | Accounts and identities | build | `src/accounts.ts`, `src/identities.ts` with fixtures | opus, medium | opus, medium | Q41.909 |
| TADTS05 | Structure and markers | build | `src/objects.ts`, `src/find.ts`: two stages, status, review, budget, end day, `findByMarker` | opus, high | opus, high | Q41.912, Q41.913 |
| TADTS06 | Create a campaign; days and zones | build | `src/create-campaign.ts`, `src/days.ts`, `src/request-id.ts`; clock changes both ways | opus, high | opus, high, independent; Fable owed (spending) | Q41.910 (campaign, repeats, names, dates) |
| TADTS07 | Create an ad group; targets | build | `src/create-ad-group.ts`, `src/targeting.ts`, `src/find-targets.ts`; every refusal of targeting and bid | opus, high | opus, high, independent; Fable owed (spending) | Q41.910 (ad group, bid, targeting), Q41.914 |
| TADTS08 | Media and ads | build | `src/media.ts`, `src/create-ad.ts`; both kinds of identity; nothing added by TikTok | opus, high | opus, high | Q41.910 (ad, identity), Q41.916 |
| TADTS09 | Status, budget, end, bid | build | `src/change.ts`; the `error_list` cases first | opus, high | opus, high, independent; Fable owed (a failed stop) | Q41.911 |
| TADTS10 | Figures | build | `src/figures.ts`: levels, paging, days, spending rounded up | opus, medium | opus, high | Q41.915 |
| TADTS11 | Lead forms, leads, notification | build | `src/lead-forms.ts`, `src/leads.ts`, `src/lead-hook.ts`, `lead-region.json`; long ids, zip limits, signature | opus, high | opus, high, independent; Fable owed (signature) | Q41.917 |
| TADTS12 | Results | build | `src/results.ts`, `src/hash.ts`; the vendor's printed pairs; the search for plain data | opus, high | opus, high, independent; Fable owed (personal data) | Q41.918 |
| TADTS13 | The manager and its money | build | `src/manager.ts`: create, find, balance, transfer | opus, high | opus, high, independent; Fable owed (money) | Q41.919 |
| TADTS14 | Harden | harden | by an agent that did not see the work: damaged and hostile answers, part answers, tampered requests, ids of 19 digits, odd zones and currencies, zip bombs; no operation left open in the conformance test | opus, high | opus, high, independent | Q41.903 to Q41.919, Q41.920 (conformance) |
| TADTS15 | Licences, acceptance, documents | accept | `pnpm check:licences`, `THIRD_PARTY.md` if a file was copied; `pnpm accept:run --only verify,check:selftest --strict`; KAD14 and `pnpm kpi:k6 --gate` in the report; `docs/ARCHITECTURE.md`, `HOWTO.md`, `DECISIONS.md`, `BUILD_REPORT.md`, `KPI_LOG.md`, the lines TADT-1 to TADT-5 | sonnet, medium | opus, medium | Q41.920 and all |

Order: as numbered. TADTS02 needs no page and may start while TADTS01 reads. TADTS04 to TADTS13 all
need TADTS03; TADTS07 needs TADTS06 (days), TADTS09 needs TADTS06, TADTS13 needs TADTS04. Each step
stays under about 770 lines with tests and fixtures; TADTS07 and TADTS11 are the largest, and their
planner may split them at the comma in the title. No step changes isolation, sign-in or permissions
of the app.
