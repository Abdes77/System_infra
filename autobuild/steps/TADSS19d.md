# TADSS19d · The tenant's switch

- Mark: needs TADK and TADH. Exactly: the feature key `advertising.core`; `fundsPort()`, filled by TADY (in `main` since 30 December 2026). Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1140, Q41.1181. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1140 Q41.1181`

## Outcome

A tenant goes from `off` to `on` and back, with terms, budget and money in order, and a second click changes nothing.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/core/terms.ts, limits/budget.ts, changes/stop.ts
- packages/server/src/tenant-admins.ts; packages/server/src/billing/ (the stage: `billing_stage` of `platformApi()`)

## Owns

- packages/server/src/advertising/core/terms.ts, locales/en.json, packages/server/test/advertising/terms.test.ts
- packages/server/src/advertising/core/{state,money-events}.ts, jobs.ts
- packages/server/test/advertising/{state,money-events}.test.ts
- packages/server/test/isolation-jobs/advertising-tads.ts: these jobs

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `startAdvertising(db, actor, { termsVersion, amount?, maxTotalMinor, only?, now })`, `stopAdvertising(db, actor, { refundNow?, now })`, `settleState(db,
  …)`: the table `off → starting → on → stopping → off` as data; every other move throws. **`start` with an amount accepts, stores, charges and starts in one call, by the four steps of contract section 14**, or refuses
  with nothing charged.
- `start` refuses by `chargeRefusal` (TADSS12b), the same function that holds a charge back, in this order: stop by staff, admin (`tenantAdmins`), stage `ok` or `past_due`, terms version, `termsReady()`; then no amount: `no_budget`; then
  `judgeBudget`. The event `advertising.started { only }` comes once, with `on`.
- `starting` becomes `on` when the budget is in force; `stopping` becomes `off` when no campaign of ours may be active and nothing
  is in flight.
- `stop` answers at once with the number of campaigns to pause; `refundNow` needs an admin and goes to the port after the stop is
  committed. **Our own stop is written before the funds port's `stop` is called**, with and without a refund, so that
  `advertisingStopped` answers whenever TADY counts days after a stop.
- `core/money-events.ts` takes TADY's three events: `advertising.funds.received` → `settleBudget`, `settleState`, waiting `funds`
  changes to `ready`, `ads_due_put` for `end_days`, need `pay` off; `.lowered` → `ads_due_put` for `watch` and `end_days` now; `.failed` → `needs =
  'pay'` on the managed accounts. Each handled twice does its work once.
- No name of a person in the event; the audit row has the version and the user id.
- **Newer terms while it runs** (part 39, "TADS" 10; differs from "a second `start` changes nothing", Q41.1140): `start` in
  `starting` or `on` by an admin whose `termsVersion` equals the **current** one, not just a newer one, and is another than the
  stored one, stores version, person and time with its audit row. The same checks of admin, stage and `termsReady()` as a first
  start. **Nothing else happens**: no `advertising.started`, no `settleBudget`, no change of state, and no new agreement on the fee,
  which stays with the port's `setBudget` although the version carries the fee after the dot. The same version again writes nothing.
  While `stopping`: refused as before.
- `core/terms.ts`, `locales/en.json` (made by TADSS07a): one more paragraph says that we may also write to businesses in the
  customer's name, from its mailbox, when it uses lead finding; `TERMS_NUMBER` becomes 2, and `TERMS_NAME_FINDER = 2`, the first
  number whose text says so. `acceptedTerms(tx): Promise<number | null>`: the number before the dot of what the tenant accepted.
- At `off`: the hint of the budget goes to 0 (`noteBudget`, TADSS12b), after the commit.

**From the finished steps (23 December 2026, chain C):**

- Every new "for update" goes into LISTED of test/advertising/locks.test.ts, a new table into its ORDER, and every new path that locks or writes two of the tables gets a case there, also when it locks by an update alone. (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- `termsParagraphs(feeBp): { key: string; text: Readonly<Record<string, string>> }[]` in core/terms.ts beside `termsText`: the same
  paragraphs in the same order as language maps from the catalog (today `en` alone), LinkedIn's two among them. `acceptedTermsOf(db):
  Promise<{ version: string; at: string } | null>` reads what was accepted and when; the person stays in the audit row.
- `start` stores `only` in `ads_settings.only_platform` (4110) with the terms; `chosenPlatform(db)` reads it back. Left out: null, all.
  A second `start` for newer terms while it runs changes it no more than the rest.
- `runningNow(db): Promise<{ state; running; stopping; reason: string | null; notStoppable: { accountId; platform }[] }>` in core/state.ts for `advertising.running` (contract section 8): from the mirror and the journal alone, no feature
  asked. `notStoppable`: a connected account whose sign-in has run out while the plan lacks advertising (TADH-F8).
- After a lost feature, as after `restricted`: `start` is the only way on; it asks terms, stage and money anew. The watch of a tenant in `starting` calls `settleBudget` and `settleState` (TADSS23).
- In `starting`, the same version with the amount goes on where the call before stopped (contract section 14); "the same version again writes nothing" holds in `on`.
- **`port_owed`** (contract section 14): every transaction that stops notes it, the answer of the port clears it; step 3 that does not find `starting` notes and calls the port's `stop` again. `start` in `on` ends the account stops with the reason `feature_off` whose keys are back, after the checks of a first start, and runs `resume` for them; nothing is charged.
- `defineJob` names `account: 'records'` for `advertising.money` (contract section 8; the check `job-account` refuses a job without it).
- **From 25a:** `start` answers `stopping` while the last stop is still running; `start` that takes newer terms alone in `starting`, with nothing paid, gives the address or the line `payment_page` in `notKnown`.

**From the real code of TADY (30 December 2026)** (it wins over the lines above; contract section 17):

- **`start` calls the port only through the one function of 12b** that compares the fee right before (contract section 14): a fee that changed between step 1 and step 2 is `terms_changed`; as with `total_changed`, `starting` and the need `pay` stay, nothing is charged, and the person sees the new fee.
- `start` with newer terms alone never tells the port, so its agreed fee stays, and TADY renews at the lower of the two. No answer of ours calls the new fee the one that is charged.
- **`.lowered` has a `cause`.** `refund`, `dispute`, `adjusted`: as written above. **`ended`: collection has ended without us** (contract section 17, 5): when the state is `on`, the managed part is above 0 and `budgetInForce` is null, the managed accounts are paused at once with `stopIn` for each, basis `safety`, cause `funds`, `reason.code` `collection_ended`; the state stays `on`, with the need `pay`, and
  `budget.set` is the way on. In `starting`: the need `pay` stays. After our own `stop` the same event changes nothing.
- **Whoever hears that the port has stopped makes the figures due** (`ads_due_put` for `figures`): only now is the last day known that must be booked, and it can lie days after our own stop (contract section 17, 1). That is the answer of `stop`, and the event with `ended`.
- `port_owed` `stop` is told until it is answered; each repetition is harmless there. `refundNow` a second time only brings the day forward.

**The customer pays the country fees (30 December 2026)** (it wins over the lines above; contract section 11, rules CF1 to CF12):

- **Here a workspace accepts the country fees, and nowhere else.** The transaction that stores an accepted version sets `ads_settings.country_fees_at` to `now` when `holdsCountryFees(version)` and it is null; never again after that, by no stop, no start and no newer version. It is so in a first start (also when the charge fails afterwards) and in `start` with newer terms while advertising runs.
- `core/terms.ts`: `TERMS_COUNTRY_FEES: number | null = null` and `holdsCountryFees(version: string): boolean`. **The sentence is not written here**: the text a customer accepts is the owner's (contract section 11, "The switch is off"). No draft of it goes into `locales/en.json`. `TERMS_NUMBER` 2 of this step does not hold it, and leaves `TERMS_GOES_ON_FROM` at 1.
- `docs/HUMAN_TODO.md` gets one line `41-TADS-<n>` (owner): agree to the paragraph on country fees; the finished proposal below, word for word; the question of order 1108 with its two sentences and what holds until it is answered; what is changed once he agreed (contract section 11, "Switched on"), and that nobody is charged a country fee until then.

**Our percentage is on the ads only (30 December 2026)** (it wins over the lines above; contract section 11, rules CF13 to CF15):

- **The finished proposal**, for HUMAN_TODO, not for the catalog:
  - "**Country fees.** For accounts that we manage: some advertising platforms, today Google and Meta, charge a fee of their own on top when your ads are shown in certain countries, for example Austria, France, Italy, Spain, Turkey or the United Kingdom. The rate is the platform's own, for the country where the ad was shown and for that day. You pay this fee: we take it from the advertising money you paid in advance and show it as a line of its own with country and rate, apart from what your ads cost. This holds for ads shown from the day after you accept this paragraph, never for earlier days. If the platform does not tell us the country, or your advertising money is used up, we pay the fee. If the platform corrects its figures downwards, the difference goes back into your advertising money, or to you if that was paid back already. If it corrects them upwards within 35 days, we take the difference the same way. Taxes that a platform adds because of our company's address are not part of this; we pay them."
  - with `OUR_PERCENT_ON` `ads` (what is built and holds until the owner answers), right after it: "Our own fee of {fee} % is not taken on country fees, and we add nothing to them. We charge it when you pay in, before we know them; so with each country fee our percentage on it goes back into your advertising money."
  - with `all` instead: "Our own fee of {fee} % is worked out on the whole amount you pay in, so also on the part that goes to country fees."
  - With it stands for him: the two sentences are the only difference; the last sentence, on taxes, is the default of order 1104 and changes if he answers that one otherwise; the paragraphs `price` and `limit` of today stay true with both; whether a shift from the fee to the advertising line after the invoice needs a note for the accountant (it changes neither total nor tax) belongs to TADY-4.
- `core/terms.ts`: `OUR_PERCENT_ON: 'ads' | 'all' = 'ads'` with a comment that says who may change it and with what. No environment variable, no setting, no procedure reads or writes it.
- The transaction that sets `country_fees_at` (or finds it set) with an accepted version that holds the sentence also writes `percent_on_all_at`: value `all`: `now` when it is null; value `ads`: null. A version that does not hold the sentence changes neither.

## Done when

- **the setting of our percentage** (seams for the constant and the number): value `ads`: `percent_on_all_at` null; `all`: the instant, the same after a second acceptance; `all` and later `ads`: null; the value changed without a new acceptance: the column of every workspace as before, and nobody is refused `terms_changed` by it; `terms.test.ts` red when the text has both sentences, none, or the one of the other value, and when one number of the terms has had two values: the test keeps a list of each number from `TERMS_COUNTRY_FEES` on with its value (empty today), whose last entry is the present one; a line of it is added, never changed
- the proposal stands in HUMAN_TODO word for word with both sentences, and no word of it in `locales/en.json`
- **the acceptance of country fees** (with a seam that makes a number hold the sentence): accepted once: the instant is stored; a newer version, a new fee, a stop and a new start: the same instant; an older version accepted first and the new one later: the instant of the new one; a member who is no admin, staff, an old and a made-up version: null; two at once: one instant. With the constant as it is: null whatever is accepted, and `terms.test.ts` goes red when the paragraph exists without the constant or the constant without the paragraph
- the fee raised between step 1 and step 2 of `start`: nothing charged, no agreement, `terms_changed` with the new fee; accepted: one charge
- **collection ended by the money** (a fake port: `budgetInForce` null, `.lowered` with `ended`): in `on` with managed and connected accounts the managed ones are paused in the same run and the connected ones go on; the event twice, late, before our own stop and after it; an event with `refund` does not do this
- after `stop`, and after `ended`, `figures` is due; a port that answers only the third time: due after the third
- `start` with an amount while no money port is there and a managed part is above 0: `no_money_port`, nothing charged, no state change; with connected accounts alone it starts
- **`start` and `stop` crossed**: stop between the gate and the port, and between the port and step 3: the port was told to stop last, no renewal is planned (`summary().nextChargeOn` null), nothing runs; the process dies before the port hears of a stop: the next watch tells it. One platform's key gone and back while the tenant is `on`: `start` brings its campaigns back,
  charges nothing, and does nothing while the key is still away; `start` in `starting` with newer terms and an amount: accepted, charged, started
- **killed after each of the four steps** of contract section 14 (a fault seam), with a fake money: accepted and not charged stays so and the same call goes on; charged and not started becomes `on` by the event, and without an event by the next watch; stopped in between: nothing
  starts, the money stays in the funds; `start` twice at once and after a lost answer: one charge, one event; a returning customer with old terms: `terms_changed`, nothing charged; no amount in `off`: `no_budget`
- `runningNow` in every state, in a workspace without the feature and with an account nobody can stop
- `only` chosen, read back after the start, after a stop and after newer terms; every paragraph of `termsText` stands in
  `termsParagraphs` under its key; accepted version and instant of a tenant with older terms; and: newer terms accepted while `starting`
  and `on`: version, person, time, audit row, and nothing else (events, port, state and budget compared before and after); an older, a
  future and a made-up version, a member who is no admin, staff: refused; twice at once: one audit row; `stop`: at the moment the fake
  port is asked, `advertisingStopped` answers `tenant`; one attack case of your own (contract section 4) in group `people`: somebody who is no admin accepts newer terms, or an admin a
  version nobody was shown
- every pair of states and moves; start twice at once, start during `stopping`, stop during `starting`; a member who is no admin, an admin removed a second ago, staff; production without `ADVERTISING_TERMS_READY`: `terms_not_ready`
- the funds arrive after a stop: nothing starts; each of the three events twice, late and in the wrong order
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/state.test.ts
  packages/server/test/advertising/money-events.test.ts packages/server/test/advertising/terms.test.ts` passes, and so do the other
  commands of the plan for this step: `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS19d` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Procedures (TADSS25c), unpaid and closed tenants (TADSS24b).

## Review

By an agent that did not see the work, on Fable at high effort. Start without the right, without the money, or twice. A reviewer does
not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: starting and stopping a tenant (money, who may); who may accept newer terms while it runs, and that nothing else changes by it. The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS19d | second look at starting and stopping a tenant (money, who may); who may accept newer terms while it runs, and that nothing else changes by it (independent review done on Opus at high) | `git log --oneline --grep '^TADSS19d'` |
```
