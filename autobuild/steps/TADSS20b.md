# TADSS20b · End days and the account cap

> **DO NOT BUILD YET** (25 December 2026). The cap rule of contract section 12 (sixth round) is argued, but the runs on its last text are missing (`autobuild/PLAN_REVIEW.md`, "Round six"). The orchestrator takes this line out when both models are at 0 and every planted fault is found.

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
- packages/server/test/advertising/plans/{end-days,cap-day}.test.ts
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
- `set_account_cap` for managed accounts whose binding says `capAvailable`; how often: the replan below. Refused: `cap_failed`, nothing else is raised.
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

**Replan of 25 December 2026** (it wins over the lines above):

- **When a cap, and with which key: contract section 12**, by `nextCaps` and `capFacts` (TADSS13b) and `runnerBasis` (TADSS15b); it differs from "at most once a day" of Q41.1164 (a DECISIONS line). Every run asks the same question;
  while the caps do not fit the job is due every minute, whether a cap is under way, waits or was never sent: `ads_due_done` gets `now` + 1 minute in the transaction that writes the cap. No amount is worked out here: `moreMinor` holds the platform's fee back already (section 11).
- **A cap waits for a reading**: a raise whose reading of level `account` is older than 60 minutes makes `figures` due and is not written; the completed reading asks `nextCaps` again and makes `end_days` due (TADSS22b). A lowering cap does not wait.
- **A running managed campaign without an end day** (a person took it away): its first end day is proposed; the guard refuses it with `no_end_day` at Google, Meta and LinkedIn and allows it at Microsoft and TikTok (tried on the kernel for all
  platforms; TADK's point 14 names Google alone). Refused: `pauseCampaign`, reason `no_end_day`, which never ends by itself, and staff are told. Decided by the guard's answer, never by the platform's name.
- **The pauses here** go through `pauseCampaign` (section 12): for money, cause `funds`; `cap_full` by number 5 (`capPause`: at once, also for a sign, or 12 minutes after the lowering cap was written, sent or not), and **each run also ends it** when a start is allowed again (contract section 12, 3; `endCapFull`, used by TADSS23b); on the plan's last day reason `last_day`, which nobody starts again.
- After a cut that made room for a refused move, the move follows on the same local day once the cut is **confirmed** (3); each move
  reaches every ad group (7). Moves to an earlier day go first (24).
- `defineJob` names `account: 'records'` for `advertising.end-days` (contract section 8; the check `job-account` refuses a job without it).

## Done when

- **`cap-day.test.ts`, a table of named days on the simulated platforms**, through writing, claim, sending and pause; after each event the seven sentences "What must always hold" of contract section 12, every run repeated ten times writes nothing new:
  `paid-again` (paused for lack of money, paid, the second cap of the day is written **and sent** with the same `moreMinor`; also an attack case of your own, group `others-money`); `late-figure`; `refund`; `stop-go`; `stop-before-sending`; `changed-split`; `two-accounts`;
  `counter-grew` (200.00 received, a reading of 59 minutes ago, 30.00 spent since: the platform may bill no more than 170.00); `cap-ends-under-a-stop` and `refund-under-a-stop` (after going on the cap is written, the lowering one first); `full-then-paid` (four lowering caps used, refund 100.00, `cap_full`, paid 100.00: it runs again with no cap written);
  `meta-in-doubt`, `google-in-doubt`, `cap-step-done` (a cap after `cap_before`, a `propose_cap` in doubt, a row back in `ready` whose cap step is done: none is cancelled, the pause is written); `lowering-counts-higher`; `spent-before-lowering` (a split changes, the lowered account had spent all of it unread: no raise into that room before a new reading);
  `old-reading-at-two` (02:00 with a reading of 61 minutes: the 5 % step comes after the reading); `refused-once` (again after 60 minutes); `paid-within-six-hours` (paused by a refund at 10:00, paid at 10:30: it runs again before 11:00); `counter-anew-after-the-cap` (50.00 spent, 100.00 left, limit 150.00, the counter falls to 0.00 before the read after it: the same change sets 100.00, the account is paused, and goes on with its new base an hour later); `counter-anew-other-id` (order A at 60.00 of 80.00, then order B at 0.00 with a limit of 80.00: paused at once, no raise of any account; it goes on when the base is made; **the minutes it stood still are printed**, at most 120); `turn-of-the-month` (950.00 at 23:50 on the 31st, limit 1,150.00, 0.00 on
  the 1st: read within minutes, paused, goes on with 200.00 to spend; no change is refused again and again); `no-limit-there` (an account without a limit where none means endless: no start before the cap is applied and 15 minutes old, then the start leaves); `figures-behind` (1,150.00 received, counter 1,000.00, figures 950.00: the limit is 1,150.00, not 1,200.00); `below-one-unit` (0.40 left at a platform whose least limit is
  1.00: paused at once, no cap is written and no alarm comes every hour); `not-confirmed` (400.00 there, refund, 100.00 to be written, also 23.50 there and 100.00 to be written: nothing leaves, paused in the same run, on again when it fits and is confirmed; the fact gone after writing, after the claim, between two steps, while in doubt); `not-confirmed-counter-anew` (it begins anew meanwhile: paused at the next reading);
  `held-<reason>`, one for each row of the table in contract section 12, each after a refund of 100.00 with campaigns running: the minutes until the last campaign is paused are measured on the set clock: 2 for "at once", 15 for minute 12, 25 when one run dies; `amount-changes` (a refund, then figures every 5 minutes that change the amount: paused 15 minutes after the **first** cap); `lowering-that-raises-now` (a lowering cap waits, money is paid, the counter grows: at the claim it is judged as a raise, against the room beside the other accounts); `pause-not-sent` (sign-in expired: `pause_failed` after the third try, the other account gets none of that money, `exposureCents` counts the account in full until the pause is read back);
  `limit-taken-away` (somebody removes it after our cap of the same day: the same cap is written again and no start leaves before); `doubt-then-grew` (950.00 read, 200.00 more, 1,150.00 left, answer lost, reading 1,100.00: the limit is 1,150.00, not 1,300.00); `older-counter` (counter 300.00, figures 0, 250.00 received: share 250.00, not 0); `anew-unseen` (the counter fell and has grown past the last reading: figures above base + counter: paused, no raise of any account until the base is made); `anew-twice` (it falls again while the first is being settled: nothing runs, the base is exact all the same); `first-cap-counts-anew` (Meta counts anew after the first cap: nothing has run, no pause, no wait); `replaced-in-doubt` (a lowering in doubt that did arrive: no other account is raised into that room until it is read back and 15 minutes old); 100.00 received at 5 %: caps of 95.23, then 4.54, until less than a day's smallest budget is left
- the cap: a reading of 59 and of 61 minutes; a reading that fails; a second proposal while the first is `unknown`
- an ad set without an end, added by a person to a campaign of ours: at TikTok and Microsoft it gets one, at Google, Meta and LinkedIn the campaign is paused, reason `no_end_day`, and does not go on by itself
- 40 simulated days at Google with a full, a movable and a small budget: how often and when it moved (for the movable one at most
  once a month, always on the 1st to 3rd) and that no day ran without an end
- Meta, Microsoft, TikTok, LinkedIn: one change per campaign, looped over ad groups
- the pause on the last day of two accounts in Kiritimati and Pago Pago: each from 23:00 of its own day, also when the job missed
  it; a version saved and not launched changes nothing
- no funds: pause; funds arrive: moved the same hour, also when they arrive during a run
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/plans/end-days.test.ts
  packages/server/test/advertising/plans/cap-day.test.ts` passes, and so do the other
  commands of the plan for this step: `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS20b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Policies and slow start (TADP).

## Review

By an agent that did not see the work, on Fable at high effort. Switch the job off for 40 days in the simulator: what is spent? Then
find a payment after which the account stays shut, and a repeat that raises twice. A reviewer does not run the full `pnpm verify`
(contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: end days and the account cap (money path). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS20b | second look at end days and the account cap (money path) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS20b'` |
```
