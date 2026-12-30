# TADSS22f · Our percentage is on the ads only: what lies on a country fee comes back

- Mark: needs **TADY**, in `main` since 30 December 2026, and TADSS22e. Contract section 11, rules CF13 to CF15, is the specification; read all of CF1 to CF15 first.
- Requirements: Q41.1173. Print it in full: `node autobuild/steps/tads-checks.mjs req Q41.1173`

## Outcome

A customer pays our percentage on its ads and none on the country fees, to the minor unit and through every correction, refund and dispute; with the other value of the one setting it pays as TADY charges, and a change of the value touches no day that is past.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it), sections 11 and 17 above all
- packages/server/src/advertising/funds/{country-fee,ledger,types,book,fee,index}.ts; `planRefunds` and `paidRests` in refund.ts, `syncOnce` in sync.ts, `planLosses` in dispute.ts
- packages/server/src/advertising/platform-fees/customer.ts, core/{terms,settings}.ts; packages/db/migrations/tenant/4118_ads_funds_country_fee.sql

## Owns

- packages/server/src/advertising/funds/fee-back.ts (new); funds/country-fee.ts (which charge pays a line); **added lines alone** in funds/{ledger,types,book,index}.ts; in funds/refund.ts the word `export` before `paidRests`, no more; in funds/sync.ts one call and its import
- packages/server/src/advertising/platform-fees/customer.ts (`percentOnDay`, handed on)
- packages/server/test/advertising/funds/fee-back.test.ts (new); added cases in funds/{country-fee,dispute,refund,ledger,ledger.selftest}.test.ts, ledger.{cases,properties,reference}.ts, platform-fees/customer.test.ts; attacks/others-money.json

## Do not change

- `funds-port.ts`; any existing row, kind, key, sum or test of TADY; how a charge, its fee, its invoice and a refund are worked out. `fee_bp` and `fee_minor` of `ads_charges` are never written here.
- 4118 is 22e's; a mistake in it is corrected as contract section 5 says.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

**Which charge pays a country fee.** `bookCountryFees` (22e) gets one member more, `percentOn: 'ads' | 'all'`, and writes a line as one row for each charge that paid it, with its `charge_id`:

- `sourcesOf(paid, leftMinor, amountMinor)`, pure: for each charge, what `planRefunds(leftMinor, paid, true)` would give back less what `planRefunds(leftMinor - amountMinor, paid, true)` would. That is TADY's own order (the oldest money is used first, a refund takes the newest), asked of its own function: **no second rule**. What no charge covers (money staff put in, and what is not there) is a row without a charge, the uncovered part last and by itself, so that its `absorbed` row is its own.
- A line that falls: first the uncovered part, then the charges, the newest first, then the money of staff.
- `percent_on` stands in every row, and by `planBooking` in its `absorbed` row too, which no sum of this step reads; a line that has rows keeps the value of its first one, whatever is handed in (CF15).

**What comes back.** `funds/fee-back.ts`:

- `feeBackOf({ countryFeeMinor, feeBp, feeRestMinor })`, pure, `BigInt` inside: `min(feeRestMinor, ceil(countryFeeMinor × feeBp ÷ (10,000 + feeBp)))`, and 0 for a country fee or a rest of 0 or below. `feeRestMinor` is the fee received of the charge less what was refunded or disputed of it (its rows `received`, `refunded`, `disputed`).
- **What a charge bears**, `bornBy(countryFees, paid, leftMinor, absorbedMinor)`, pure, before `feeBackOf`: the `countryFeeMinor` of a charge counts up to the media the ledger still holds of it (received less refunded and disputed). What is above that lies on other money since that charge went back; it counts for the other charges, the oldest first, each up to the media **used** of it that bears no country fee yet (its media held less what `planRefunds(leftMinor, paid, true)` would give back),
  and only as far as it is more than `absorbedMinor`: what we lost was not paid by the customer. `leftMinor` is taken **without** the rows `fee_back` and their own `absorbed`, `absorbedMinor` are the `absorbed` rows of neither kind: so no `fee_back` ever changes what decides about the next one, and a second call finds nothing. The rows `country_fee` keep their charge. Without this rule a charge paid back after a correction would take our percentage back from the customer although it still pays the country fee.
- `settleFeeBack(tx, cause: { accountId, day, country } | null)`: under the lock of `ads_funding`, for every charge that has a row `country_fee` or `fee_back`: `countryFeeMinor` is the sum of its rows `country_fee` with `percent_on` `ads`, moved by `bornBy`, so other paid charges can come in; the target is `feeBackOf`; what its rows `fee_back` hold already is taken off; a difference is one row, key `fee_back:<charge>:<n>`, `mediaMinor` +d, `feeMinor` -d, tax 0, with the cause's account, day and country, or without all three. What goes to the customer is written first. No country fee in the ledger: one read, nothing written.
- **Who decides, and when:** nobody by hand. `bookCountryFees` calls it as its last act, so the country fee and the percentage on it stand in **one transaction**. `syncOnce` of TADY calls it once, after the refunds and losses of an invoice are booked and in the same change: a dispute that takes the fee away takes back what came of it, a dispute won brings it again. No other caller; no run and no event of its own.
- `ledger.ts`: `fee_back` is well formed with a charge, media and fee opposite and tax 0; its `absorbed` rows are those whose key begins `absorbed:fee_back:<charge>:`, a loss of its own as for a country fee. `ledgerView` needs no change: `leftMinor` and `receivedMinor` rise, `feeMinor` falls. The sums a refund, a dispute and an invoice are compared with name `received`, `refunded` and `disputed` alone and stay as they are; a test holds that down.

**The setting:** `percentOnDay(percentOnAllAt, timeZone, day): 'ads' | 'all'` in customer.ts, pure, with `countryFeeDay`; `chargeCountryFees` reads `percentOnAllAt` from `lockSettings`. `OUR_PERCENT_ON` itself is read by 19d at the acceptance and by 25d for what is shown, never here.

**Tax:** nothing is booked. Both lines of an invoice have one tax code and are taxed alike, and the shift leaves the total of the charge as it is. A test compares the two constants of `funds/invoice.ts`; when they ever differ it is red, for then the tax on the shifted part would be wrong.

**What is not perfect, and stays:** each charge gives up to one minor unit too much, never too little. With charges of different percentages, a correction that comes after the next charge began to be used counts the ads at the older charge's percentage: that is TADY's order of refunds, for ads just as today. A partial refund or dispute made outside leaves the percentage back as long as that charge's fee still covers it, in the customer's favour. What cannot be taken back any more is `absorbed`, our loss. Where a part of the money was lost, the loss is taken to be the country fee first.

## Done when

- **numbers by hand**, at 15 %: 100.00 and 15.00 paid, 95.23 of ads, 4.76 of country fee: 0.63 back, 0.64 left; refunded at the end: 0.64 and 0.10 of fee, so the customer paid 14.27 of percentage on 95.23 of ads (15 % is 14.28); a fee of 0 % and one of 100 %; a country fee of 0.01; two charges at 15 % and 10 % with a line that lies on both; money of staff in between: nothing back for its part; **money that is short**, on the real database with 4118: 1.00 left and 4.76 due with `percentOn` `ads` and with `all`: both rows are written, 3.76 `absorbed`, no check refuses; **a charge that goes back**: two charges of 100.00 at 15 %, 100.00 of ads, 4.76 of country fee on the second, 0.63 back; the ads corrected to 90.00; the second charge refunded whole in the dashboard: 0.63 on the first, 0.63 off the second, the money left unchanged by it; disputed whole instead with nothing left: the 0.63 is taken back, and ads of a later payment bring none of it again
- **attacks**, cases of their own in `attacks/others-money.json` with this step as `step`, each red with the fault planted: (a) our percentage kept on a country fee; (b) given back twice: the same call ten times, two workers at once, the process stopped between any two statements, a sync and a booking at the same moment; (c) more given back than the fee the charge still holds: disputed in full, refunded in the dashboard, disputed and won, a refund that failed; (d) a country fee that falls to 0 and the percentage that stays with the customer; (e) a balance below 0 by taking back; (f) the value changed from `ads` to `all`, and back: no row of a past day or of a workspace that did not accept anew
- **the whole sum**, over 5,000 generated histories (charges of one and of several percentages, ads, country fees of up to 5 % with corrections up and down, disputes, refunds of ours one charge at a time with a sync after each, refunds in the dashboard, renewals; at the end a refund of what is left): (1) what the customer paid is the ads, the country fees and what we kept, less our loss, to the unit; (2) for each charge, what went back plus `fee_back` is never more than was charged; (3) with one percentage, what we kept less our loss on it is never above that percentage of the ads the customer paid (all ads, or what it paid in all where that is less) by more than TADY's own rounding (half a unit for each charge and each refund, one unit for each refund or dispute made outside), nor below it by more than one unit more for each charge while nothing was absorbed; (4) nothing below 0; (5) with `all` every row is as after 22e but for charge and value. The oracle is written from CF13 to CF15, not from the code
- `sourcesOf` and a real refund agree: over the same histories the charge that is named is the one `planRefunds` would have paid back last
- closing on TADY's real ledger: refund on the seventh day with a `fee_back` in what is left; the invoice's credit note never above its lines; a country fee that falls after the refund: the difference less the percentage in the ledger, alarm `refund_left`, and `funds.refund` pays media and fee so that the customer has the whole back; a deletion ends
- renewal and quote: the money that came back makes the next renewal smaller by it; `quoteBudget`, `summary().feeBp`, `maxTotalMinor` and the invoice of any charge are the same with and without this step
- `percentOnDay`: null; an instant with accounts in UTC-11, UTC and UTC+14; the day itself is `ads`; a line booked under `ads` and corrected after the change stays `ads`
- TADY's own tests in `funds/` pass unchanged; a customer without country fees: every row over 60 days as before; another tenant's charge: nothing read, nothing written; `pnpm kpi:k1 --gate`
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/funds/fee-back.test.ts packages/server/test/advertising/funds/country-fee.test.ts packages/server/test/advertising/funds/dispute.test.ts packages/server/test/advertising/funds/refund.test.ts packages/server/test/advertising/funds/ledger.test.ts packages/server/test/advertising/funds/ledger.selftest.test.ts packages/server/test/advertising/platform-fees` passes, and so do the other commands of the plan for this step
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS22f` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- The owner's answer, the text and the switch (contract section 11); what the customer and staff see (TADSS25d); a credit note for single cents; how TADY works out a charge.

## Review

By an agent that did not see the work, on Fable at high effort: the required review of a change to TADY's ledger. Get more back than was paid, or let us keep a percentage on a country fee; do it with two charges, a dispute between two bookings and a value that changed. Then read every sum in `funds/` that takes `fee_minor` or `charge_id` and say what it does with the new rows. A reviewer does not run the full `pnpm verify`
(contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: how much of our percentage comes back, from which charge, and never twice (money). The review report has the line `Review model:`. Only when it ran on
Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS22f | second look at how much of our percentage comes back for a country fee, from which charge, and never twice (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS22f'` |
```
