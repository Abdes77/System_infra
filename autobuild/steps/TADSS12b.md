# TADSS12b · The budget

- Mark: needs TADK and TADH. Exactly: `CAPABILITIES[…].minDailyUsdCents` of `@erp/ads`; `adsAlarm` (TADSS05d); `budgetInForce` of
  `advertising/funds/` (TADY, in `main` since 30 December 2026). Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the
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

- packages/server/src/advertising/limits/budget.ts; core/terms.ts (`termsFit`, `TERMS_GOES_ON_FROM`) and test/advertising/terms.test.ts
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

**Replan of 29 December 2026: three open points of the money's view, settled here** (review of TADSS07d; contract section 14). One rule for all three: **when a total is not known, or higher than what was agreed, nothing is charged and nothing starts, and the answer says so.** The types of `funds-view-port.ts` stay as they are.

- **The tax of a whole month.** The port's `quote` says what is charged now. `monthly.taxMinor` and `monthly.totalMinor` are filled from it only when the charge now **is** a whole month's (media and fee equal `monthly`'s, nothing left over). In every other case both are null, `tax` stands in `notKnown` with the port's own `taxUnknown`, or `no_quote` when the tax of
  `now` is known: nobody was asked for the month's. The tax of `now` is still answered. No rate is worked out from `now` and put on the month. `chargedBy` and the charge go by `now` alone, and `maxTotalMinor` is always `now.totalMinor`, never a month's.
- **A renewal above `maxTotalMinor`.** What was agreed is the `maxTotalMinor` of the last call of a person, kept with the charge. A renewal whose finished total is higher is not charged: need `confirm_total`, and `budget.set` with the same amount and the new total is the way on. That holds too when the agreed charge was for part of a month, so every renewal is higher:
  then it asks once, and the person agrees to a whole month's total. Nobody raises an agreed total by himself, not by the share of the month and not by the tax. Kept null: the card is not charged. The budget in force stays until the money or the month ends; then the end days and the caps stop the spending. Asking less often is TADY's to propose, never by charging more
  than was shown.
- **Why the tax of a charge is null.** `FundsCharge` and `OpenCharge` give no reason, the published `notKnown` needs one: it is `taxUnknown` of the quote made in the same call for the same amount and currency; without such a quote, or when that quote knew the tax, `provider_silent`. `budget.get` makes no quote for it. A null tax is never 0, and an amount without its tax is never
  called a total. `paid: true` with a null tax holds: the total was compared before it was paid.
- `ads_settings.port_owed` comes with TADSS04b, with its export decision; this step adds no table and no column. The stages are `main`'s: `ok`, `past_due`, `restricted`, `shut`.

**From the real code of TADY (30 December 2026)** (it wins over the lines above; contract section 17):

- **The fee, in the exact order of contract section 14, "The fee is compared before the port is called".** One function here does steps 3 to 5 for every caller (`budget.set`, `start` of 19d, `port_owed` told by 23): nobody else calls `setBudgetUpTo`, and a test over the sources says so. When the fee differs nothing is changed at the port, nothing is charged, and the answer carries the new fee.
- `chargeRefusal` compares versions of the terms, so it already sees another fee; what it does not see is a lower budget, a call with `maxTotalMinor` null or 0, and the moment between the lock and the port. The new comparison is for these three.
- **What the port does not answer but throws**: `FundsError` (contract section 17, 4). `feature_off` and `account_not_open` become `stage` when the stage says so, else `no_money_port`; `agreement_missing` and `bad_input` are our own mistakes: `our_mistake`, and nothing is in force. In each case the amount stays stored and a lower budget stays in force with `port_owed`.
- **A managed part of 0** where one was in force is told as `stop(db, actor, { refundNow: false })`, never as a budget of 0; `port_owed` then holds `what: 'stop'`.
- `judgeBudget` answers `currency` for a managed part in a currency that is not in `FUNDS_CURRENCIES` (imported; no list of ours). A cost under `floorOf` is `kind` `none`.
- `settleBudget` reads `budgetInForce(tx, new Date(now))` and nothing else; `paid` of an answer never puts a budget in force. The managed part in force is the lower of what it says and what is wanted.
- A tenant whose key `advertising.funds` is missing has no money port in the sense of section 14: `no_money_port` for a managed part, connected accounts alone start.
- `funds-view-kit.ts` gets two cases more, eight in all (autobuild/PLAN_REVIEW.md, "Ask of TADY", 7 and 8): the fee changes between our last reading and the filler's transaction; a renewal whose fee, written down as agreed, is above that of the accepted terms is not charged.

**The customer pays the country fees (30 December 2026)** (it wins over the lines above; contract section 11, rules CF1 to CF12):

- **`termsFit` and `TERMS_GOES_ON_FROM` are made here** (contract section 14, "Which terms are enough"), and `chargeRefusal` asks them in place of "the accepted version is the current one". This corrects one line more: a renewal is not held back because our fee was raised, for the agreed one is charged (A22). **It is held back when the fee of the charge itself is above that of the accepted version**: `chargeRefusal(db, { person: false, budgetMinor, feeBp })`, where `feeBp` is the fee that charge is made with; left out: `terms_changed`.
- **TADY is in `main` since 30 December 2026**, so `budgetInForce` comes from `advertising/funds/index.ts`, `FUNDS_CURRENCIES` and `floorOf` from `advertising/funds/currencies.ts` (never a list of ours). The fee is still read with the port's own `summary(db)` (contract section 14, step 3), and a `FundsError` is known by its `name` and `code`, not by `instanceof`. The quote (`FundsViewPort`) is **not** there: chain E builds it, and `no_money_port` stays until then.
- A quote changes no amount because of country fees: they come out of the prepaid money and are no part of what is paid now. What a person is shown of them is 25d's.

## Done when

- **older terms go on**: `TERMS_NUMBER` higher by one (a seam of the test) and the workspace still with the one before: a renewal, a later try and a changed budget are not refused; a first start and a start after a stop are `terms_changed`; `TERMS_GOES_ON_FROM` raised to the new number: all are refused; nothing accepted: always refused; a raised fee: a changed budget refused, a renewal at the agreed fee not. **The fee of the charge above the accepted one**: accepted at 10 %, newer terms accepted at 8 % while running, the fee back at 10 %: a renewal at 10 % is refused, at 8 % not; a fee written down as agreed that nobody accepted (point 5 of section 14): refused; `feeBp` left out: refused. In "terms of an older version" of the next item this table counts
- **the fee of the person**: raised, lowered and taken away (a) between the quote and `budget.set`, (b) between our lock and the port (a fault seam), each for a first budget, a raise, a lower one, the same amount again, `maxTotalMinor` null, and told by `port_owed`: the port is not called (but for a lower budget with a lower fee), nothing is charged, the agreed fee stands as before, the answer has the new fee, and after accepting it the same call goes through once. Planted: the reading right before the port taken out turns a case red
- a lower budget with a raised fee: in force on our side at once, `port_owed` stands, a renewal is refused `above_wanted`, and after the new terms the port hears it once
- each `FundsError` and a port that throws something else: the code named above, nothing in force that was not before; a managed part that becomes 0: `stop`, never a budget of 0; `paid: true` while `budgetInForce` still has the lower one: the lower one holds; these run against TADY's real port too, as far as `FundsPort` has them; the rest, which needs `FundsViewPort`, stands under `Open points:`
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
  Our stand-in passes all of them, the two of 30 December too, and a stand-in with each fault planted fails exactly its case. TADY runs the same file against its real ledger
- **the three open points**: a first charge for a whole month: the month's tax and total are those of `now`; a raise in the middle of a month, and a start with money left over: both null, `tax` named with its reason, the tax of `now` still there, and a planted extrapolation turns the test red; a first charge for ten days, agreed, then a renewal for a whole month (a case of the kit): not charged, need `confirm_total`,
  the same amount with the new total: charged once; kept null: the card is not charged; a charge and an open charge with a null tax: the reason of the quote of the same call, else `provider_silent`, never 0
- the hint after a budget in force, a lower one and an ended one; with a fake share port: the port for the funds is asked for the same amount as without; the limits fill only the rest
- `budget.test.ts` with a fake port: every error; paid at once, paid later by event, never paid; the port throws after the money
  moved; raise and lower in one second; no managed account: the port is never called; a job as actor: refused; stopped between the
  port and the commit (a fault seam), then settled
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/limits/budget.test.ts
  packages/server/test/advertising/limits/quote.test.ts packages/server/test/advertising/limits/charge-refusal.test.ts` passes, and so do the other
  commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS12b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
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
