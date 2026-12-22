# TADSS19d · The tenant's switch

- Mark: needs TADK and TADH. Exactly: the feature key `advertising.core`; `fundsPort()` filled by TADY only when merged. Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Beside: one step at a time, unless the chain session decides otherwise.
- Requirements: Q41.1140. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1140`

## Outcome

A tenant goes from `off` to `on` and back, with terms, budget and money in order, and a second click changes nothing.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/core/terms.ts, limits/budget.ts, changes/stop.ts
- packages/server/src/tenant-admins.ts; packages/server/src/billing/ (the stage: `billing_stage` of `platformApi()`)

## Owns

- packages/server/src/advertising/core/state.ts
- packages/server/test/advertising/state.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `startAdvertising(db, actor, { termsVersion, only?, now })`, `stopAdvertising(db, actor, { refundNow?, now })`, `settleState(db,
  …)`: the table `off → starting → on → stopping → off` as data; every other move throws.
- `start` checks in this order: stop by staff, admin (`tenantAdmins`), stage `ok` or `past_due`, terms version, `termsReady()`, a
  wanted budget. Terms and audit row in one transaction, then `settleBudget`, then the event `advertising.started { only }`.
- `starting` becomes `on` when the budget is in force; `stopping` becomes `off` when no campaign of ours may be active and nothing
  is in flight.
- `stop` answers at once with the number of campaigns to pause; `refundNow` needs an admin and goes to the port after the stop is
  committed.
- No name of a person in the event; the audit row has the version and the user id.

## Done when

- every pair of states and moves
- start twice at once, start during `stopping`, stop during `starting`
- a member who is no admin, an admin removed a second ago, staff: attack cases of group `people`
- production without `ADVERTISING_TERMS_READY`: `terms_not_ready`
- the funds arrive after a stop: nothing starts
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/state.test.ts` passes, and so do the other commands
  of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS19d` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Procedures (TADSS25c), unpaid and closed tenants (TADSS24b).

## Review

By an agent that did not see the work, on Opus at high effort. Start without the right, without the money, or twice. A reviewer does
not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS19d | second look at starting and stopping a tenant (money, who may) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS19d'` |
```
