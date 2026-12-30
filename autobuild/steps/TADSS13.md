# TADSS13 · What the guard is given

- Mark: needs TADK. Exactly: `GuardInput` and its parts, `Change`, `itemAfter`, `CAPABILITIES` of `@erp/ads`. Read what TADSS01
  wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1135. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1135`

## Outcome

One function builds the guard's input from the rows of one transaction, and claim, preview, watchdog and end days all use it.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/steps/TADS-part-a.md, C (Q41.1588 end, Q41.1590) and D (Q41.1546, 3)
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
- **The share of lead finding** (part 39, "TADS" 1 and 6; the differences from Q41.1135): `total.limitMinor` = `freeMinor` of
  `budgetTotal` (TADSS12a), and `funds.receivedMinor` = what `readFunds` says less `openMinor`; **neither ever below 0**, a negative
  one would read as `unknown_budget`. `budgetTotal` is called before any row of accounts, changes or objects is locked, by a preview
  too. Claim, preview, watchdog and end days get it only through this builder. No port: the fixtures hold unchanged.
- A7-4 is yours: a month of 31 days after February. Read what TADSS01 found about it; a kernel that answers otherwise is reported,
  the case stays.
- **The end day of a campaign**, one function in `core/objects.ts` (`campaignEndDay`), also used by `changes/outside.ts` and
  `facts.campaignRow.endDay`: at Meta, TikTok and Microsoft the latest of its ad groups that are not removed, **null when one of
  them has none**; without any ad group the day our own create stored. Meta's `stop_time` proves nothing and is never used.
- **LinkedIn's empty group**: an item without cost (`dailyMinor` 0, `lifetimeLeftMinor` 0) only when **all** of this holds: it is
  not `ours`; a complete structure read shows no campaign under it but removed ones; no create under it is `ready`, `waiting`,
  `sending`, `unknown` or `applied` since that read was asked for. **A group of ours without a campaign has `dailyMinor` null, never
  0**: the kernel does not judge the start of an item without cost. The start of a LinkedIn campaign alone is given with its group's
  item and real budget.
- An object with `unconfirmed_since` counts as active (TADSS17b). Rows of kind `conversion` and `lead_form` are no items.

**From the finished steps (23 December 2026, chain C):**

- Every statement over many rows gets a case in test/advertising/linear.test.ts. It joins nothing row by row: what it needs is read into an array or a hashed "in". (Review of TADSS00.)
- In place of "A preview may read without the lock": budgetTotal locks ads_months, ads_funding and finder_shares and needs a writing transaction, so a preview takes the same locks as a claim, in the same order, and rolls back: commitUnless with a NoChange that carries the answer, as settledAccounts in accounts/routes.ts does. (Review of TADSS00.)
- A connected account closed in this or the last calendar month is passed too, as closed managed ones are, when it has a figure in these months: its spending counts against the total. Else a tenant that closes one account and connects another spends its budget twice in a month. This goes beyond Q41.1135, 1: one line in docs/DECISIONS.md. If the kernel cannot take a closed connected account, report it. (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- **One account the kernel cannot compute stops the whole tenant** (TADK, point 12). `soundness(input)` in this file finds it before the
  kernel does: whole amounts in bounds, days that exist and start at `from`, one row per item and day, one entry per id, an IANA zone, a
  platform of the six, a currency with a rate. The builder still passes the account on (never left out); it answers `malformed: {
  accountId, what }[]` beside the input, and every caller raises `account_malformed` for it, once a day.
- Costless items (ads, ad groups, keywords) are given only beside their campaign as an item of its own, and `parentId` is always filled
  in the live state (points 5 and 13). An item stays while its last day is not settled (17).
- `from` reaches back to the first day of the platform's week in which the month begins (23); all rows begin there.
- No fee of a platform enters any number of the guard (contract section 11), but that a country fee a customer pays has lowered `receivedMinor` of the port already once it is booked, as a `shared` row has.
- The expected inputs are protected again in plan.json: the tool in `main` guards a path that did not exist before.

**From the real code of TADY (30 December 2026)** (it wins over the lines above; contract section 17):

- `receivedMinor` of the real `view` already has what lead finding used taken off (rows `shared`), and refunds and disputes. **Only `openMinor` is taken off here, once**; `claimedMinor` lowers the total and never the funds. It may be below 0 before that: the result is 0, never `unknown_budget`.
- The real `view` answers null while the ledger is empty: nobody has paid yet, nothing managed may spend. It locks `ads_funding` for share, the booking (22c) for update: the order settings, months, funding, shares holds for both.
- A currency other than the budget's: null, as `readFunds` has it.

## Done when

- the funds with rows of each kind of TADY's ledger (`received`, `shared`, `refunded`, `disputed`, `absorbed`, `adjusted`; as a fake, and with the real one once TADY is in `main`): 1,000 received, 100 used by lead finding, 300 open: the guard gets 600, not 500 and not 700; below 0: 0
- each way an account can be malformed, planted in the rows: the input is still built, `malformed` names the account and what, the
  kernel refuses every raise and allows a pause
- the share with a fake port: 1,000 less 300 is a limit of 700 in every caller; more claimed than the budget, more open than
  received: 0 and `total_cap` or `funds`, never `unknown_budget`; one attack case of your own (contract section 4) in group
  `others-money`: a raise that fits the budget and not the budget less what lead finding holds
- every fixture of TADSS02b gives its `expect` exactly
- through `guardChanges`: a raise on 20 January of a connected Microsoft campaign without an end day that fits February (28 days)
  and not a month of 31 is refused with `next_month_cap`; at LinkedIn a budget that days times budget would allow and the kernel's
  rule does not is refused; TikTok's unlisted spending counts against the limit
- 500 generated tenants (seeded): the input is accepted by the guard as computable whenever every budget is known; shuffling rows
  changes nothing
- statements are counted: at most one per table; changes before objects; end days: one ad set without an end gives null although
  `stop_time` is right; our empty group, read as empty, then its campaign made and started over the limit: refused; the empty group
  of a new account does not stop a start, and does with each condition broken alone
- a raise recorded between any two statements of a reader with the lock: it waits; it is seen in one place, never in none
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/limits/guard-input.test.ts
  packages/server/test/advertising/fixtures/guard-input.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS13` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Locks and exposure (TADSS15c).

## Review

By an agent that did not see the work, on Fable at high effort. Write five states of your own, work out the input by hand, and compare.
Then make one account unreadable and see who hears of it. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: `buildGuardInput` (what the guard believes; money), the share of lead finding in the total and the funds, the end day of a campaign, and which LinkedIn group costs nothing. The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS13 | second look at `buildGuardInput` (what the guard believes; money), the share of lead finding in the total and the funds, the end day of a campaign, and which LinkedIn group costs nothing (independent review done on Opus at high) | `git log --oneline --grep '^TADSS13'` |
```
