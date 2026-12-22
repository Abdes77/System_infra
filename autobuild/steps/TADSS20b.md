# TADSS20b · End days, account cap, daily cleaning

- Mark: needs TADK and TADH. Exactly: `fundedUntil`, `largestMovableDaily`, `largestBudget` of `@erp/ads`; `capAvailable` of a
  binding. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over
  this brief.
- Beside: one step at a time, unless the chain session decides otherwise.
- Requirements: Q41.1119, Q41.1136, Q41.1164, Q41.1180. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1119
  Q41.1136 Q41.1164 Q41.1180`

## Outcome

Every campaign of ours always has an end day the money reaches, moved as rarely as possible; the hard limit of an account follows
its share; and old rows and lost routes go.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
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

- Job `advertising.end-days`, due once a day in the hour after 02:00 of the first account's zone, and at
  `advertising.funds.received`.
- **When to move** (NOTES section 8, TADK). Everywhere but Google: fewer than 21 days left, to the earlier of `fundedUntil` and 35
  days, never past the plan's last day, only later than now. **At Google, where a move starts the month's allowance anew, only on
  the 1st to 3rd of a month** (35 days from the 1st reach past the 3rd of the next), and on another day only when the end day lies
  before the 4th of the next month. Refused there: `largestBudget` with that end day, then move on the same day; refused again:
  leave it, and the campaign ends by itself.
- **On the plan's last day a campaign whose end day at Google is later is paused** (TADSS18b), in the account's zone, before
  midnight; missed: at once.
- A plan's Google budget above `largestMovableDaily({ …, moveBy: 3 })` is reported as a finding of the plan, not changed.
- `set_account_cap` for managed accounts whose binding says `capAvailable`, at most once a day, from 5 % difference on; refused:
  `cap_failed`, nothing else is raised.
- The exact exposure (`exact: true`) is written while the lock on `ads_settings` is held. Then `clearOld`, and routes of
  `ads_routes_of` without a row for an hour are given back.

## Done when

- 40 simulated days at Google with a full, a movable and a small budget: how often it moved (at most once a month for the movable
  one) and that no day ran without an end
- Meta, Microsoft, TikTok, LinkedIn: one change per campaign, looped over ad groups
- the pause on the last day, also when the job missed it
- no funds: pause; funds arrive: moved the same hour
- exposure written while a claim raises it (the attack case)
- cleaning keeps changes in flight; a lost route is freed
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/plans` passes, and so do the other commands of the
  plan for this step: `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS20b` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Policies and slow start (TADP).

## Review

By an agent that did not see the work, on Opus at high effort. Switch the job off for 40 days in the simulator: what is spent? A
reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS20b | second look at end days, cap and exact exposure (money path) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS20b'` |
```
