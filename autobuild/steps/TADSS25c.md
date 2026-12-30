# TADSS25c · Tenant procedures

- Mark: needs TADK and TADH. Exactly: the feature key `advertising.core` (a contract procedure must name an existing key). Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1185, Q41.1186, Q41.1189, Q41.1196. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1185
  Q41.1186 Q41.1189 Q41.1196`

## Outcome

A tenant's people can set a budget, start, stop, see status and results, and connect accounts through the API, each with exactly the
right it needs, and nothing by an API key.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/SPEC.md: the table of Q41.1185
- packages/api-contract/src/schemas/advertising.ts; packages/api-contract/src/contract/schedule.ts and
  packages/server/src/procedures/schedule.ts (the pattern)
- packages/permissions/test/matrix/ (one part file), packages/server/test/billing-stage/matrix.test.ts,
  packages/server/test/isolation-inputs/schedule.ts

## Owns

- packages/api-contract/src/contract/advertising/core.ts and one line in contract/index.ts;
  packages/server/src/procedures/advertising/core.ts and one line in procedures/index.ts
- packages/server/src/advertising/index.ts, core/needs.ts (TADSS07d made the registry; here its providers and the order)
- packages/server/test/advertising/procedures.test.ts, exports.test.ts
- packages/permissions/test/matrix/part-41.test.ts; packages/server/test/isolation-inputs/advertising-tads.ts;
  packages/server/test/billing-stage/matrix.test.ts (rows)
- packages/server/src/assistant/rules/advertising.ts and its import in rules/index.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- The oracle of `part-41.test.ts` first, from the table, not from the contract.
- `admin` means: the grant, and in `tenantAdmins(tenantId)` at the moment of the call. `stop` and `accounts.disconnect` have
  `lockExempt: true`. None is public.
- Handlers are thin: input, right, engine function, answer. Ids of another tenant: `NOT_FOUND`. Errors carry codes only.
- `status`: `needs` from accounts and `registerNeeds(provider)`, one per platform, the most urgent first; **a need may have
  `platform: null`** (part 39: `mailbox`) and stands after those of the platforms; a change that waits for the month to turn is no
  need and shows as `preparing`.
- `budget.get`: `leftMinor` less what is not booked.
- `advertising/index.ts` exports exactly the names of Q41.1189 (with `registerManagedAccount(db, actor, input)`) and, for part 39,
  `registerBudgetShare`, `budgetShare`, `budgetShareChanged`, `shareMonths`, `adsNeeds`, `advertisingStopped`, `acceptedTerms`,
  `TERMS_NAME_FINDER`; a test compares the list and proves that `applyChange`, the claim and `runStep` are not reachable.
- If the frozen contract baseline must be recorded (`pnpm check:contract`), do it as docs/HOWTO.md says.
- `start` also accepts newer terms while advertising runs (TADSS19d): the same procedure, right and check of admin; the answer is
  the state, unchanged.
- The needs of TADSS14b (`budget_unknown`), TADSS16b (`changeNeeds`) and of the account rows whose `needs_who` is `tenant` are
  registered here; those for staff are never shown to the tenant. `noteConversion`, `pauseCampaign` and `refuse` are exported too,
  for TADC and the bindings.
- **`advertising.stop` and `accounts.disconnect` name the feature `core`**, not `advertising.core` (contract section 8), and are
  `lockExempt`. Naming `advertising.core` would be wrong twice: a workspace without it would get `NOT_FOUND`, and
  `LOCK_EXEMPT_FEATURES` would keep `advertising.core` in every read-only workspace. For a tenant without advertising both answer
  zero campaigns and write nothing. `refundNow` works as before. All other procedures name `advertising.core`.

**From the finished steps (23 December 2026, chain C):**

- From TADSS25b and its review: `adsReport` and `figuresOf` refuse days older than 25 months with `DAYS_NOT_KEPT`: the handler makes it an input error. A fee that is not known is answered as null (`feeMinor`, `feePercent`, `termsVersion`), never 0. `ceilingMinor` has no currency while no budget is set: name the currency it is in, or answer null. The converted total is a function of its own, `convertedTotal(db, dayRows)`; `key` and `currency` together name a row.
- A provider of customers that is not believed because it named a foreign id: `customersKnown` false (TADSS25a).
- DaysNotKeptError becomes an error of the input with the code DAYS_NOT_KEPT and its firstKept, a day and no text. feeMinor, feePercent and termsVersion of budget.get are null while no fee is known, never 0. (Review of TADSS00.)
- The forms are settled by TADSS25a: this step changes none of them; a member that cannot be filled goes under `Plan changes needed:`.

**Replan of 25 December 2026** (it wins over the lines above):

- `contract/advertising/core.ts` exists since TADSS25a: mount it in `contract/index.ts` with the handlers. Each answer is filled whole: `mayOrder` from `tenantAdmins`, `because` per platform and
  `accounts` of `status` from the rows, `total` of `results` from `convertedTotal`.
- No answer to a tenant has a platform's fee (`platformFee…`) or the reserve held back for it. The country fees a customer pays itself are lines of their own, `countryFee…`, and come with TADSS25d, with what our percentage does with them: `feeMinor` and `feePercent` of `budget.*` stay what is charged at the order.
- **`advertising.running`** answers `runningNow` (TADSS19d); it needs the grant of `stop`, else `FORBIDDEN`. Feature `core`, `lockExempt`; its row in the billing-stage matrix.
- **`start`** hands terms, amount and `maxTotalMinor` to `startAdvertising`, **`budget.set`** to `setBudget`; no handler asks the port. `notKnown` is passed on as the engine gives it.
- The states of platforms without an account come from `registerPlatformStates` (TADSS07d); a need whose `accountId` is no row of ours is passed on as it is.
- A need with `name` and `link` passes TADSS07d's check; one that does not is shown without them.
- **`budget.quote`** calls `quoteBudget` (TADSS12b) and answers its refusals as `budget.set` does. **`openCharge` of `budget.get`**
  comes from `fundsView()` and is given to an admin (`tenantAdmins` at the moment of the call) and to nobody else, support sign-ins
  included: the address of a payment page lets whoever has it see the invoice and pay it. It never stands in a log line, an audit row,
  an event or a need. After a reload it is read anew each time, never kept here.
- `accounts` of `status` lists the tenant's accounts that are not closed, connected and managed, each with the `accountId` that
  `accounts.disconnect` takes; `only` comes from `chosenPlatform`, `terms` from `termsParagraphs` and `acceptedTermsOf` (TADSS19d).
- The real port of TADY (in `main`) is asked too; quote, then set, for a first budget and a raise: the same amounts before tax. The quote needs `FundsViewPort`, which chain E builds: while it
  is not there, the report says so under `Open points:`.
- `advertising/index.ts` also exports what the waiting tracks need since the replan: `registerLeadTasks`, `platformFees`, `registerOurPlace`, `chargeRefusal` (TADY's monthly charge), and for the
  bindings `dearestRatePpm`, `mostWithFee` and the types of binding.ts. `runnerBasis` is not exported: the basis `runner` stays ours.
- **From 25a:** `results` answers `advertisingResultsAnswerSchema`; refusals are of `advertisingErrors`; `total_changed` and `DAYS_NOT_KEPT` carry their figure in `message`.
- **From the review of 25a:** the null of an unknown fee is passed on, never `?? 0`; a total worked out from the rows by day for another view keeps the rule over both. A case without the money port belongs to its five states.
- **`results` hands on what `adsReport` answers** and works out no amount of its own: the public report (TADV) reads the same function, and the two must show the same numbers.

**Replan of 29 December 2026, after the merge of `main`** (it wins over the lines above):

- **One rule row for each procedure that is mounted** (check `assistant-actions`; `docs/HOWTO.md`, "Tell the assistant about a new procedure"). Reads are `read`. Whatever charges, starts, raises, connects, disconnects or accepts terms is `always` or `never`, never less: `start` and `budget.set` spend. When in doubt `never`, with `why`. No row of class `write`: that list is closed.
  Nothing here reads record events, so nothing registers a reaction.
- `packages/server/src/assistant/rules/` is among the files of the track (`tads-checks.mjs`); `assistant/index.ts` is not and needs no edit.

**From the real code of TADY (30 December 2026)** (it wins over the lines above; contract section 17):

- **`budget.get` from the real `summary`** (contract section 17, 4): null only while no fee is set. `feeBp` is the fee of an order made now, and `feeMinor` goes with the **wanted** budget: what was agreed can be lower. `nextChargeMinor` is without tax and the most it can be: the answer calls it neither a total nor a fixed amount, `notKnown` names `tax`. `nextChargeOn` null: no renewal.
- `budget.set` and `start` pass on `terms_changed` with the new fee (contract section 14); the caller gets the fee and the version to accept in the same answer, so that the person sees it before a second call.
- The export for the filler of the port (chain E): `chargeRefusal`, `acceptedTermsOf` and `termsVersion` are among the exports, so that it can compare the fee under its own lock.

## Done when

- the fee changed between `budget.quote` and `budget.set`, and between the terms shown and `start`: nothing charged, the answer has the new fee and version, and the call with them goes through; the agreed fee lower than the present one: `budget.get` does not call the present one agreed
- `results` and `adsReport` for the same tenant and days give the same rows, fees and totals, also with an unknown fee and an unread day
- `status.accounts[].protection` comes from `protectionOf`; one case for each of its answers
- each member of TADSS25a's forms is filled from real rows on a simulated tenant in five states: nothing yet, running, stopped by staff,
  not paid, one account never read; nothing unknown is 0; the payment address: an admin sees it, twice in a row, a holder of the grant who is no admin, a removed
  admin, another tenant's admin and a support sign-in do not; `accountId` of every listed account works in `accounts.disconnect`
- **a customer can always stop**: `running`, `stop` and `disconnect` at each stage, with and without `readonly_features`, and in a plan without the keys while ads run: the state is read, the stop is made, the pause leaves and is
  read back; a tenant that never advertised:
  no row, no event; `LOCK_EXEMPT_FEATURES` holds no key of advertising
- two needs without a platform stand last; `start` with newer terms as admin, as a holder who is no admin, with a version that is
  not the current one
- `procedures.test.ts`: each procedure, each error of the table
- `part-41.test.ts`: without the grant, as a holder who is no admin, at each billing stage
- `pnpm kpi:k2 --gate` and `pnpm kpi:k1 --gate` pass
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/procedures.test.ts
  packages/server/test/advertising/exports.test.ts packages/permissions/test/matrix/part-41.test.ts` passes, and so do the other
  commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS25c` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Screens (TADU1; nothing goes into `autobuild/UI_DEFERRED.md`).

## Review

By an agent that did not see the work, on Fable at high effort. Permissions: call each procedure as everybody who may not. A reviewer
does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the tenant procedures (permissions), accepting newer terms among them, `stop` and `disconnect` without the feature. The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS25c | second look at the tenant procedures (permissions), accepting newer terms among them, `stop` and `disconnect` without the feature (independent review done on Opus at high) | `git log --oneline --grep '^TADSS25c'` |
```
