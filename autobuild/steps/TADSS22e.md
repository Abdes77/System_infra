# TADSS22e · The country fees, charged to the customer as a line of their own

- Mark: needs **TADY**, in `main` since 30 December 2026, and TADSS04b, 07c, 19d, 22d, 24b. Contract section 11, rules CF1 to CF12, is the specification of this step: read it first.
- Requirements: Q41.1173. Print it in full: `node autobuild/steps/tads-checks.mjs req Q41.1173`

## Outcome

A customer who accepted the sentence pays the country fees of the days after it, out of its prepaid money, each as a line of its own; everybody else pays nothing, and no cent stands in the ads' spending.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it), sections 11 and 17 above all
- packages/server/src/advertising/funds/{ledger,types,book,spend,index}.ts; packages/server/test/advertising/funds/{shared.test,ledger.cases,ledger.properties,ledger.reference}.ts
- packages/db/migrations/tenant/{4105_ads_funds,4107_ads_funds_shared,4116_ads_platform_fees}.sql
- packages/server/src/advertising/platform-fees/*.ts, sync/{country-spend,booking}.ts, core/{terms,settings,clock}.ts

## Owns

- packages/db/migrations/tenant/4118_ads_funds_country_fee.sql; packages/db/src/schema/tenant.ts (the kinds and the column of `ads_funds`); packages/db/test/{tenant-rows,ads-funds-tables.test}.ts, packages/server-admin/src/lifecycle/export-columns.ts (the column)
- packages/server/src/advertising/funds/country-fee.ts (new); **added lines alone** in funds/{ledger,types,book,index}.ts
- packages/server/src/advertising/platform-fees/customer.ts (new), summary.ts; one call in sync/country-spend.ts
- packages/api-contract-admin/src/advertising/funds.ts (`ledgerKind`, two values; the row's `country` and `percentOn`), packages/server/src/advertising/funds/staff.ts (`country` and `percentOn` in a row), packages/i18n/locales/{en,ar-XB}.json (`moneyPage.kind.country_fee`, `moneyPage.kind.fee_back`)
- packages/server/test/advertising/funds/country-fee.test.ts, platform-fees/customer.test.ts; added cases in funds/{shared,ledger,ledger.selftest}.test.ts, ledger.{cases,properties,reference}.ts; attacks/others-money.json

## Do not change

- `funds-port.ts`: the interface stays word for word. `bookCountryFees` is imported from `advertising/funds/index.ts`.
- Any existing row, kind, key, sum or test of TADY; `funds/{renewal,refund,stop,spend,deletion,set-budget}.ts`; `sync/booking.ts`; `limits/**`.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

**The ledger** (rule 1 of the chain session: "a small additive change", with the review of money):

- 4118 (tenant; it is free, 4177 took its place for the alarms, and it runs after TADY's 4105 to 4109): the kinds `country_fee` and `fee_back` in `ads_funds_kind_check`, written anew as 4107 does it; two columns, null: `country text`, `^[A-Z]{2}$`, and `percent_on text`, `ads` or `all`; the checks: `country_fee` has `account_id`, `day` and `country`; `fee_back` has `charge_id`, `tax_minor` 0 and `media_minor + fee_minor = 0`; `country` stands only in rows `country_fee`, `fee_back` and `absorbed`, `percent_on` only in `country_fee` and `absorbed` (`planBooking` copies the whole entry into the `absorbed` row, so a check that names `country_fee` alone would refuse the booking exactly when the money is short). Insert only, as before. Both columns are named in the export.
- **`fee_back` and `percent_on` are only made ready here** (one migration for both steps), in the lists of kinds, the staff form, the labels and the tests that name every kind; TADSS22f writes them. A row `country_fee` of this step has neither `charge_id` nor `percent_on`; nobody is charged before 22f is there (contract section 11, "Switched on").
- `LedgerEntry` gets `country?: string | null`. A row `country_fee`: only media, below 0 when charged, above 0 when it goes back, key `country_fee:<account>:<day>:<country>:<n>`. Its `absorbed` row follows by `planBooking` and carries the same account, day and country.
- **A loss of its own for each line** (CF8): `stateFor` and the one statement of `book.ts` that reads the same (`STATE`) give as `absorbedMinor` for an entry `country_fee` the `absorbed` rows with its account, day and country whose key begins `absorbed:country_fee:`, and for every other entry those whose key names neither `country_fee` nor `fee_back`. For a ledger without country fees that is the same number as today. `ledgerView` and `VIEW` keep the sum of all.
- **Nothing else of the ledger learns of the kind.** `SPENDING`, `BOOKED`, `lastDays`, the renewal's `need` and `ledgerSpendOf` name `spent` and `corrected` alone, so a country fee is no spending, no booked day of an account and no part of a comparison with an invoice; `ledgerView` counts it, like `shared`, against `receivedMinor`. A test holds this down.
- `bookCountryFees(tx, { accountId, day, currency, fees: { country: string; feeMinor: number }[], mayRaise: boolean }): Promise<{ bookedMinor: number; absorbedMinor: number }>` in `funds/country-fee.ts`: `lockFunding` first, then what is booked of this account and day by country (a country that `fees` does not name goes to 0; the rows `country_fee` alone, not what was `absorbed`: so a call made again after a new payment finds nothing to add), then the differences: **all that go back before the first that is charged**. With `mayRaise` false nothing rises: the lower of the booked and the new amount. Throws `LedgerError` `bad_entry` (a negative or no whole amount, no real day, no country of two letters, a
  country twice), `currency`.
  An empty list for a day that has nothing booked writes nothing and makes no row of `ads_funding`.

**Who is charged what:** `platform-fees/customer.ts`:

- `countryFeeDay(acceptedAt, timeZone, day): boolean` (CF3), pure, with `localDayOf`. `COUNTRY_FEE_DAYS` = 35.
- `chargeCountryFees(tx, { account, day, split, now })`, called by the one place that records a day (22d), **in the same transaction**, which begins with the locks in the order settings, months, funding, account, figures, fee days. It reads `countryFeesAt` from `lockSettings`; asks CF3; `customerFees` (07c) with the spending **that is booked** for that day; no funds port registered, a connected account, a day after `booked_through`: nothing. Then `bookCountryFees`, then `customer_minor` and `customer_rate_ppm` of the day's rows: what was really taken for this line (its rows `country_fee` less their own `absorbed`), and the rate it was reckoned at. **Both are set as soon as a country was charged once, also when the fee was rounded to 0 or wholly `absorbed`, and from then on the rate never becomes null and never rises** (CF7): a country that `customerFees` does not name any more (gone, `known: false`, `differs`, no rate in the table) has `customer_minor` 0 and keeps its rate. Null: never charged.
- `mayRaise` is true when `TERMS_COUNTRY_FEES` is not null, `day` is at most 35 days before today (in the account's zone), and the ledger has no row `refunded` with money going out that was made after that day ended (CF9). A day that CF3 excludes is never charged, and one that was charged stays so: `country_fees_at` never changes, so the answer for a day is always the same.
- **A day is worked out anew** when its split, its figure or its booking changed, in the correction run of 28 days too. `sync/booking.ts` is not touched for it: the run of `sync/country-spend.ts`, which comes after every booking, goes over the recorded days of the last 35 days and over each older day whose figure this run corrected, from the stored rows; where nothing changed nothing is written. When the ads booked fall below the stored rows before the new split is read, CF4 gives the day back until it is. A split that can no longer be read changes nothing: a failed reading is no 0 and gives nothing back.
- **A rate corrected in the table afterwards never raises a day** (CF7): the `customer_rate_ppm` that `recordFeeDay` found goes to `customerFees` as `atMostPpm`, that of a row at 0 too: a country that comes back is charged at most at the rate it was first charged at.
- **After the commit of a transaction that charged**: `ads_due_put` for `end_days` at `now`, as after `.lowered` (19d), because the money received fell; so a cap that is too high now is lowered, and no campaign is paused for a few cents. One that gave money back after a refund: alarm `refund_left` by the function of 22c.
- `platformFees` answers per month and platform also `customerMinor`, the rows `country_fee` of the ledger less their own `absorbed`, and `ownMinor`, `feeMinor` less `customerMinor`. Both null where `feeMinor` is.
- One audit row in the tenant's log per transaction that charges or gives back: account, day, countries, no amount of ours. No notification.

**Left as they are, each with a case:** the renewal charges `wanted` less what is left, never more; the refund does not wait; `advertisingSettled` does not ask; the watchdog pauses when the money ends, whatever took it.

## Done when

- **the seven attacks**, cases of their own in `attacks/others-money.json` with this step as `step`, each red with the fault planted: (a) charged without the acceptance (no version, an older one, the constant null while the column was set by hand: nothing); (b) charged for a day before it, or for the day itself: accepted at 09:59 and 10:01 UTC with accounts in UTC-11, UTC and UTC+14, and a correction of such a day that comes weeks later; (c) charged twice for one country and day: the same call ten times, two workers at once, the process stopped between any two statements, the day read again;
  (d) charged for an unknown country, for `known: false`, for unassigned spending, for rows that add up to more than the ads booked; (e) a correction downwards that is not given back, after 3 and after 60 days, also when the country changed; (f) a balance below 0: 1.00 left and 4.76 due: 1.00 taken, 3.76 `absorbed`, the next payment is whole and stays whole when the day is worked out again; the fee then falls to 3.00: nothing back, 1.00 was paid; to 0.50: 0.50 back; (g) the fee inside the spending: over 60 days the calls of `bookSpend`, `ledgerSpendOf`, `notBookedMinor` and the figures are the same with and without the acceptance
- **never more than the rate**: over 5,000 generated days with corrections, countries that change and rates that end at New Year: for each account, day and country the sum of its ledger rows is `floor(spend × rate)` of the last figures (or lower, after 35 days or a refund), and what was taken is never more; the sum of all rows of the ledger is what is left and never below 0; compared with an oracle written anew from CF1 to CF9, not from the code
- on TADY's real ledger: 100.00 paid, 95.23 of ads in Austria, 4.76 as country fee: 0.01 is left, `spentMinor` is 95.23; a renewal then fills up to the wanted budget and not above; a stop: what is left goes back on the seventh day although three days have no reading by country, and those stay our cost; a fee that comes back after the refund: in the ledger, one alarm `refund_left`, `funds.refund` pays it; a deletion ends; a workspace that lost its keys: unassigned, nothing charged
- a rate of the table raised from 2 % to 3 % ten days late: the days booked at 2 % stay at 2 %, those not booked yet have 3 %; lowered: the difference comes back
- **a country that goes and comes back**: 100.00 in France charged at 2 %; France is gone from the next split: 2.00 back, the row at 0 with its 2 %; the table is corrected to 3 %; France is back: 2.00 is taken, not 3.00. The same with `known: false`, with a day that `differs`, and with a fee that was wholly `absorbed` in between; a country that was never charged and comes later: 3 %. Planted: the rate forgotten (null) while the country is away turns it red. The generated days above hold the rule too: no line is above `floor(spend × the rate it was first charged at)`
- a fee booked after a cap was raised: `end_days` is due in the same minute; where the lowering cap gets through, no campaign is paused
- **a loss of its own**: ads take 10.00 that is not there, then a country fee of 4.76 paid before falls to 0: 4.76 is left for the customer and the loss of the ads stays 10.00; the other way round: ads that come back leave the loss of a country fee as it is; refunded, started and paid again, then a late split of a day before the refund: nothing taken from the new payment
- a customer that never accepted: over 60 days every row of `ads_funds` and `ads_charges` is the same as before this step; with `TERMS_COUNTRY_FEES` as it is in the code: no row `country_fee` for anybody
- `platformFees`: `customerMinor` plus `ownMinor` is `feeMinor`, with a part absorbed, one unassigned and one given back
- TADY's own tests in `funds/` and `ads-funds-tables.test.ts` pass unchanged but for the added kinds and columns in the lists; each new check with one row that breaks it; both `db:migrate` commands twice; `pnpm check:migrations`; `pnpm kpi:k1 --gate`; the staff page shows the kind by its name; another tenant's account id: nothing read, nothing written
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/platform-fees packages/server/test/advertising/funds/country-fee.test.ts packages/server/test/advertising/funds/shared.test.ts packages/server/test/advertising/funds/ledger.test.ts packages/server/test/advertising/funds/ledger.selftest.test.ts` passes, and so do the other commands of the plan for this step
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS22e` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- The sentence of the terms (the owner's) and setting `TERMS_COUNTRY_FEES`; our percentage on what is charged (TADSS22f); showing it to the customer (TADSS25d); the tax by address (CF12); the reserve and the cap (13b); "United States only".
- Too large in one step (contract section 4)? The cut is after the ledger: first 4118 and `funds/country-fee.ts` with their tests, then `customer.ts`.

## Review

By an agent that did not see the work, on Fable at high effort: the required review of a change to TADY's ledger. Charge a customer who did not agree, or for a day before it. Charge twice, or keep what should go back. Then read every place in `funds/` that names a kind or reads `absorbed` and say what it does with the new one. A reviewer does not run the full `pnpm verify`
(contract section 1).

**Our cost stays out of the customer's archive** (review of TADSS04b): the archive holds `audit_log.detail` and `outbox.payload` whole. So whoever writes a day of `ads_platform_fee_days` puts neither `rate_ppm` nor `fee_minor` into the audit row or the event, only counts and the customer's own part; a test reads both back.


**On `fable`/`high`** (contract section 2). Look first at: who is charged a country fee, for which day, and that the ledger never goes below 0 (money). The review report has the line `Review model:`. Only when it ran on
Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS22e | second look at who is charged a country fee, for which day, and the new kind of TADY's ledger (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS22e'` |
```
