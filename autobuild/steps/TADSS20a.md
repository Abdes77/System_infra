# TADSS20a · When the guard refuses; the daily upkeep

- Mark: needs TADK and TADH. Exactly: `largestBudget` with `endDay`, `worstCase` of `@erp/ads`. Read what TADSS01 wrote in
  docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1119, Q41.1136, Q41.1157. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1119 Q41.1136
  Q41.1157`

## Outcome

After a refusal of its own changes the runner takes the next safe step by itself, and shows every other refusal without touching it.
Once a day the exact exposure is written, old rows go and lost routes are given back.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/ads/src/budget.ts (comments)
- packages/server/src/advertising/changes/{claim,write,journal}.ts

## Owns

- packages/server/src/advertising/changes/refused.ts, core/upkeep.ts
- packages/server/test/advertising/changes/refused.test.ts
- packages/server/test/advertising/upkeep.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `afterRefusal(db, actor, changeId, now)` for basis `runner` and `policy`: the table of Q41.1157 as data. `largestBudget(input,
  accountId, objectId, endDay?)`: with the wanted end day, so that both changes fit on one day; 0 or below the platform's smallest
  budget: a pause.
- One follow-up per refused change; its basis from `runnerBasis` with the id of the refused change as `cause`, at most 4 `set_budget` and 4 `set_end_day` for one object and day, then the pause (contract section 12), so a loop ends
  the same day.
- `month_turn` is no refusal: nothing is lowered for it, nobody is paused because a month turns.
- A nearer end day refused at Google: the end day stays, the pause of TADSS20b does the work.
- Basis `plan` and `staff`: only shown.
- `dailyUpkeep(db, actor, now)`, called by TADSS20b's job: with the row lock on `ads_settings` held, the exact exposure (`exact:
  true`); then `clearOld` (TADSS22a) and `tidyRoutes` (TADSS11a), each in transactions of its own. For every account in its `lost`
  (open here, its route with another tenant): `adsAlarm` (TADSS05d) with the code `wrong_account`, and nothing is changed.
- `no_figures` of an account that was never read, and `unknown_budget`, are waits (TADSS15c), no refusals: nothing is lowered for
  them.
- LinkedIn refuses a lower budget with `FIELD_VALUE_TOO_LOW` or `CONDITIONAL_VALUE_TOO_LOW`: the campaign is paused, one line in the
  table (`autobuild/steps/TADS-part-a.md`, C, Q41.1590, 4).
- A lowering that is answered or held back for `feature_off`, or for the stage, becomes a pause, at once (contract section 8).

**From the finished steps (23 December 2026, chain C):**

- When `ads_exposure_put` with `exact` answers `false` (the exact number does not fit under the ceiling), the lower old number stays: `dailyUpkeep` raises the alarm `exposure` then, else a number that is too low stays unseen (review of TADSS05b). `true` from an `exact` call is no leave to spend. Test both.
- `clearOld` trusts its `now` (review of TADSS22a): give it a time that `notAfter` of `core/clock.ts` held against the database's clock; a month ahead would count spending twice and free the keys of changes early. Test it.
- Every statement over many rows gets a case in test/advertising/linear.test.ts. It joins nothing row by row: what it needs is read into an array or a hashed "in". (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- After a tenant or staff lower a limit the runner tries the cut first and pauses when it is refused (TADK, point 19): over a limit
  `largestBudget` can be 0 and every cut be refused, a pause never is.
- While the accounts stand in two months `largestBudget` is not asked and nothing is lowered or paused because of `total_cap` (15).
- The exact exposure is `exposureCents` of TADSS15c, the platform's fee in it.
- **Every pause here goes through `pauseCampaign`** with the basis `safety` (contract section 12): with the basis `runner` it would become `paused_by` `plan`, and nobody would start the campaign again after the payment.
- "Lower" is `guard.effect` (section 13).
- `advertising.end-days` calls `dailyUpkeep` in every billing stage and without the key (contract section 8).

## Done when

- a cut, undone by a person, and needed again on the same day: a second cut; no money, paid, going on, refunded, all on one day: paused twice, `paused_by` `safety` both times; and: a limit lowered below what was spent, with an end day moved this month at Google: one pause, no loop
- a lower budget without the feature: a pause leaves instead
- the two codes of LinkedIn
- each row of the table on a simulated platform, and that the worst case after it is lower than before
- a refusal that repeats for 30 days makes at most one change a day
- basis `plan`, `staff`: nothing written
- exposure written while a claim raises it, in both orders; cleaning keeps changes in flight; a lost route is freed, one with a
  wrong account id put right, one claimed again stays; an open account whose route another tenant holds raises one alarm
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/refused.test.ts
  packages/server/test/advertising/upkeep.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS20a` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- The end days themselves (TADSS20b).

## Review

By an agent that did not see the work, on Fable at high effort. Find a refusal after which more can be spent. A reviewer does not run
the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: what follows a refusal, the exact exposure and the clearing of routes (money path, isolation). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS20a | second look at what follows a refusal, the exact exposure and the clearing of routes (money path, isolation) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS20a'` |
```
