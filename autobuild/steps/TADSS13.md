# TADSS13 · What the guard is given

- Mark: needs TADK. Exactly: `GuardInput` and its parts, `Change`, `itemAfter`, `CAPABILITIES` of `@erp/ads`. Read what TADSS01
  wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1135. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1135`

## Outcome

One function builds the guard's input from the rows of one transaction, and claim, preview, watchdog and end days all use it.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/test/advertising/fixtures/guard-input/ and its reader
- packages/ads/src/{guard,item,funds}.ts (contracts and comments); the lines of TADSS01 on `test/kad1/pipeline.ts`
- packages/server/src/advertising/limits/*.ts, accounts/rows.ts

## Owns

- packages/server/src/advertising/limits/guard-input.ts, core/objects.ts (adds the readers of the mirror; the row type is
  TADSS07b's)
- packages/server/test/advertising/limits/guard-input.test.ts

## Do not change

- packages/server/test/advertising/fixtures/guard-input/** — the expected inputs are the specification of this step.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `buildGuardInput(tx, { now, changes, judging?, state: { stopped }, rates })` by the ten rules of Q41.1135 and these, which win
  (NOTES section 8):
  - `since` carries `endDayMoved` from `end_day_moved`; it is **read** here and written only from `itemAfter` (TADSS16); `platform`
    of every account and `LiveObject` comes from `ads_accounts`.
  - TikTok, and any account whose own figure of a day is higher than its campaigns': the rest is one figure row with the item id
    `account:<our account id>`; the kernel counts it as a paused item's.
  - **Days times the budget is no limit at LinkedIn**: nothing here caps or shortens by it; the kernel's rule stands alone.
  - A connected campaign without an end day (Microsoft) is passed with `endDay: null`, never with a day of our own: the kernel then
    counts the month after as one of 31 days, so that a raise in January cannot put March over the limit.
  - `from` is never later than the 1st of the month of `now` in the account's zone, and a figure stands once per day and item, or
    the account is not computable.
  - An `objectId` is filled from the journal by `planKey`; a create whose campaign is listed is passed once.
- `liveObjects(tx, accountIds)` for `planChanges`, with `platform`.
- **One moment.** Changes are read before objects, and the caller of a decision (claim, watchdog, end days) already holds the row
  lock on `ads_settings`: transactions here run in PostgreSQL's default isolation, where two statements see two moments, and a raise
  recorded between them would be in neither. A preview may read without the lock.
- One statement per table, by tenant and account ids, whatever the number of campaigns. No default for a missing value: missing is
  null or "unknown", never 0.

## Done when

- every fixture of TADSS02b gives its `expect` exactly
- through `guardChanges`: a raise on 20 January of a connected Microsoft campaign without an end day that fits February (28 days)
  and not a month of 31 is refused with `next_month_cap`; at LinkedIn a budget that days times budget would allow and the kernel's
  rule does not is refused; TikTok's unlisted spending counts against the limit
- 500 generated tenants (seeded): the input is accepted by the guard as computable whenever every budget is known; shuffling rows
  changes nothing
- statements are counted: at most one per table; changes before objects
- a raise recorded between any two statements of a reader with the lock: it waits; it is seen in one place, never in none
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/limits/guard-input.test.ts
  packages/server/test/advertising/fixtures/guard-input.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS13` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS13` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Locks and exposure (TADSS15c).

## Review

By an agent that did not see the work, on Opus at high effort. Write five states of your own, work out the input by hand, and
compare. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS13 | second look at `buildGuardInput` (what the guard believes; money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS13'` |
```
