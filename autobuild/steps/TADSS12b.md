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
- packages/server/test/advertising/limits/{quote,charge-refusal}.test.ts
- `packages/server/test/advertising/funds-view-kit.ts` and its use in `limits/charge-refusal.test.ts`

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `setBudget(db, actor, { amountMinor, currency, maxTotalMinor, now })`, called by `budget.set` and by `start`; `settleBudget(db, actor, { now })`, called after the event `advertising.funds.received` and by the watch of a
  tenant in `starting`: it **only reads** `budgetInForce` and never charges. Order of a set: judge ceiling, minimum, currency; store the wanted amount; ask `chargeRefusal`; when it answers null, outside any transaction, call the
  port for the managed part; then one transaction that puts the budget row in force and rescales the split. **The whole rule is contract section 14.**
- `actor` must be a person (`userId`), and `chargeRefusal` must answer null before the port is called: else the amount is only stored and the answer names the code.
- `below_minimum`: less than `30.4 ×` the smallest `minDailyUsdCents` of the platforms the tenant may use now (feature keys,
  bindings), converted up. No rate: `currency`.
- A lower budget (contract section 14 says what that is): in force in the first transaction, which notes `port_owed`, before the port is told. The port's "month" is UTC, ours the account's: nothing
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

**Replan of 25 December 2026** (it wins over the lines above):

- **Contract section 14 is this step's specification**: `budgetFacts` (one source, the same rates), pure `judgeBudget` and `chargeRefusal`, `quoteBudget(db, { amountMinor, currency, now })`, `notKnown`, the managed part of 0, and `maxTotalMinor`,
  which goes to `fundsView().setBudgetUpTo`. `chargeRefusal` and `quoteBudget` are exported; a refusal by the port (`total_changed` with the new total) is answered as it is.
- **The money's half is TADY's**: `FundsViewPort` of TADSS07d with `quote` (tax by Stripe's preview), `setBudgetUpTo`, `openCharge`. Nothing is guessed, and no tax is worked out here. The quote's outside call is made when no transaction is open.
- **Locks of the quote, decided** (the point of TADSS00 on previews and `budgetTotal`): it takes none. It never calls `budgetTotal`,
  `limitRates` or `lockSettings`, which lock months, funding and shares and store rates: somebody who types an amount must not hold up a
  claim. It reads in one `db.read`: a month's frozen rates as they are stored, `ratesOn` where there is none, and a reading form of `ceilingOf`. So it is true for the
  moment it was asked; `setBudget` judges again under the locks. (A plan's preview, TADSS18a, does take them and rolls back, because the
  guard decides on it.)
- The tenant's ceiling and the budget hold no fee of a platform (contract section 11).
- **From 25a:** `notKnown` as in Deviations 1 to 3 of `autobuild/reports/TADSS25a.md`: a null amount is always named there; `paymentUrl` may be null without a line only when nothing is left to pay.
- **From the review of 25a:** `kind` `none` goes with four zeros and `chargedBy` null; `chargeMinor` null without `heldBy` needs a line for `payment_page` or an address; with connected accounts alone and no port `feePercent` is null and so `now` is named although nothing is charged: the screen goes by `kind`.

## Done when

- **no charge while a start would be refused**: one case for each answer of `chargeRefusal` (terms of an older version, terms not ready, staff stop, everything stopped, every platform of the tenant stopped, `restricted`, `shut`, no admin, `off`, `stopping`), each also for a
  customer who accepted once before: the port is not called, the amount is stored, the answer names the code; a stop between storing and the port: not called
- a **lower** budget (below what is in force, state `on`) with old terms, under a staff stop and in `restricted`: in force at once, the port told with `maxTotalMinor` 0, nothing charged; **killed before the port is told**: `port_owed` stands, the next run tells it, and an event of the old budget never puts more in force than the wanted one; below a mere wish in `starting`:
  not in force before it is paid; in `off` and `stopping`: the port is not called, a refund under way stays; `chargeRefusal` of an attempt without a person, and of one above the wanted budget
- **never more than the screen said**: with a fake money whose tax moves between quote and charge: a total one minor unit higher is refused, nothing charged; the same or lower is charged; `maxTotalMinor` null: the card is not charged, the payment page is
  answered; a money port without `setBudgetUpTo`: nothing charged; the same call twice at once and ten times in a row: one charge
- **preview and charge are the same**: over 2,000 generated states (first budget, raise, lower, after a stop, another currency,
  connected accounts alone, a frozen rate other than today's, a ceiling below, each refusal) with a fake money that keeps one rule, `quoteBudget` and then `setBudget` in the
  same state give the same refusal, or the same media, fee and total before tax; every table and the calls of the fake are compared
  before and after a quote: nothing changed, nothing charged; a quote while a claim holds every lock answers at once; tax null stays
  null and never becomes 0; a managed part of 0 is `none` with zeros without any port; a managed part without a port, or with a port that cannot quote, is null and named in `notKnown`
- **no money port, no money** (contract section 14): `fundsView()` null and a managed part above 0: `start`'s decision, `budget.set` and an attempt without a person answer `no_money_port`, the wish is stored, neither port is called; connected accounts alone: not refused. Planted fault: the refusal taken out turns a test red; **the kit for any filler of the port**: `packages/server/test/advertising/funds-view-kit.ts`, `fundsViewCases(make)`, which knows nothing of the filler but `FundsViewPort` and a handle that declines a card, moves the clock and counts charges. Its cases: (1) quote and open charge charge nothing;
  (2) a total above the agreed one: nothing charged; (3) first charge declined, staff stop, next try: no charge leaves; (4) `start` and `stop` crossing in both orders: the stop wins and the refund day stands; (5) a lower budget told late is taken, nothing charged; (6) a renewal above the agreed total: not charged, need `confirm_total`.
  Our stand-in passes all six, and a stand-in with each fault planted fails exactly its case. TADY runs the same file against its real ledger
- the hint after a budget in force, a lower one and an ended one; with a fake share port: the port for the funds is asked for the same amount as without; the limits fill only the rest
- `budget.test.ts` with a fake port: every error; paid at once, paid later by event, never paid; the port throws after the money
  moved; raise and lower in one second; no managed account: the port is never called; a job as actor: refused; stopped between the
  port and the commit (a fault seam), then settled
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/limits/budget.test.ts
  packages/server/test/advertising/limits/quote.test.ts packages/server/test/advertising/limits/charge-refusal.test.ts` passes, and so do the other
  commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS12b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS12b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- `start` (TADSS19d), the event (TADSS27).

## Review

By an agent that did not see the work, on Fable at high effort. Find a sequence after which the budget in force is higher than what
was paid. Then find a state in which the preview says one amount and the charge is another, a preview that costs something, and a charge that leaves although a start would be refused. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: when a budget is in force (money). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS12b | second look at when a budget is in force (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS12b'` |
```
