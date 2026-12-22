# Spec of track TADF: the wire package for Meta (`@erp/ads-wire-meta`)

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Design:
`docs/design/part-41.md`, sections 3 and 3.1 (Meta), 4.5, 4.8, 5 (wire tracks), 9 (KAD14), 11
("Notes for tracks"), 13.3 (shared files) and **14.1 and 14.2 (the contract; it wins over this
file)**. Research: `docs/research/advertising-apis-social.md` section 1 and
`docs/research/advertising-managed-accounts.md` section 2. Step ids `TADFS01` to `TADFS16`. No
migration. Branch `claude/final-build-tadf`. Needs: `main`. The chain rules of this track are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`.

Words:

- *Wire*: a package that writes requests and reads answers, and opens no connection.
- *Operation*: one entry of `WireOperations` or `WireManager`: a `build` and a `parse`.
- *Gate*: `packages/egress`, the only way out. TADH's `sendWire` hands it a wire's request.
- *Placeholder*: `{{secret:<name>}}`, which the gate replaces by the credential.
- *Marker*: our own short code at the end of a name, by which an object is found again.
- *Dataset*: Meta's place for results (older name: pixel).
- *Results*: qualified, won and lost customers, sent to Meta's Conversions API.
- *Minor unit*: the smallest unit of a currency (cent). *Meta unit*: the unit Meta counts in.
- *Binding*: TADF2, a later track that connects this wire to the server.

## Where the track starts

On `main`: `packages/stock` (a pure package with its import test `test/imports.test.ts`), the
lists `tools/checks/layout.mjs` and `.dependency-cruiser.cjs`, `packages/egress` (the gate:
body at most 262,144 bytes, 15 s, no header `host`, `connection`, `transfer-encoding`, `upgrade`
or `te`), and in the catalog `@noble/hashes` 2.4.0 (MIT), used like in
`packages/settings-registry/src/hash.ts`. Nothing about advertising exists.

Beside this track run TADK, TADN, TADW, TADH, TADY, TADG, TADB, TADT and TADL. TADH adds
`maxRequestBytes` to the gate; this track only names it. Files edited outside
`packages/ads-wire-meta`, each by an added line:

| File | Edit |
| --- | --- |
| `tools/checks/layout.mjs` | `'ads-wire-meta'` in `expected.packages` |
| `.dependency-cruiser.cjs` | `'packages/ads-wire-meta'` in `folders`; `'packages/ads-wire-meta': []` in `allowed` |
| `pnpm-lock.yaml` | by `pnpm install` |
| the documents of Q41.728 | added sections or lines |

Part 40 and the other tracks add lines to the same lists; both sides are kept.

**Not created or edited:** any other `packages/ads*`; `packages/server/**` and the line
`packages/server` of the dependency rules (TADF2); `packages/egress/**`; `pnpm-workspace.yaml`
(nothing is missing there); `connectors/**`, `inbox/**`, `templates/crm/**`;
`tools/checks/no-crm-code.mjs`; `src/two-tier.ts` and `src/instagram.ts`, which TADF2 adds later.

## Vendor facts read for this spec

Read on developers.facebook.com on 21 December 2026. TADFS01 opens the pages again, and where a
page says something else, the page wins and the note says so. `M` stands for
`https://developers.facebook.com/documentation/ads-commerce/marketing-api`.

| Fact | Page |
| --- | --- |
| Version v27.0 came on 4 November 2026; its end is "TBD". v25.0 ends 23 February 2027. A call without a version fails | `M/marketing-api-changelog` |
| `advantage_audience` must be set on each new ad set. v26 may open the shop instead of the website unless opted out; v27 may switch on `product_extensions` unless opted out | v26.0 and v27.0 under `/documentation/development/graph-api/changelog/` |
| **`spend_cap` is read in cents and written in whole units ("23.50"). 0 means no cap.** 10 changes a day (17, subcode 1885172) | `M/reference/ad-account` |
| `POST /{business}/adaccount`: `name`, `currency`, `timezone_id`, `end_advertiser`, `media_agency`, `partner` are required. `NONE`: there is none. **`UNFOUND`: there is one, without a Page or app at Facebook.** Any other value can never be changed | `M/reference/ad-account`; `/docs/graph-api/reference/business/adaccount/` |
| Currencies without decimals at Meta: CLP, COP, CRC, HUF, ISK, IDR, JPY, KRW, PYG, TWD, VND. All others count in hundredths | `M/currencies` |
| About 480 time zones, each with a number (`TZ_AMERICA_NEW_YORK` is 7: in the page's table the number follows the name) | `/docs/marketing-api/reference/ad-account/timezone-ids` |
| A campaign's `stop_time` can only be read; the end is `end_time` of each ad set | `M/reference/ad-campaign-group`, `M/reference/ad-campaign` |
| One batch may not hold several ad sets of one campaign | the batch requests page under `M` |
| **Images: base64 `bytes` or `copy_from`, no link.** Videos: `file_url` | `M/reference/ad-account/adimages`, `/advideos` |
| Several texts in one ad (Dynamic Creative) need `is_dynamic_creative`, goal `OFFSITE_CONVERSIONS` and an empty ad set; one ad per ad set, and it cannot be archived | `M/ad-creative/asset-feed-spec/dynamic-creative` |
| Archived objects can still be read, at most 100,000 per account; deleted ones vanish from lists and from `insights?level=` | `M/best-practices/manage-your-ad-object-status` |
| **`/{page}/leadgen_forms` and `/{page}/subscribed_apps` need the token of the Page**, not of the user | the lead ads guides under `M` and the Page reference |
| Results: at most 1,000 in a request; one event over 7 days old spoils the whole request; 62 days only for `physical_store`; the same name and `event_id` within 48 hours counts once | `M/conversions-api/using-the-api`, `/parameters/server-event` |
| Limits per app and account; the wait stands in the header `x-business-use-case-usage`, in **minutes**. A budget may change 4 times an hour, an object once in 30 s | `M/overview/rate-limiting` |
| `appsecret_proof` is HMAC-SHA256 of the token with the app secret | `/docs/graph-api/guides/secure-requests` |
| `POST /{business}/client_pages` with `page_id` and `permitted_tasks`; the Page's admin must accept; many spam reports can lock our business | `/docs/business-management-apis/business-asset-management/guides/pages` |

Not found or not clear, and so open for TADFS01 and the live check: the reference of
`/me/adaccounts`; whether `/{business}/owned_ad_accounts` can be read; whether setting
`spend_cap` starts `amount_spent` again; the shape of a test lead; the rate codes of lead forms.

## Requirements

### The package

- **Q41.701 Vendor reading.** `docs/research/advertising-wire-meta.md` has one section for each
  operation of Q41.704: method and path, fields with type and limit, answer, error codes, the page,
  the day read, and what could not be confirmed. If a page cannot be opened, the step goes on from
  the research and marks the shape `confirmed: false`. Meta's SDK is under a licence we do not
  allow: nothing is copied from it.
- **Q41.702 Package.** `packages/ads-wire-meta`, name `@erp/ads-wire-meta`, shaped like
  `packages/stock`; the only dependency is `"@noble/hashes": "catalog:"`. `test/imports.test.ts`
  proves: `src` imports only relative paths inside `src` and `@noble/hashes/*`; no `node:` module.
  A second test searches `src` for `fetch(`, `XMLHttpRequest`, `Date.now`, `new Date()` without
  argument and `Math.random`, and finds none.
- **Q41.703 The contract file.** `src/wire.ts` is the two `ts` blocks of design 14.1 and 14.2, in
  this order, with one empty line between them, then `pnpm exec biome check --write` on that file.
  No header, no other change. The text is in the appendix; the SHA-256 of the finished file is
  `c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3` (biome of 21 December 2026),
  and a test holds it. A mistake found in it stops the step and is reported; the copy is not
  changed.
- **Q41.704 The entry.** `src/index.ts` exports `wire: AdsWire`, all of `wire.ts`, and `WIRE_NOTES`:
  for each operation `{ page: string; read: string; confirmed: boolean; note: string }`. It also
  exports `PAGE_TOKEN_OPERATIONS` (Q41.707). Values of `wire`: `platform` `'meta'`; `apiVersion`
  `'v27.0'`; `apiVersionSunset` `null`; `hosts` `['graph.facebook.com']`; `mediaBy` `'bytes'` (see
  "Decisions"); `maxResults` 1,000. Present in `operations`: `listAccounts`, `getAccount`,
  `listIdentities`, `listObjects`, `getObject`, `findByMarker`, `findTargets`, `readFigures`,
  `createCampaign`, `createAdGroup`, `createAd`, `setStatus`, `setBudget`, `setEndDay`, `setBid`,
  `setAccountCap`, `uploadImage`, `uploadVideo`, `videoState`, `listLeadForms`, `createLeadForm`,
  `subscribeLeads`, `listLeads`, `getLead`, `listConversions`, `createConversion`, `sendResults`; in
  `manager`: `createAccount`, `findAccounts`, `requestIdentity`, `identityState`; and `leadHook`.
  Every other optional member is absent, and a test names each. `effect` is `'read'` for list, get,
  find, read, `videoState` and `identityState`, else `'change'`.
- **Q41.705 Fixtures, KAD14.** For each operation `test/fixtures/<operation>/` holds at least one
  `build`, one `answer` and one `error` JSON file, each with `page`, `read` (the day), `confirmed`
  and `note`. `test/conformance.test.ts` runs them all, fails when an operation of `wire` has no
  file of a kind or a file lacks page or day, and prints KAD14. Expected values are written from
  the vendor's page, before the code. Tokens, ids and people in them are invented.
- **Q41.706 Vendor words.** Meta's enumerations and field names that `no-crm-code` refuses live in
  `src/vendor/words.json` and are imported (`with { type: 'json' }`). Tables:
  `src/vendor/timezones.json` (IANA name to `{ id, country }`), `currencies.json` (the list
  without decimals and all other codes) and `locales.json` (language to Meta's numbers). Each names
  its page and day. A test holds New York 7, Chicago 6, Los Angeles 1 and London 58: an account's
  zone cannot be corrected later.

### Every request and answer

- **Q41.707 Requests.** Address `https://graph.facebook.com/v27.0/...`. Header
  `authorization: Bearer {{secret:oauthAccessToken}}`; query
  `appsecret_proof={{secret:appSecretProof}}`, written plainly, never percent-encoded; both names
  in `secrets`. All other input is percent-encoded; ids are checked as digits (`act_` is added by
  the wire). Changes send JSON. One operation is one request. No token stands in a body, and no
  request asks for `access_token`. `PAGE_TOKEN_OPERATIONS` is
  `['listLeadForms', 'createLeadForm', 'subscribeLeads']`: for these the caller must supply the
  Page's token, and the proof made from it, under the same two names. Lists set `limit` so that
  the answer stays under 1 MiB: at most 100 objects, 200 forms or leads, 500 rows of figures.
  The next cursor is `paging.cursors.after`, only where `paging.next` exists.
- **Q41.708 `accountOf`.** Reads the finished request, never the input. `/act_<id>` in the path
  gives `<id>`; `/<business>/adaccount`, `/owned_ad_accounts`, `/client_pages` and the read of
  Q41.727 give the business id; an `account_id` or `act_` id in query or body counts too. Two
  different ids: throws. Else null: `/me/...`, `/search`, and objects, Pages, forms, leads and
  datasets by their own id. For every operation a test states what comes out.
- **Q41.709 Errors.** The code in the body goes before the HTTP status, because Meta answers 400
  to most things. `code` is `<code>` or `<code>/<subcode>`; `field` from
  `error_data.blame_field_specs`. `message` at most 1,000 characters, control characters removed,
  and no token in it. `outcome` is `unknown` for `transient` and `unknown`, else `not_applied`
  (for `sendResults` see Q41.726). First match wins:

  | Vendor | Class |
  | --- | --- |
  | `is_transient` true; 1; 2; -1; status 5xx without a readable body | `transient` |
  | 102, 104, 190 | `auth` |
  | 17/1885172 (cap changed too often); 3979 (code `account_limit`) | `quota` |
  | 4, 17, 32, 341, 613, 80000 to 80014 | `rate` |
  | 3980; 3, 10, 200 to 299 | `permission` |
  | 368 and the policy subcodes | `policy` |
  | the payment subcodes found in TADFS01 | `billing` |
  | 803, 100/33 | `notFound` |
  | 506 | `conflict` |
  | 100, 1885650, 1885272, 1487901, 1487033, 1487506, 2635 and other 4xx with a code | `invalid` |
  | anything else, or an answer that cannot be read | `unknown` |

  `retryAfterMs`: the greatest `estimated_time_to_regain_access` of the header, times 60,000;
  else 613/1487632 one hour, 613/4841018 30 s, 17/2446079 300 s; else null. A missing required
  field in a good answer is class `unknown`, outcome `unknown`. `parse` never throws: 5,000 broken
  answers (cut, wrong types, wrong bytes, an empty body) prove it.
- **Q41.710 Money.** Amounts cross in minor units (`ctx.currencyDigits`); `src/money.ts` turns them
  into Meta's unit and back with whole numbers only. Writing rounds **down**; a budget or bid that
  becomes 0 throws `TypeError`, and so does a currency not in the table. Reading a budget is exact;
  one that cannot be read is null. `spend` and values come as decimal text and are parsed as text;
  a remainder of `spend` rounds up. Tests cover USD, JPY, HUF, TWD and JOD in both directions.
- **Q41.711 Time and ids.** `src/time.ts` turns a day and `ctx.timeZone` into the instant 23:59:59
  (end) or 00:00:00 (start) with its offset, also on days when the clock changes. A start day that
  is today or past, by `ctx.now`, is left out: Meta starts at once. An id never becomes a
  JavaScript number, also where Meta sends it as a bare number of 17 digits; a test proves it.

### Reading

- **Q41.712 Accounts and Pages.** `listAccounts`: `/me/adaccounts`; `getAccount`: `/act_<id>`.
  `usable` is true for `account_status` 1, 3, 8, 9 and 201, unless `user_tasks` is there and has
  neither `MANAGE` nor `ADVERTISE`. `payable`: false for status 3 or 8; true when `funding_source`
  is set; else null. `cap`: null when `spend_cap` is absent or `"0"`, else `spend_cap` and
  `amount_spent`. `managerId` is the owning business, or null. `listIdentities`: `/me/accounts`,
  only Pages with the task `ADVERTISE`, kind `page`.
- **Q41.713 Objects.** `listObjects`, `getObject` and `findByMarker` for `campaign`, `ad_group`
  (ad set) and `ad`; `keyword` throws `TypeError`. Without `parentId` the list hangs on the
  account, else on the parent. Status: `ACTIVE` active, `PAUSED` paused, `ARCHIVED` and `DELETED`
  removed, unknown **active**. Review, from `effective_status`: `DISAPPROVED` rejected;
  `PENDING_REVIEW` and `IN_PROCESS` pending; `WITH_ISSUES` limited; `ACTIVE`, `PAUSED` and
  `PREAPPROVED` approved; else `unknown`. `reviewReasons` from `ad_review_feedback` and
  `issues_info`. `endDay` is the day of `end_time` in `ctx.timeZone`. `finalUrl` is the link of the
  creative. `getObject` gives null for class `notFound`. `findByMarker` reads archived objects too,
  and `parse` keeps only what really holds the marker in name or link; a page without a hit still
  returns the cursor.
- **Q41.714 Places and interests.** `findTargets`: `/search` with `adgeolocation` for places and
  `adinterest` for interests; any other facet throws `TypeError`, because Meta has none of them
  here. Place ids are ours: `country:US`, `region:US:3847`, `city:US:2430536`, `zip:US:94304`; the
  label names region and country.
- **Q41.715 Figures.** `readFigures`: `/act_<id>/insights` with `level`, `time_range`,
  `time_increment=1`, `action_attribution_windows=["7d_click","1d_view"]` in every request; figures
  of archived objects are included. `clicks` is `inline_link_clicks`, `leads` the action `lead`,
  `valueMinor` the value of the purchase action; an absent number is 0, but a row without day, id
  or `spend` makes the answer class `unknown`. `level` `keyword` throws. "Too much data"
  (100/1487534) is `invalid` with code `100/1487534`, so the caller asks for fewer days.

### Creating

- **Q41.716 Campaign.** `POST /act_<id>/campaigns`, always `status: PAUSED`, `buying_type`
  AUCTION, `is_adset_budget_sharing_enabled` 0, `special_ad_categories`. Goal: `leads` and `calls`
  are `OUTCOME_LEADS`, `sales` and `visits` `OUTCOME_TRAFFIC`. `kind` other than `feed`,
  `dailyMinor` null, a name without the marker, `negativeKeywords` or `localServices` in use: each
  throws `TypeError`. The end day is not sent here (Meta has no field); the ad sets carry it.
- **Q41.717 Categories, the second net.** `housing` is `HOUSING`, `employment` `EMPLOYMENT`,
  `credit` `FINANCIAL_PRODUCTS_SERVICES`; `special_ad_category_country` holds the countries of the
  places; with radius places only, the country of the account's time zone. `political` throws.
  With a category, campaign and ad set throw on an age, a gender, an excluded place, a zip, or a
  radius under 25 km. No category: Meta's value for none is sent, never nothing.
- **Q41.718 Ad set.** `POST /act_<id>/adsets`: `billing_event` IMPRESSIONS, `end_time` always,
  `targeting_automation.advantage_audience` 0 always, no budget (`dailyMinor` not null throws).
  Leads: `ON_AD`, `LEAD_GENERATION`, the Page. Calls: `PHONE_CALL`, `QUALITY_CALL`, the Page.
  Sales and visits: `WEBSITE`, `LINK_CLICKS`. Without the Page (`identityId` null) leads and calls
  throw. Radius in kilometres, 1 to 80. Ages 18 to 65. At least one place, else it throws. A
  language without a number in `locales.json` drops the limit by language altogether: showing to
  more people is right, showing to the wrong ones is not. The shop is opted out.
- **Q41.719 Ad.** `POST /act_<id>/ads` with the creative inside: one request. Exactly one headline
  and one primary text, at most one description, and either one image, or one video with one image
  as its still. **More of any: `TypeError`; nothing is dropped silently.** No description sends one
  space, so that Meta does not take a text from the website. `paths`, `longHeadlines`, `logos` and
  `productIds` in use throw; `businessName` is not sent, because Meta shows the Page's name.
  A lead form takes the link `https://fb.me/`, and only the buttons Meta
  allows there (`SIGN_UP`, `GET_QUOTE`, `LEARN_MORE`; every other becomes `LEARN_MORE`). A phone
  gives `CALL_NOW` with `tel:`. All creative changes by Meta that can be switched off are switched
  off by name, `product_extensions` among them: what is shown is what was checked.
- **Q41.720 Media.** `uploadImage`: `POST /act_<id>/adimages`, JSON with `name` (with ending) and
  base64 `bytes`; `maxRequestBytes` 6,291,456; `bytes` null, or a body over that limit (about
  4.7 MB of image), throws. The answer's `hash` is the id. `uploadVideo`: `/advideos` with
  `file_url`. `videoState`: `ready`, `failed` for `error`, else `running`.

### Changing

- **Q41.721 Status and budget.** `setStatus`: `ACTIVE`, `PAUSED`, and `ARCHIVED` for `removed`, so
  that its figures stay readable. `setBudget`: `daily_budget` on the campaign; kind `ad_group`
  throws (one budget per campaign, design A6).
- **Q41.722 End day.** `setEndDay` sends `end_time` to **one** ad set: `adGroupIds` must hold
  exactly one id, else `TypeError`. The answer's id is that ad set. The binding calls it once per
  ad set. A run that breaks off leaves the others at their earlier end.
- **Q41.723 Bid.** Creating: `max_clicks` and `max_conversions` are `LOWEST_COST_WITHOUT_CAP`;
  with `maxClickMinor` (only for sales and visits) `LOWEST_COST_WITH_BID_CAP`; `target_cost` is
  `COST_CAP`. The strategy stands on the campaign, the amount (`bid_amount`) on the ad set. `setBid`
  on an ad group sends the new amount; on a campaign it can only take the cap away. Any other
  combination throws.
- **Q41.724 Account cap.** `setAccountCap` sends `spend_cap` = `spentMinor` + `moreMinor`, as
  decimal text in whole units, rounded down. Negative or broken numbers throw. **0 is never sent,
  because 0 means no limit:** the smallest amount is sent instead. No operation sends
  `spend_cap_action`. Tests: 23.50 USD is `"23.50"`, not `2350`; JPY without decimals; 0 and 0.

### Leads and results

- **Q41.725 Leads.** `createLeadForm`: `POST /<page>/leadgen_forms` with the questions
  (`message` is an open question), privacy address, headline and description, and a thank-you page
  that opens `thankYouUrl`; `notify` not null throws. `subscribeLeads`: `subscribed_fields=leadgen`.
  `listLeads`: `/<form>/leads` with a filter on `time_created` at or after `from` (a UTC instant,
  or a day, which counts from 00:00 in `ctx.timeZone`); `formId` null throws. `getLead` gives null
  for `notFound`. `clickId` is null: Meta sends none. `leadHook.verify`: header
  `x-hub-signature-256`, `sha256=` and HMAC-SHA256 over the raw bytes, compared in constant time; a
  missing, short or upper-case header, another prefix or an empty secret is false and never throws.
  `read`: `routeKind` `page`, one entry per Page with all its leads; other changes are ignored; null
  when there is no lead.
- **Q41.726 Results.** `sendResults`: `POST /<dataset>/events`; `conversionId` is the dataset.
  `event_id` is `key`, `event_time` the seconds of `at`.

  | Result | What is sent |
  | --- | --- |
  | with `platformLeadId` | `action_source` `system_generated`, `event_source` `crm`, `lead_event_source` `ERP`, names `qualified`, `converted`, `lost`; `lead_id` in digits, not hashed |
  | without, `qualified` | `Lead`, `action_source` `other` |
  | without, `won` | `Purchase` with currency and value; without value the own name `won` |
  | without, `lost` | refused: `invalid`, `not_supported` |

  Older than 7 days by `ctx.now`: refused, `invalid`, `too_old`. In the future: `invalid`,
  `in_future`. Without lead id, `fbclid`, e-mail or phone: `invalid`, `no_identifier`. A result with
  `consent` `unknown` is sent; whether it may be is the caller's rule. Refused results are not in
  the body, and `parse` names them again from the input, in input order. If all are refused, the
  body has an empty `data` and the caller need not send it.
  E-mail: trimmed, lower case; phone: only numbers that start with `+`, digits only; both SHA-256 as
  hexadecimal text by `@noble/hashes`. **Plain text of either never stands in address, header, body
  or error**; a test searches for it. Meta's example must come out: `john_smith@gmail.com` is
  `62a14e44f765419d10fea99367361a727c12365e2520f32218d505ed9aa0f62f`, `16505551212` is
  `e323ec626319ca94ee8bff2e4c87cf613be6ea19919ed1364124e16807ab3176`. `fbc` is
  `fb.1.<milliseconds of at>.<fbclid>`, unless the value begins with `fb.`; letters keep their
  case. An error of the whole request goes to every sent result, with outcome `unknown`: Meta may
  have taken the valid ones, and sending again is safe for 48 hours. `listConversions` and
  `createConversion`: `/act_<id>/adspixels`. An account that has a dataset already (6200, 6202) is
  `conflict`. More than 1,000 results throw.

### Our manager account

- **Q41.727 Manager.** `ctx.accountId` is our business.
  - `createAccount` is route A: `POST /<business>/adaccount` with `name`, `currency`,
    `timezone_id`, `end_advertiser` `UNFOUND`, `media_agency` `UNFOUND`, `partner` `NONE`.
    **`identityId` is never sent as `end_advertiser`**, because that can never be changed. TADFS01
    confirms `UNFOUND` on Meta's page once more. A `billingId` of null leaves the billing fields
    out; `group:<digits>` sends `invoice` true and that `invoice_group_id`; any other text sends
    `invoice` true only. Meta asks for no trade and no address: `advertiser` is not sent. A time
    zone or currency not in the tables throws.
  - `findAccounts`: `/<business>/owned_ad_accounts`, marker compared by `parse`.
  - `requestIdentity`: `/<business>/client_pages`, `permitted_tasks` `ADVERTISE` and `ANALYZE`.
  - `identityState`: one read of the business with `client_pages` and `pending_client_pages`
    inside: `granted`, `pending` or `none`. If the Page is not there and a list goes on, the answer
    is an error, class `unknown`, code `list_truncated`, never `none`: else we would ask again and
    look like spam.
  - Nothing else is added to `AdsWire`.

### Documents

- **Q41.728 Documents.** `docs/ARCHITECTURE.md` (package list, a section "Wire: Meta");
  `docs/HOWTO.md` ("Move the Meta wire to a new API version"); `docs/BUILD_REPORT.md`;
  `docs/KPI_LOG.md`; `docs/HUMAN_TODO.md`, two lines: `TADF-1`: after TADF2 is merged and Meta has
  approved the app, `node tools/ads/live-meta.mjs` (TADF2 builds it), which must answer every
  operation with `confirmed: false` and the open points above, the count of `amount_spent` after a
  cap change first; it spends nothing. `TADF-2`: read the changelog when Meta names an end day for
  v27.0.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD14, Meta: operations with a build, an answer and an error fixture, each with page and date | 100 % | `pnpm test packages/ads-wire-meta` prints it |
| K6 bundle | not worse than at the start (no app imports the package) | `pnpm kpi:k6 --gate` |

K1 and K2 do not move: there is no table, procedure or job.

## What changes for people using the app

Nothing. Deploy: nothing new runs until a feature key is on and the platform's variables are set.

## Frozen clauses changed

None.

## Out of scope

- Sending anything: gate, tokens, pacing, repeats (TADH); accounts, jobs, the live check (TADF2).
- Whether a budget, text or plan is allowed (TADK, TADS, TADW). The nets of Q41.717 and Q41.724 are
  the last ones, not the rule.
- Meta's 2-Tier route and the Instagram account made from a Page (TADF2, design section 11).
- Instagram without a Page, WhatsApp, shops, catalogues, carousels, Dynamic Creative, own audiences.
- Comparing Meta's figures with another platform's: never (design A21).

## Decisions taken by default

- **Requirement numbers** Q41.701 to Q41.728: the coordinator's range for TADF.
- **`mediaBy` is `bytes`, where the design says `url`.** Meta's image endpoint takes no link. The
  frozen type allows it. TADH's larger body then serves Meta too, and TADF2 hands over bytes.
- **The Page's token travels under `oauthAccessToken`.** `WireSecretName` has no name for it and the
  contract does not change. `PAGE_TOKEN_OPERATIONS` tells TADH and TADF2 when.
- **One text variant per ad.** The design's length table allows five. Meta's way for several needs a
  dataset, one ad per ad set and an ad that cannot be archived. TADF2 makes one ad per variant,
  which text tests (TADX) need anyway.
- **One ad set per `setEndDay`.** The contract speaks of the whole campaign in one request; Meta has
  no such request.
- **The cap.** Meta's page can be read in two ways: `amount_spent` may start again when a cap is
  set. Then "spent plus more" allows more than meant. So TADF2 reads the account back after every
  change; if `spentMinor` fell, it sets the cap again with the new `spentMinor`.
- **`sales` runs as traffic.** Meta's sales objective needs a dataset and an event, and the common
  input has neither. Results still go to the dataset.
- **Results up to 62 days old** (design: "store events") never apply: `WireResult` has no mark for a
  sale in a shop. The limit is always 7 days.
- **`removed` is `ARCHIVED`**, because deleted objects vanish from the figures. The 100,000 per
  account are noted in `WIRE_NOTES`.
- **`media_agency` is `UNFOUND`**: there is an agency, us, and it has no Page yet. It can be changed
  later.
- **Phone numbers without `+` are not guessed** and not hashed; `libphonenumber-js` is not needed.
- **Amounts in HUF, TWD and like currencies** may be read back lower than asked, because Meta has no
  decimals there. `WIRE_NOTES` says so, and the binding must not repeat the change for it.
- **`wire.ts` after formatting.** `pnpm lint` formats the package, so "word for word" means the
  design's blocks after biome. All wires and TADS get the same bytes this way.
- **Existing code.** Searched in design 13.2: Meta's SDK opens connections and has a licence outside
  our list. Hashing is `@noble/hashes`. The rest is specific to this contract.
- **Sixteen steps** against the design's fourteen: the fixtures come before the code, and changes of
  money have a step of their own for the independent review.

## Screens for later

None.

## Step outline

Gates follow `autobuild/CHAIN_C.md` difference 8: `pnpm test packages/ads-wire-meta` plus `node
tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and the report line
`Verify: exit 0`. From TADFS03 on, the conformance run lists operations not built yet as open; each
build step closes its own, and TADFS12 ends with none.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADFS01 | Read Meta's pages | docs | `docs/research/advertising-wire-meta.md`, with the open points and `UNFOUND` | opus, high | opus, medium: opens the pages and compares | Q41.701 |
| TADFS02 | Package and contract | build | `package.json`, `tsconfig.json`, `src/wire.ts`, `src/index.ts` with the constants, import and hash tests, the shared lists | sonnet, medium | sonnet, medium | Q41.702, Q41.703 |
| TADFS03 | Fixtures and the run over them | test | `test/fixtures/**` for all operations, `test/conformance.test.ts`, `src/vendor/*.json` | opus, high | opus, medium: compares with the pages | Q41.705, Q41.706 |
| TADFS04 | Requests, errors, money, time, account | build | `src/{request,errors,money,time,json,account-of}.ts` with tests | opus, high | opus, high, independent; Fable owed | Q41.707 to Q41.711 |
| TADFS05 | Reading accounts, Pages, objects | build | `src/{accounts,objects}.ts` | opus, medium | opus, medium | Q41.712, Q41.713 |
| TADFS06 | Targets, campaign, ad set, categories | build | `src/{targeting,campaign,ad-group}.ts` | opus, high | opus, high | Q41.714, Q41.716 to Q41.718 |
| TADFS07 | Ad and media | build | `src/{ad,media}.ts` | opus, high | opus, high | Q41.719, Q41.720 |
| TADFS08 | Status, budget, end day, bid, cap | build | `src/change.ts`; tests with odd amounts and currencies | opus, high | opus, high, independent; Fable owed | Q41.721 to Q41.724 |
| TADFS09 | Figures | build | `src/figures.ts` | opus, medium | opus, medium | Q41.715 |
| TADFS10 | Lead forms, leads, hook | build | `src/{leads,lead-hook}.ts`; forged and cut signatures | opus, high | opus, high, independent; Fable owed | Q41.725 |
| TADFS11 | Results | build | `src/{results,hash}.ts`; the search for plain text | opus, high | opus, high, independent; Fable owed | Q41.726 |
| TADFS12 | Manager account; the entry complete | build | `src/manager.ts`, `WIRE_NOTES`, `PAGE_TOKEN_OPERATIONS`; KAD14 at 100 % | opus, high | opus, high, independent; Fable owed | Q41.704, Q41.727 |
| TADFS13 | Harden | harden | by an agent that did not see the work: inputs that change the address or the account, placeholders in names and ids, broken answers, huge numbers, clock changes, mixed results; each finding a named test, repaired | opus, high | opus, high, independent; Fable owed | Q41.707 to Q41.727 |
| TADFS14 | Licences | docs | `pnpm check:licences`; `THIRD_PARTY.md` if a file was copied (none is expected) | sonnet, medium | sonnet, medium | Q41.701, Q41.702 |
| TADFS15 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest --strict`; KAD14 and K6 in the report | sonnet, high | sonnet, medium | all |
| TADFS16 | Documents | docs | the lines of Q41.728 | sonnet, medium | sonnet, medium | Q41.728 |

Order: as numbered. TADFS05 to TADFS12 need only TADFS04 and touch different files; run them one
after the other all the same, because each closes entries of `src/index.ts`. The reviewer of
TADFS04 examines credentials in a request and `accountOf`; of TADFS08 the unit, the rounding and
the 0 of the cap; of TADFS11 that nothing plain leaves; of TADFS12 that no permanent value is sent.

## Appendix: `src/wire.ts` before formatting

Copied from design 14.1 and 14.2. If it differs from the design, the design wins.

```ts
export type AdsPlatform = 'google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin' | 'amazon';

/** A credential the server adds at the gate. Written in a URL path, query or header as {{secret:<name>}}. */
export type WireSecretName = 'oauthAccessToken' | 'developerToken' | 'clientId' | 'appSecretProof';

/** The members of the gate's EgressRequest, with the secrets by name only. */
export interface WireRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Absolute https URL on one of the package's `hosts`. */
  url: string;
  headers: Readonly<Record<string, string>>;
  /** At most 262 144 bytes, or `maxRequestBytes`. */
  body?: string | Uint8Array;
  /** Exactly the placeholders used in url and headers. */
  secrets: readonly WireSecretName[];
  /** Only `uploadImage` sets it. At most 6 291 456. */
  maxRequestBytes?: number;
  /** Default 1 048 576, at most 8 388 608. */
  maxResponseBytes?: number;
}

export interface WireResponse {
  status: number;
  /** Lower-case names. */
  headers: Readonly<Record<string, string>>;
  body: Uint8Array;
}

export type WireErrorClass =
  | 'auth' // the token is not valid: sign in again
  | 'permission' // signed in, but not allowed here (also: our app lacks access)
  | 'rate' // too many calls: wait and repeat
  | 'quota' // the day's or account's quota is used up
  | 'policy' // the platform's advertising rules
  | 'billing' // no way to pay, or the account is held for payment
  | 'invalid' // our input is wrong
  | 'notFound'
  | 'conflict' // it exists already, or changed meanwhile
  | 'transient' // the platform's fault: may work later
  | 'unknown';

export interface WireError {
  class: WireErrorClass;
  /** The vendor's code as text, at most 100 characters. */
  code: string;
  /** The vendor's message, at most 1 000 characters, control characters removed. */
  message: string;
  retryAfterMs: number | null;
  /** The field or object it names, or null. */
  field: string | null;
  /** 'not_applied' only when the platform certainly did nothing; else 'unknown'. */
  outcome: 'not_applied' | 'unknown';
}

export type WireAnswer<T> = { ok: true; value: T } | { ok: false; error: WireError };

export interface WireContext {
  /** The platform's account id. For manager operations: our manager account's id. */
  accountId: string;
  /** Google's login customer, Microsoft's customer id, TikTok's Business Center; else null. */
  managerId: string | null;
  /** ISO 4217. */
  currency: string;
  currencyDigits: number;
  timeZone: string;
  /** Facebook page, TikTok identity, LinkedIn organisation; null where none. */
  identityId: string | null;
  /** UTC instant, ISO text. A wire never reads the clock. */
  now: string;
}

export interface WireOperation<I, O> {
  effect: 'read' | 'change';
  /** Pure. Throws TypeError only for an input that breaks this contract. */
  build(ctx: WireContext, input: I): WireRequest;
  /** Pure. Never throws: an unreadable answer is an error of class 'unknown'. */
  parse(ctx: WireContext, input: I, response: WireResponse): WireAnswer<O>;
}

export interface Page { cursor: string | null }
export interface Paged<T> { items: T[]; nextCursor: string | null }

export type WireObjectKind = 'campaign' | 'ad_group' | 'ad' | 'keyword';
export type WireStatus = 'active' | 'paused' | 'removed';
export type WireReview = 'pending' | 'approved' | 'limited' | 'rejected' | 'unknown';
export type WireGoal = 'leads' | 'calls' | 'sales' | 'visits';
export type WireCampaignKind = 'search' | 'performance_max' | 'demand_gen' | 'feed' | 'product';
export type WireCategory = 'housing' | 'employment' | 'credit' | 'political';

export interface WireAccount {
  accountId: string; managerId: string | null; name: string; currency: string; timeZone: string;
  /** false: closed, suspended, or no right to change. */
  usable: boolean;
  /** false: known to have no way to pay; null: the platform does not say. */
  payable: boolean | null;
  /** The platform's own account cap and what counts against it, or null. */
  cap: { amountMinor: number; spentMinor: number } | null;
}
export interface WireIdentity { id: string; name: string; kind: 'page' | 'identity' | 'organization' }

export interface WireObject {
  kind: WireObjectKind;
  id: string;
  parentId: string | null;
  name: string;
  status: WireStatus;
  review: WireReview;
  reviewReasons: string[];
  /** null: no daily budget here, or it could not be read. */
  dailyMinor: number | null;
  lifetimeMinor: number | null;
  /** Set when several campaigns share one budget. */
  sharedBudgetId: string | null;
  /** Last day, in the account's zone, or null. */
  endDay: string | null;
  finalUrl: string | null;
}

export type WirePlace =
  | { kind: 'platform'; id: string; label: string }
  | { kind: 'radius'; latitude: number; longitude: number; km: number };
export interface WireTarget {
  facet: 'interest' | 'industry' | 'job_function' | 'seniority' | 'firm_size' | 'audience';
  id: string; label: string;
}
export interface WireTargeting {
  places: WirePlace[]; excludedPlaces: WirePlace[];
  /** BCP 47. */
  languages: string[];
  /** null: no limit. */
  ageMin: number | null; ageMax: number | null;
  gender: 'all' | 'female' | 'male';
  targets: WireTarget[];
}
export interface WireBid {
  strategy: 'max_clicks' | 'max_conversions' | 'target_cost';
  targetMinor: number | null;
  /** The most for one click, or null. */
  maxClickMinor: number | null;
}

export interface CreateCampaignInput {
  /** Ends with ' [<marker>]'. */
  name: string; marker: string;
  kind: WireCampaignKind; goal: WireGoal;
  /** Always 'paused' (design A5). The wire sends it explicitly. */
  status: 'paused';
  /** null when the platform keeps the budget on the ad group. */
  dailyMinor: number | null;
  startDay: string;
  /** Always set (design 4.5). Where the platform keeps it on the ad group, the wire leaves it there. */
  endDay: string;
  bid: WireBid; targeting: WireTargeting; categories: WireCategory[];
  negativeKeywords: string[];
  /** Google Performance Max only. */
  localServices: boolean;
  /** 32 characters; the platform's own field against repeats, where it has one. */
  requestId: string;
}
export interface CreateAdGroupInput {
  campaignId: string; name: string; marker: string; status: 'active' | 'paused';
  campaignKind: WireCampaignKind; goal: WireGoal;
  dailyMinor: number | null; startDay: string; endDay: string;
  bid: WireBid; targeting: WireTargeting; categories: WireCategory[];
  requestId: string;
}
export interface WireMedia { platformId: string; ratio: '1:1' | '1.91:1' | '4:5' | '9:16' | '16:9' }
export interface CreateAdInput {
  campaignId: string; adGroupId: string; name: string; marker: string; status: 'active' | 'paused';
  campaignKind: WireCampaignKind;
  /** With the marker already in it (`landingUrl`, 14.5). */
  finalUrl: string;
  businessName: string;
  headlines: string[]; longHeadlines: string[]; descriptions: string[]; primaryTexts: string[];
  /** Up to two parts of the shown address, search only. */
  paths: string[];
  callToAction: 'learn_more' | 'contact_us' | 'get_quote' | 'book_now' | 'call_now' | 'shop_now' | 'sign_up';
  images: WireMedia[]; logos: WireMedia[]; videos: WireMedia[];
  leadFormId: string | null;
  /** E.164, for a call goal, or null. */
  phone: string | null;
  /** Amazon only: the products advertised. */
  productIds: string[];
  requestId: string;
}
export interface WireKeyword { text: string; match: 'exact' | 'phrase' | 'broad' }

export interface WireFigure {
  day: string; level: 'account' | 'campaign' | 'ad_group' | 'ad' | 'keyword';
  id: string; spendMinor: number; impressions: number; clicks: number;
  /** The platform's own count and value. */
  leads: number; valueMinor: number;
}
export interface FiguresInput extends Page { level: WireFigure['level']; from: string; to: string }

export interface WireLeadForm { id: string; name: string; active: boolean }
export interface CreateLeadFormInput {
  name: string; marker: string; headline: string; description: string;
  privacyUrl: string; thankYouUrl: string;
  fields: ('full_name' | 'email' | 'phone' | 'postal_code' | 'city' | 'message')[];
  /** Google only: where and with which key the platform notifies; else null. */
  notify: { url: string; key: string } | null;
}
export interface WireLead {
  id: string; formId: string; at: string;
  campaignId: string | null; adGroupId: string | null; adId: string | null;
  fields: { name: string; value: string }[];
  clickId: string | null; test: boolean;
}

export interface WireResult {
  /** Our event key; goes into the platform's own field against duplicates. */
  key: string;
  kind: 'qualified' | 'won' | 'lost';
  at: string; valueMinor: number | null; currency: string | null;
  clickIds: Partial<Record<'gclid' | 'gbraid' | 'wbraid' | 'fbclid' | 'msclkid' | 'ttclid' | 'li_fat_id', string>>;
  platformLeadId: string | null;
  /** Plain. The wire normalises and hashes them as its platform asks; plain text never leaves. */
  email: string | null; phone: string | null;
  consent: 'granted' | 'unknown';
}
export interface SendResultsInput { conversionId: string; results: WireResult[] }
/** One entry per input result, same order. */
export type SendResultsOutput = { key: string; error: WireError | null }[];

export interface WireOperations {
  listAccounts: WireOperation<Page, Paged<WireAccount>>;
  getAccount: WireOperation<Record<string, never>, WireAccount>;
  listIdentities?: WireOperation<Page, Paged<WireIdentity>>;
  listObjects: WireOperation<Page & { kind: WireObjectKind; parentId: string | null }, Paged<WireObject>>;
  getObject: WireOperation<{ kind: WireObjectKind; id: string; parentId: string | null }, WireObject | null>;
  /** All objects of that kind under the parent whose name or landing address holds the marker. */
  findByMarker: WireOperation<Page & { kind: 'campaign' | 'ad_group' | 'ad'; parentId: string | null; marker: string }, Paged<WireObject>>;
  findTargets: WireOperation<{ query: string; kind: 'place' | WireTarget['facet']; country: string | null }, { id: string; label: string }[]>;
  readFigures?: WireOperation<FiguresInput, Paged<WireFigure>>;
  submitReport?: WireOperation<Omit<FiguresInput, 'cursor'>, { reportId: string }>;
  pollReport?: WireOperation<{ reportId: string }, { state: 'running' | 'done' | 'failed'; downloadUrl: string | null }>;
  downloadReport?: WireOperation<Omit<FiguresInput, 'cursor'> & { downloadUrl: string }, WireFigure[]>;
  /** The words people typed; Google only. */
  readSearchTerms?: WireOperation<Page & { from: string; to: string }, Paged<{ term: string; campaignId: string; adGroupId: string; spendMinor: number; clicks: number; leads: number }>>;
  createCampaign: WireOperation<CreateCampaignInput, { id: string }>;
  createAdGroup: WireOperation<CreateAdGroupInput, { id: string }>;
  createAd: WireOperation<CreateAdInput, { id: string }>;
  createKeywords?: WireOperation<{ campaignId: string; adGroupId: string; keywords: WireKeyword[] }, { text: string; id: string | null; error: WireError | null }[]>;
  addNegativeKeywords?: WireOperation<{ campaignId: string; texts: string[] }, { text: string; error: WireError | null }[]>;
  setStatus: WireOperation<{ kind: WireObjectKind; id: string; parentId: string | null; status: WireStatus }, { id: string }>;
  setBudget: WireOperation<{ kind: 'campaign' | 'ad_group'; id: string; dailyMinor: number }, { id: string }>;
  /** For a whole campaign. `adGroupIds`: all its ad groups, for platforms that keep the end there. */
  setEndDay: WireOperation<{ campaignId: string; adGroupIds: string[]; endDay: string }, { id: string }>;
  setBid: WireOperation<{ kind: 'campaign' | 'ad_group'; id: string; bid: WireBid }, { id: string }>;
  /** The account may cost `moreMinor` from now on; `spentMinor` is what `getAccount` just said. */
  setAccountCap?: WireOperation<{ moreMinor: number; spentMinor: number }, { ok: true }>;
  /** By bytes, by a link the platform fetches, or to an address it handed out: see `mediaBy`. */
  uploadImage: WireOperation<{ name: string; mime: 'image/jpeg' | 'image/png'; bytes: Uint8Array | null; url: string | null; uploadUrl: string | null }, { id: string }>;
  /** Platforms that first hand out an address (LinkedIn). */
  startImageUpload?: WireOperation<{ name: string }, { id: string; uploadUrl: string }>;
  uploadVideo?: WireOperation<{ name: string; url: string }, { id: string }>;
  videoState?: WireOperation<{ id: string }, { state: 'running' | 'ready' | 'failed' }>;
  listLeadForms?: WireOperation<Page, Paged<WireLeadForm>>;
  createLeadForm?: WireOperation<CreateLeadFormInput, { id: string }>;
  subscribeLeads?: WireOperation<{ identityId: string }, { ok: true }>;
  listLeads?: WireOperation<Page & { formId: string | null; from: string }, Paged<WireLead>>;
  getLead?: WireOperation<{ id: string }, WireLead | null>;
  listConversions?: WireOperation<Page, Paged<{ id: string; name: string }>>;
  createConversion?: WireOperation<{ name: string; kind: 'qualified' | 'won' }, { id: string }>;
  sendResults?: WireOperation<SendResultsInput, SendResultsOutput>;
}

export interface CreateAccountInput {
  /** Ends with ' [<marker>]'. */
  name: string; marker: string;
  currency: string; timeZone: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  advertiser: {
    legalName: string; websiteUrl: string; trade: string;
    street: string; city: string; region: string; postalCode: string; phone: string | null;
  };
  identityId: string | null;
  /** Our payment profile, credit line or invoice account at the platform, or null. */
  billingId: string | null;
}
/** Operations of our manager account. `ctx.accountId` is the manager's id. */
export interface WireManager {
  createAccount?: WireOperation<CreateAccountInput, { accountId: string }>;
  findAccounts: WireOperation<Page & { marker: string | null }, Paged<WireAccount>>;
  /** Asks the owner of a page for our right to advertise as it. */
  requestIdentity?: WireOperation<{ identityId: string }, { ok: true }>;
  identityState?: WireOperation<{ identityId: string }, { state: 'granted' | 'pending' | 'none' }>;
  /** Money at the platform: TikTok only. A negative amount takes back. */
  readBalance?: WireOperation<{ accountId: string }, { balanceMinor: number }>;
  moveBalance?: WireOperation<{ accountId: string; deltaMinor: number; requestId: string }, { ok: true }>;
  closeAccount?: WireOperation<{ accountId: string }, { ok: true }>;
}

export interface WireLeadHook {
  /** Constant-time. `secret` is our app secret, or the form's key. Body: the raw bytes. */
  verify(headers: Readonly<Record<string, string>>, body: Uint8Array, secret: string): boolean;
  /** Which page, account or form, and which leads; null when it is not a lead notification. */
  read(body: Uint8Array): { routeKind: 'account' | 'page' | 'form'; routeId: string; leadIds: string[] }[] | null;
}

export interface AdsWire {
  platform: AdsPlatform;
  apiVersion: string;
  /** Day the version ends (YYYY-MM-DD), or null when the vendor names none. */
  apiVersionSunset: string | null;
  /** For the gate's policy; '*.example.com' is allowed for download hosts. */
  hosts: readonly string[];
  mediaBy: 'bytes' | 'url' | 'uploadUrl';
  /** The most results in one `sendResults`; 0 where it does not exist. */
  maxResults: number;
  operations: WireOperations;
  /** null: no managed way (Amazon). */
  manager: WireManager | null;
  leadHook: WireLeadHook | null;
  /**
   * The account a finished request acts on, read back from its URL, headers and body, never from
   * the input. null: the request names no account, only an object. Two different ids: throws.
   */
  accountOf(request: WireRequest): string | null;
}
```
