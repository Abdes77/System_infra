# Notes of track TADB for TADB2 (the Microsoft binding)

Written on 25 December 2026, after the binding's spec (`autobuild/specs/TADB2/SPEC.md`), which does
not have these points yet. They come from orders 484, 494, 502, 508, 510, 513, 515, 517 and 529 of the
board, from the chain session of chain E, and from TADK's ready message. Where a note and the spec
disagree, ask the chain session. Nothing here was tried against Microsoft.

## 1. Currency

- The wire refuses a `ctx` whose `currencyDigits` do not fit `ctx.currency`, and a currency that
  `@erp/money` does not know: `build` throws `bad_currency` for every operation that sends or reads an
  amount; `listObjects`, `getObject` and `findByMarker` ask for the pair only for a campaign, because ad
  groups, ads and keywords hold no amount. The digits are those of `@erp/money` (CLDR), **not** those
  printed in ISO 4217: HUF, IDR, COP, PKR and IQD, for example, have 0. Take both members of the context from `@erp/money`, never from Microsoft's page.
- Pausing, removing and the end day still work with a wrong pair. So a stop never waits for it.
- A pair that fits but is not the account's is seen nowhere. TADB2 looks whether the report can ask for the currency (`CurrencyCode`, a column not yet read on Microsoft's page) and compares it with the account.

## 2. A managed row names places in the United States only (order 529)

The rule holds on every platform until TADS has its table of rates, for create and for change. The
binding enforces and tests it in its money step, and does not register the wire without it.

- **A place by id** must be a place of the United States by Microsoft's own place data. The places file
  has no country column: the country is worked out from the last part of the full name
  (`docs/research/advertising-wire-microsoft.md`, "places file"). A row whose country cannot be worked
  out is refused.
- **A radius.** `microsoftTargeting.setTargets` takes a radius, which is a point and has no country, so a
  rule on ids alone lets it through. It is taken only when its centre lies inside a coarse box of the
  United States (the 48 states, Alaska, Hawaii) and it is at most 100 km.
- What the box does not do: a box around the 48 states also holds Toronto, Montreal and the north of
  Mexico, and 100 km may cross a border. None of the countries known to bring a surcharge at Google or
  Meta lies there, so it protects the money; it is no proof that an ad stays in the country.
- Anything else is refused, before the first request of the change.

## 3. Spend by country served

Not in the wire. It becomes a side operation that TADB2 builds, with its own entry in
`packages/server/src/advertising/transport/reach.ts` and its fixtures first.

- `POST GenerateReport/Submit` with a `GeographicPerformanceReportRequest`, `Aggregation: 'Daily'`, one account
  as scope, columns `TimePeriod`, `AccountId`, `CampaignId`, `Country`, `LocationType`, `Spend`; then the same poll and
  download as the other reports. Pages, read 25 December 2026:
  `reporting-service/geographicperformancereportrequest` and `/geographicperformancereportcolumn`.
- `Country` is "The country or region where the user was physically located when they clicked the ad", and
  `Spend` "The cost per click (CPC) summed for each click": the country of the click, not of the
  impression.
- `LocationType` is "Physical location" or "Location of interest". For the second "the physical location of
  the user was not used to serve the ad", and the row names the place searched for or read about.
- Rows given out: `{ countryCode, day, spendMinor, known }`. `known` is false for "Location of interest", for a
  country without a code and for an empty one. `Country` is a name in the file: the table from name to
  code belongs to the operation.
- The pages do not say that the rows add up to the spend of the account. Compare the sum with the account
  report of the same days; what is missing, and every row that is not known, counts as served at the
  dearest rate.

## 4. Tax

- An insertion order caps ad spend, not the invoice: "The insertion order budget only applies to ad spend
  ... you may need to account for taxes in your insertion order budget" (`customer-billing-service/insertionorder`).
- Tax follows the business location of the advertiser. In the managed way that is our own company. For the
  United States no tax is required, but "Alaska, Hawaii, and Washington State may be charged in certain areas"
  (help.ads.microsoft.com, article 52032).
- No surcharge by the country where an ad is shown was found; that is no promise that there is none.
- Until the owner answers, prepaid money bears neither surcharge nor tax: they are our cost.

## 5. Requests of a managed row

- Every request on a managed row gives `objects`; `owned` answers by **kind and id** (order 510).
- On 24 December 2026 all 560 requests of this wire's fixtures were run through `checkRequest`,
  `checkAccount` and `staysInAccount` of `main` b069e2035. 27 operations pass at the row's door.
  `listAccounts` passes at the door for discovery, `createAccount` and `findAccounts` at the manager's.
  `findTargets` is refused for a row and always answers `not_supported`: never send it.

## 6. From TADK's ready message (`autobuild/archive/TADK/reports/TADKS19.md` once it is in `main`)

- Point 8: more than 100 places and excluded places together do not fit one request. Several `setTargets`
  follow each other **while the campaign is paused**, places first. A later call that holds exclusions
  alone gives `hasPlace: true`, and may do so only when `readTargets` has just shown a wanted place or radius
  in force. After the last one: `readTargets` for each type, `setIntent` with the id it gave, `readTargets` again.
  Only then is the campaign set active.
- Point 6: an end day that is over is not sent; the campaign is paused.
- Point 7: a new ad group in a running campaign gets the earliest end day of the plan, the account and the
  campaign; a later move must reach **every** ad group (`setEndDay` names them all; a part refused is
  `unknown` for the whole). At Microsoft the end day of a campaign itself is not honoured.
- Point 13: `parentId` is always filled in the live state.
- Point 24: a change is sent at once and reaches Microsoft within 60 minutes of its verdict, else it is
  judged anew.

## 7. Two things about a person's own campaigns that only Microsoft can answer

Our wire makes neither kind, but a connected account can hold both. The reviews of 25 December 2026 named
them; nobody has tried them.

- **A campaign with a budget for its whole life** (`lifetimeMinor` is set and `dailyMinor` is null; audience
  campaigns only). Do not send `setBudget` for it. The request always says `BudgetType: 'DailyBudgetStandard'`, so
  Microsoft could turn the bounded total into an amount per day without a total: a "lower" budget that
  costs more. To stop it, pause it. Live check: `docs/HUMAN_TODO.md`, TADB-3.
- **A campaign that keeps its dates itself** (`UseCampaignLevelDates: true`). Do not count an end day from
  `setEndDay` as in force there, also when the answer says done: the ad group's `EndDate` then reads as null.
  `WireObject` does not show this member, so go by the ad groups read back: without the new `endDay` on
  every one of them there is no end, and the campaign is paused on the day itself. Live check: TADB-4.

## 8. Asked by TADS (its plan of 25 December 2026, `cd34e15db`; planned there, not built)

- **The cap of an account.** The binding gives `capCounter(ctx, facts)`, a read step whose `keep` holds
  `{ counterMinor, limitMinor }`. The limit it sets is `facts.cap.counterMinor + moreMinor`, the counter of the
  reading the change was worked out from, **never** a live counter plus the rest: what was spent since that
  reading would be let out twice. Every changing step of `set_account_cap` says its `limitMinor`; the core
  sends no cap step without it or above its own figure. `capAvailable` without `capCounter` throws at start-up.
  This replaces "spent plus `moreMinor`" wherever this wire's plan or TADB2's spec says it.
- **The wire as it stands cannot give that counter.** It has no `setAccountCap`, and `cap` of `getAccount` is
  always null, because no answer of Microsoft's about an account holds one. By the pages the only source is an
  insertion order (`InsertionOrders/Search`: `BudgetSpent` for the counter, `SpendCapAmount` for the limit), and
  only for an account with monthly invoicing (`docs/research/advertising-wire-microsoft.md`, "Insertion
  orders"). So: `capAvailable` is false for every other account, and for all until TADB2 has built the read
  and the change of an insertion order, fixtures first.
- What TADB2 has to look at there, not tried by anybody: `BudgetSpent` belongs to one order, so by our reading
  it starts anew with the next one, and the core then sends nothing until a new reading; an order cannot start
  on the day it is made; a change goes through `PendingChanges`, so it is in force only when it is read back;
  how old `BudgetSpent` may be is not on the pages we read. The amount does not include tax (section 4).
- **Kinds of ids.** TADS's sweep over the requests of all wires found one kind missing for Microsoft:
  `extension`, the phone extension (`createPhone`, `attachPhone`). It is in TADS's step 07b; the binding names
  that id with this kind in `objects`.
