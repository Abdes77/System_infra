# TADSS22c · Booking the spending

- Mark: needs TADK and TADH. Exactly: `CAPABILITIES[…].settleHours`; `fundsPort()`, TADY's real one (in `main` since 30 December 2026). Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1173. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1173`

## Outcome

Every settled day of a managed account is booked once, in order, and a later correction books the difference.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/funds-port.ts, sync/{figures-store,figures}.ts
- docs/design/part-41.md lines 2244 to 2290; when merged: packages/server/src/advertising/funds/book.ts (contract)

## Owns

- packages/server/src/advertising/sync/booking.ts; limits/budget.ts only for the line on `FUNDS_CURRENCIES` below
- packages/server/test/advertising/sync/booking.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `bookDays(db, actor, { accountId, now })`: from `booked_through` + 1 to the last settled day of complete readings, one transaction
  a day: read the figure (level `account` where it is higher than the campaigns' sum), `bookSpend(tx, …)`, move `booked_through`.
  Also 0. Locks: settings, months, funding, account.
- A correction of a day already booked books again (the port takes the difference); the 28-day correction read of a month comes
  before the booking of its last day.
- No port: nothing is booked and `booked_through` stays. A closed account is booked until its last figures are settled.
- `figures_through` alone is not enough: a day counts when its reading was complete after it settled.
- **Every day of an open managed account is booked, also with 0, and 0 for the day before its first day** (`opened_at` in the
  account's zone): `booked_through` null means the first booking is that day before. TADY reads from it that an account exists (part
  39, "TADY" 4); a new account is never taken for none.
- It asks no feature: whatever was spent is booked, also after the feature is gone (contract section 8). With the last booking of an
  account that is `off`, `advertisingSettled` (TADSS24b) becomes true by itself.

**From the finished steps (23 December 2026, chain C):**

- Every new "for update" goes into LISTED of test/advertising/locks.test.ts, a new table into its ORDER, and every new path that locks or writes two of the tables gets a case there, also when it locks by an update alone. (Review of TADSS00.)
- What is booked for a day is the higher of its campaigns together and the account's own figure: one rule, used by notBookedMinor (limits/funds.ts) and bookDays; make it one function or one SQL text. notBookedMinor counts no correction of a booked day: that is wanted, so bookDays books corrections in the same run that read them. (Review of TADSS00.)
- clearOld deletes figures after 25 months, booked or not. A managed account whose booked_through is more than 24 months back raises an alarm, because its unbooked days are about to go. (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- **`spendMinor` is what the platform charged for the ads, without its country fee and without its tax** (contract section 11; order
  517's sentence "INCLUDES it" is replaced by order 545, 3 b). Google's fee is not in `cost_micros`; whether Meta's is in its figures is
  not confirmed (TADF2-9 of docs/HUMAN_TODO.md): the figure is booked as it is read, nothing is added or taken off.
- The alarm for a day about to be cleared unbooked is `booking_late` (TADSS05d).

**From the real code of TADY (30 December 2026)** (it wins over the lines above; contract section 17):

- **TADY is in `main`** (since 30 December 2026): the real ledger proves this step, not a fake alone.
- **Every managed account, open or closed, is booked every day, 0 included, up to and including the last day; the rule is contract section 17, 1.** `lastDayToBook(tx, account, now): Promise<string | null>` here is its one place (null: no last day yet, every settled day is booked); it uses `lastDayOfStop` of `funds/spend.ts` and `readFunding` of `funds/book.ts`, no second formula. This replaces "a closed account is booked until its last figures are settled".
- The money's stop can be days later than ours. Every day is booked in order; none is skipped, none is guessed: up to `lastDayToRead` (22b) a day whose figures are not settled or were not read whole waits; after it, open or closed account, 0 for each further day, without a request.
- `bookSpend` throws `LedgerError` (contract section 17, 4): `currency` or `bad_entry` is a mistake of ours; the day stays unbooked, `our_mistake` once a day, the other accounts go on. It locks `ads_funding` for update, and our order is the one TADY names: settings, months, funding.
- **Money that comes back after the refund was made** (a lowered figure while collection has ended, `refund_after` is null and the ledger has a row `refunded` with money going out): no job of TADY pays it back by itself. After the commit, when `refundableMinor(db)` is above 0: alarm `refund_left` (05d), once for each such booking. One function here, which 22e uses too.
- `judgeBudget` has `FUNDS_CURRENCIES` and `floorOf` from 12b; when they are missing there, they are added here.
- `ORDER` of `test/advertising/locks.test.ts` gets `ads_funds`, `ads_charges` and `ads_refunds`, which are written under the lock of `ads_funding`, and a case that records a booking through the real port (contract section 17, 6).
- **`spendMinor` stays without the platform's fee** (contract section 11, CF1), also for a customer who pays the country fees: they are a line of their own, booked by 22e, never here.

## Done when

- **`isSpendOpen` of TADY on its real ledger, on the set clock**: stopped at 09:59 and at 10:01 UTC, with accounts in UTC-11, UTC and UTC+14; an account that never spent; one closed 10 days before the stop, one closed 40 days before; the port hearing of the stop three days after ours; collection ended by the money: 7 days after the stop, with all days settled, it is **false** in each case, and it is true while one day of one account
  is missing. Planted, each red: the last day taken from our own stop; the closed account left out; a day of 0 left out
- a reading that fails on the last day: that day is not booked as 0, and is once the reading is whole; a correction after the last day books the difference; one downwards after the refund: `refund_left`, and `funds.refund` pays it
- each `LedgerError`: the day stays open, one alarm a day, the other accounts are booked
- with spending in a country with a fee the port is called with the same amounts as without
- a new managed account: 0 for the day before its first day, then each day, also those without a view; a connected one: nothing
- a fake port that records calls: each day once over 60 days with stops between any two statements (a fault seam)
- corrections up and down; a day read half; two workers
- an account at TikTok with unlisted spending books the account's figure
- the real ledger agrees with the figures to the last minor unit
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/sync/booking.test.ts` passes, and so do the other
  commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS22c` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- The ledger (TADY).

## Review

By an agent that did not see the work, on Fable at high effort. Book a day twice, or skip one. Then find a cent of a platform's fee in
what is booked. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: booking (money). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS22c | second look at booking (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS22c'` |
```
