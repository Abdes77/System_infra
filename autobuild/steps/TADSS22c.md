# TADSS22c · Booking the spending

- Mark: needs TADK and TADH. Exactly: `CAPABILITIES[…].settleHours`; `fundsPort()` (a fake one unless TADY is in `main`). Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1173. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1173`

## Outcome

Every settled day of a managed account is booked once, in order, and a later correction books the difference.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/funds-port.ts, sync/{figures-store,figures}.ts
- docs/design/part-41.md lines 2244 to 2290; when merged: packages/server/src/advertising/funds/book.ts (contract)

## Owns

- packages/server/src/advertising/sync/booking.ts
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

## Done when

- with spending in a country with a fee the port is called with the same amounts as without
- a new managed account: 0 for the day before its first day, then each day, also those without a view; a connected one: nothing
- a fake port that records calls: each day once over 60 days with stops between any two statements (a fault seam)
- corrections up and down; a day read half; two workers
- an account at TikTok with unlisted spending books the account's figure
- with TADY in `main`: the real ledger agrees with the figures to the last minor unit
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
