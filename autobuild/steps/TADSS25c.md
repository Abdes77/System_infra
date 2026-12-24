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
- packages/server/src/advertising/index.ts, core/needs.ts
- packages/server/test/advertising/procedures.test.ts, exports.test.ts
- packages/permissions/test/matrix/part-41.test.ts; packages/server/test/isolation-inputs/advertising-tads.ts;
  packages/server/test/billing-stage/matrix.test.ts (rows)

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
- A provider of customers that is not believed because it named a foreign id shows `customers` 0 today, and unknown is not 0: give the answer of `results` a way to say it (a nullable value or a member beside it), with a test.
- DaysNotKeptError becomes an error of the input with the code DAYS_NOT_KEPT and its firstKept, a day and no text. feeMinor, feePercent and termsVersion of budget.get are null while no fee is known, never 0. (Review of TADSS00.)
- Owns also packages/api-contract/src/schemas/advertising.ts and report/report.ts: (a) ceilingMinor becomes ceiling: { amountMinor (0 or more), currency }, in the budget's currency, without a budget in the ceiling's own; (b) results gets customersKnown: boolean, true when gives of outcomesOf holds customers; (c) a row gets known: boolean, false when no figure was read for it (Line.read), and is then shown without an amount. Before any screen uses them. (Review of TADSS00.)

## Done when

- `stop` and `disconnect` at each stage, with `readonly_features`, and in a plan without the keys; a tenant that never advertised:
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
  --step TADSS25c` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS25c` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Screens (one line each for `autobuild/UI_DEFERRED.md` in the report).

## Review

By an agent that did not see the work, on Opus at high effort. Permissions: call each procedure as everybody who may not. A reviewer
does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS25c | second look at the tenant procedures (permissions), accepting newer terms among them, `stop` and `disconnect` without the feature (independent review done on Opus at high) | `git log --oneline --grep '^TADSS25c'` |
```
