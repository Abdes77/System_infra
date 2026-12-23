# TADSS20b · End days and the account cap

- Mark: needs TADK and TADH. Exactly: `fundedUntil`, `largestMovableDaily`, `largestBudget` of `@erp/ads`; `capAvailable` of a
  binding. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over
  this brief.
- Requirements: Q41.1164, Q41.1180. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1164 Q41.1180`

## Outcome

Every campaign of ours always has an end day the money reaches, moved as rarely as possible, and the hard limit of an account
follows its share.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/steps/TADS-part-a.md, A: `ApplyFacts.account`; D (Q41.1546)
- docs/design/part-41.md lines 256 to 264, 295 to 320
- packages/ads/src/budget.ts; packages/ads/test/kad1/pipeline.ts, "Google's end day"
- packages/server/src/advertising/changes/{refused,write}.ts, core/keep.ts, accounts/routes.ts, limits/{exposure,months}.ts,
  plans/launch.ts

## Owns

- packages/server/src/advertising/plans/end-days.ts, jobs.ts
- packages/server/test/advertising/plans/end-days.test.ts
- packages/server/test/isolation-jobs/advertising-tads.ts: this job

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Job `advertising.end-days`: due (`ads_due`, kind `end_days`) at the **earlier** of the hour after 02:00 of the first account's
  zone on the next day and 23:00 local on the nearest `plan_last_day` of any account that needs the pause below; also when TADSS19d
  makes it due after money arrived. Each run begins with `ads_due_begin`, before it reads anything, and ends with `ads_due_done`
  (TADSS05a: put wakes, begin takes, done moves later); it takes the row lock on `ads_settings` before it reads, and the daily run
  calls `dailyUpkeep` (TADSS20a).
- **When to move** (NOTES section 8, TADK). Everywhere but Google: fewer than 21 days left, to the earlier of `fundedUntil` and 35
  days, never past the plan's last day, only later than now. **At Google, where a move starts the month's allowance anew, only on
  the 1st to 3rd of a month** (35 days from the 1st reach past the 3rd of the next), and on another day only when the end day lies
  before the 4th of the next month. Refused there: `largestBudget` with that end day, then move on the same day; refused again:
  leave it, and the campaign ends by itself.
- **On the plan's last day a campaign whose end day at Google is later is paused** (TADSS18b), in the account's zone, from 23:00 on;
  missed: at once. The day comes from `ads_objects.plan_last_day`, so from the running version.
- A plan's Google budget above `largestMovableDaily({ …, moveBy: 3 })` is reported as a finding of the plan, not changed.
- `set_account_cap` for managed accounts whose binding says `capAvailable`, at most once a day, from 5 % difference on; refused:
  `cap_failed`, nothing else is raised.
- Nothing here raises to make up for a pause.
- The cap is computed from `shareLeft` (TADSS13b), the same function a binding's check before a start sees as
  `facts.account.shareLeftMinor` (Q41.1519). An end day that is null is due: `set_end_day` gives every ad group that is not removed
  its end (Q41.1546, 6).
- **A cap is proposed only from a reading of level `account` that is at most 60 minutes old** (TADF2): older or incomplete:
  `figures` is made due now, and the cap is proposed by the run after it (`end_days` made due by the completed reading), not from
  the old amount.
- While a `set_account_cap` of the account is in flight or half done (`isCapUnderWay`, TADSS15a), no second one is proposed: it is
  brought to its end first.
- **Registered with the feature `core`** (contract section 8): `runJob` skips a job whose feature is not in the plan. The cleaning,
  the tidying of routes and the exact exposure run at every stage; end days and the cap only with `advertising.core`.

**From the finished steps (23 December 2026, chain C):**

- **Two runs of the same tenant and kind never overlap** (review of TADSS05a): `woken` is one mark per tenant and kind, so an overlap can lose a wake-up. Key the job by tenant and kind, end the run well inside its own limits, and test that a second run beside a first does nothing.

## Done when

- the cap: a reading of 59 and of 61 minutes; a reading that fails; a second proposal while the first is `unknown`
- an ad set without an end, added by a person to a campaign of ours, gets one
- 40 simulated days at Google with a full, a movable and a small budget: how often and when it moved (for the movable one at most
  once a month, always on the 1st to 3rd) and that no day ran without an end
- Meta, Microsoft, TikTok, LinkedIn: one change per campaign, looped over ad groups
- the pause on the last day of two accounts in Kiritimati and Pago Pago: each from 23:00 of its own day, also when the job missed
  it; a version saved and not launched changes nothing
- no funds: pause; funds arrive: moved the same hour, also when they arrive during a run
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/plans/end-days.test.ts` passes, and so do the other
  commands of the plan for this step: `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS20b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS20b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Policies and slow start (TADP).

## Review

By an agent that did not see the work, on Opus at high effort. Switch the job off for 40 days in the simulator: what is spent? A
reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS20b | second look at end days and the account cap (money path) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS20b'` |
```
