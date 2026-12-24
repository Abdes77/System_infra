# TADSS12b · The budget

- Mark: needs TADK and TADH. Exactly: `CAPABILITIES[…].minDailyUsdCents` of `@erp/ads`; `adsAlarm` (TADSS05d); `budgetInForce` of
  `advertising/funds/` only when TADY is in `main`. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the
  specs") first; the merged code wins over this brief.
- Requirements: Q41.1130, Q41.1134. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1130 Q41.1134`

## Outcome

A tenant's wanted budget becomes the budget in force only when the terms are accepted and, for managed accounts, the money is there;
a lower one is in force at once.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/limits/*.ts, funds-port.ts, core/{terms,alarm}.ts
- docs/design/part-41.md lines 342 to 376

## Owns

- packages/server/src/advertising/limits/budget.ts
- packages/server/test/advertising/limits/budget.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `setBudget(db, actor, { amountMinor, currency, now })` and `settleBudget(db, actor, { now })` (called by `start`, by the event
  `advertising.funds.received`). Order: judge ceiling, minimum, currency; store the wanted amount; outside any transaction call the
  port for the managed part; then one transaction that puts the budget row in force and rescales the split.
- `actor` must be a person (`userId`), and terms must be accepted before the port is called: else the amount is only stored.
- `below_minimum`: less than `30.4 ×` the smallest `minDailyUsdCents` of the platforms the tenant may use now (feature keys,
  bindings), converted up. No rate: `currency`.
- A lower budget: in force in the first transaction, before the port is told. The port's "month" is UTC, ours the account's: nothing
  adds the two.
- Above the ceiling: `ceiling` and one alarm. `feeMinor`, `leftMinor` for the answer come from TADSS12a.
- The split is rescaled to `freeMinor` of `budgetTotal` (TADSS12a), never to the whole budget. **What is collected in advance does
  not change** with lead finding: it stays the budget less the limits of connected accounts, and nothing without a managed account.
- `noteBudget(db)`: after the commit in which a budget comes into force, is lowered or ends, `ads_budget_note(tenant, <budget in US
  cents, rounded up>)` (TADSS05b), a hint for the order of a stop; no rate: the old hint stays. It never fails its caller. TADSS19d
  calls it at `off`, with 0.

**From the finished steps (23 December 2026, chain C):**

- A change of the budget's currency leaves `split_minor` in the old currency, and months already begun have no rates to the new one: judge a wanted budget with `ratesOn`, which stores nothing, and say in the report how the split follows the new currency.
- A change of the budget's currency converts both `split_minor` and `base_minor` on the budget's row (review of TADSS12a: `ads_limits.base_minor` is an account's limit as last set, on the budget's row the total it was a part of; every new total is divided from these two). Test a change of currency followed by a rescale down and back.
- The transaction that puts a budget in force calls lockSettings, limitRates to the new currency, readFunds(tx, null) and the share port's view (a first budgetTotal does both when a budget stands in that currency) BEFORE it writes the row of ads_limits; then budgetTotal again and rescaleLimits. Else the funding and the shares are locked after the limits. (Review of TADSS00.)

## Done when

- the hint after a budget in force, a lower one and an ended one
- with a fake share port: the port for the funds is asked for the same amount as without; the limits fill only the rest
- `budget.test.ts` with a fake port: every error; paid at once, paid later by event, never paid; the port throws after the money
  moved; raise and lower in one second; no managed account: the port is never called; a job as actor: refused; stopped between the
  port and the commit (a fault seam), then settled
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/limits/budget.test.ts` passes, and so do the other
  commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS12b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS12b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- `start` (TADSS19d), the event (TADSS27).

## Review

By an agent that did not see the work, on Opus at high effort. Find a sequence after which the budget in force is higher than what
was paid. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS12b | second look at when a budget is in force (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS12b'` |
```
