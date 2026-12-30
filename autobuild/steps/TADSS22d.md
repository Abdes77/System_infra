# TADSS22d · Spending by country, and what the platform's fee is

- Mark: needs the door, TADSS04b, 07c, 22b, 22c. Contract section 11 is the rule.
- Requirements: Q41.1173. Print it in full: `node autobuild/steps/tads-checks.mjs req Q41.1173`

## Outcome

For every settled day of a managed account staff can see what the platform's own fee was. This step takes nothing of it from a customer: 22e does.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/platform-fees/*.ts, sync/{figures,report,booking,spans}.ts, binding.ts (`countrySpend`)
- packages/db/migrations/tenant/4116_ads_platform_fees.sql

## Owns

- packages/server/src/advertising/sync/country-spend.ts, platform-fees/{record,summary}.ts, one call in sync/figures.ts, binding.ts (one comment), sync/figures-store.ts (`country` in the kinds of `beginRead`,
  `stopRead` and `failRead`)
- packages/server/test/advertising/sync/country-spend.test.ts, platform-fees/{record,summary}.test.ts; sim/{google,meta,tiktok,microsoft}.ts (the trait)

## Do not change

- `sync/booking.ts`, `funds-port.ts`: nothing here calls `bookSpend`.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Read with the binding's `countrySpend` (pages or a report, the same two ways as figures: `sync/{figures,report}.ts` are used, not copied), kind `country` of `ads_reads`, in the job
  `advertising.read-figures` **after** everything that watches or books. Only managed accounts, only days whose figures are settled; read once then, and once more with the
  28-day corrections. A read that fails or lags stops nothing: the day stays without a row and is asked again.
- **Where a half-read day stays**: `storePage` checks a `WireFigure` and `completeRead` moves `figures_read_at`, so neither ever takes the kind `country`. Rows of an unfinished day stand in `ads_reads.cursor` (64 KiB); a day that does not fit, or whose lease was lost, begins again.
  `recordFeeDay` runs only when the day is whole.
- `recordFeeDay(tx, { accountId, day, split, now })`: `splitByCountry` of TADSS07c with the account's own settled figure; one row per country and one `unassigned`; the whole day is written anew, by an upsert that deletes nothing ("How a day is written anew" below); rate of
  **that day**; each fee rounded up. A corrected figure writes the day again.
- A binding without `countrySpend` (LinkedIn; any before it has one): no request, the whole day is `unassigned`. `known: false` rows count as unassigned (Meta, TikTok and Google say false until
  a live check). A fee by address (`kind: 'address'`) is worked out on the account's figure with `ourPlace()`. A platform whose only rows are `reserveOnly`: fee 0, `known` false.
- `platformFees(db, { from, to })` → per month and platform `{ feeMinor, unknownMinor, currency }`: `unknownMinor` is the part that rests on the dearest rate. For `tenant.get` (TADSS26a), TADO, and TADM's comparison
  with the invoice. Null for a month with a settled day that has no row; never 0.
- **It is our cost and touches no money of the customer**: no call of the funds port, no change of `booked_through`, of figures or of a limit.
- Seven days without a readable answer: alarm `fees_unread`, once.

**Replan of 29 December 2026:** without the feature keys the door lets no spending by country out (TADSS07e lets the figures of account and campaign out, no more). Then no request is made: the whole day is `unassigned`, as with a binding without `countrySpend`, no alarm `fees_unread`, and nothing is asked again after the last booking. It is our cost, reckoned at the dearest rate, and touches no
money of the customer. A case.

**From the real code of TADY (30 December 2026)** (it wins over the lines above; contract section 17):

- `platformFees` is what staff need beside TADY's comparison of an invoice with the ledger (`advertisingFunds.funds.compare`, not `ok` above 1 %). That comparison is by account and month (`{ accountId, month, invoicedMinor, currency }`), so `platformFees(db, { from, to, accountId? })` can be asked for one account too, in its currency; what rests on the dearest rate stays apart (`unknownMinor`).

**The customer pays the country fees (30 December 2026)** (it wins over the lines above; contract section 11, rules CF1 to CF12):

- This step records the whole fee and stays without a call of the money's port; "it is our cost" above is what holds until 22e, and for ever where a customer has not accepted. This step charges nobody: where `customer_minor` and `customer_rate_ppm` are null they stay null.
- **What `known: true` says is written where the author of a binding reads it**: the comment of `CountrySpendRow.known` in `binding.ts` (a comment alone) gets the second half of CF4: true only after the live check showed that the platform's fee goes by that country **and** that `spendMinor` does not hold the fee already; else a customer would pay it twice.
- `recordFeeDay` answers the split it stored, the `customer_rate_ppm` that stood there by country before it wrote the day anew, and whether the day changed, so that 22e can go on in the same transaction; it takes no lock before `ads_accounts` by itself, so that a caller can hold settings, months and funding first.
- The attack case of this step is written so that it stays true after 22e: a fee inside `bookSpend`, and a fee booked for a workspace that never accepted.
- `platformFees` gets `customerMinor` and `ownMinor` with 22e: `feeMinor` stays the whole.

**How a day is written anew (decided at the merge of TADY, 30 December 2026)** (it wins over the lines above):

- **An upsert, and 0 for what is gone; never a delete.** `keep.test.ts` lets `core/keep.ts` alone delete from `tenant.ads_*`, and that stays so. `recordFeeDay` locks the account, reads the day's rows once, and writes one `insert … on conflict (tenant_id, account_id, day, country) do update` with a row for each country of the split **and one for each country that stands in the day and is not in the split any more**: `spend_minor` 0, `fee_minor` 0, its `known` and `rate_ppm` as they were.
- **Why this and not a delete in `core/keep.ts`:** TADY books in the same way (the same day again writes the difference, 0 is a booked figure, nothing is deleted), and `bookCountryFees` (22e) takes a country that is not named any more to 0 (CF6). The row of 0 keeps the day whole beside the ledger's rows of that country, and its `created_at`.
- **A rate that was charged once stays in its row** (CF7). In the same statement a row without `customer_rate_ppm` keeps both customer columns null; a row with one keeps the rate and gets `customer_minor` 0, because what stood there may be more than the new `fee_minor`, which the database refuses. That holds for a country that goes to 0 too. The checks of 4116 allow it: 0 lies between 0 and `fee_minor` 0, both columns are set, and `known` is still true, for only a known country was ever charged and only known countries are named in a split (`known: false` counts as unassigned). No migration is needed.
  The rates are answered to the caller as well; 22e writes `customer_minor` again in the same transaction.
- **Changed** means that a value of a row differs, `read_at`, `updated_at` and the two customer columns aside; a day that did not change is not written, so its customer columns stay as they are. A row of 0 whose country the split does not name either is no change, so a day read twice writes nothing new.
- A row with spending 0 counts in no sum and no `unknownMinor`, and is no country to show. A day whose rows are all 0 is a day that was read, never a missing one.
- The delete right on the table and the comment of 4116 stay: the daily cleaning needs the right.

## Done when

- a month with an invoice of ads plus fee: the ledger and `platformFees` together give the invoice to the last minor unit, where every country is known
- a fake funds port over 60 days with fees at every platform: the calls and amounts are the same with and without this step; `shareLeft`, `notBookedMinor` and the ceiling too
- Austria 5 %, a country without a fee, an unknown one, rows that add up to less than the account's figure: the rows and sums to the last minor unit; 31 December 2026 and 1 January 2027 in Turkey
- **a country that is gone**: a day in Austria and France, read again with Austria alone: France stands with 0 and 0, both sums are Austria's, and `keep.test.ts` passes unchanged; France comes back: one row for it, not two; the same with France at `customer_minor` 200 and `customer_rate_ppm` 20,000: accepted, `customer_minor` 0, the rate 20,000 in the row and in the answer, and still there when France is back, also when it went because it was `known: false`; a row that never had a rate: both stay null. Planted: the upsert that sets the rate to null turns it red
- a correction down and up; a day read twice; a stop between any two pages; a day of more than 64 KiB; `figures_read_at` and `figures_through` the same before and after; a binding without the member
- another tenant's account id: nothing read, nothing written; one attack case of your own (contract section 4) in group `others-money`: a fee that would be booked against prepaid money
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/sync/country-spend.test.ts packages/server/test/advertising/platform-fees` passes, and `pnpm kpi:k1 --gate`
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS22d` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- The invoice and its alarm (TADM); showing it (TADSS26a, TADU2); lifting "United States only" (the chain session).

## Review

By an agent that did not see the work, on Fable at high effort. Make a customer pay a cent of a platform's fee, or make our cost disappear. A reviewer does not run the full `pnpm verify`
(contract section 1).

**Our cost stays out of the customer's archive** (review of TADSS04b): the archive holds `audit_log.detail` and `outbox.payload` whole. So whoever writes a day of `ads_platform_fee_days` puts neither `rate_ppm` nor `fee_minor` into the audit row or the event, only counts and the customer's own part; a test reads both back.


**On `fable`/`high`** (contract section 2). Look first at: that a platform fee is our cost and never booked against prepaid money (money). The review report has the line `Review model:`. Only when it ran on
Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS22d | second look at that a platform fee is our cost and never booked against prepaid money (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS22d'` |
```
