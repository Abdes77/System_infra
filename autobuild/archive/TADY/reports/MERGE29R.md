# MERGE29R: repairs after the independent money review (30 December 2026)

The findings are in `autobuild/reports/MERGE29.review.md`. Repaired: 1, 2, 3, 4, 5 and 7, one commit each. Finding 6 and the notes stay as they were, as ordered. No hosted database, no real Stripe, no real mail was used.

## What a reviewer should look at first

1. `packages/server/src/advertising/funds/closing.ts` and `runCloseout` in `job.ts`: what ends collection in a closed workspace, and what the job may do there.
2. Migration `4173_ads_funds_alarms.sql`: it replaces main's function `platform_api.ads_alarm_note` and widens two checks of `platform.ads_alarms`.
3. `lastDayOfStop` in `spend.ts`: TADS must now book every managed account up to that day.

## Finding 1 (high): the money of a closed workspace goes back by itself (`0f8dfd5b2c`)

- Repair: `advertising.funds-closeout` is `account: 'settles'`. In a closed workspace its first run ends collection as a stop with `refundNow` does (`closing.ts`: by the system, audited as `advertising.funds.closed_ended`, once), unpaid charges become void, and the runs from 7 days later pay back what is left. It never tries or renews there. Without the key, restricted or shut: as before.
- Test: `packages/server/test/advertising/funds/closed.test.ts`, 21 cases through the real schedule, queue and job runner, with (a) to (e) of the brief, the deletion that begins meanwhile, staff at the same moment, and a workspace opened again. On the old code 17 of the 21 failed, seen. `test/jobs/accounts.test.ts` names the job with its reason; a case for `funds.refund` in `packages/server-admin/test/advertising/funds.test.ts`.
- `job.test.ts` said that both jobs are `records`; it now says `records` and `settles`, since the requirement changed.
- Decisions: a workspace stopped before the closing keeps the day of that stop (7 or 30 days); money that arrives after the end moves the rest to 30 days after it, the rule of every stop.

## Finding 2: main's tests (`a3921a4ed3`)

- `ads-connectors.test.ts` names the ninth key, `advertising.funds`. Migration 4106 writes no staff permission; `staff-roles.test.ts` is the version of 4117a99956; `tools/seed/platform.test.ts` is unchanged. Main's sentence on the subscriptions stands in the deletion text again, word for word, and ours beside it; `overview-refusals.test.tsx` is unchanged.
- That these tests failed before is known from the full verify of MERGE29; I did not run them again on the old code. New: 4106 run again writes no permission (`ads-funds-tables.test.ts`).

## Finding 3: every alarm reaches a person (`826a945eb1`)

- Repair: `startFundsPort` (client app, staff app, worker) registers `tellStaff` (`funds/tell-staff.ts`). It logs the ids, counts the code for the tenant in main's `platform.ads_alarms`, and sends an error report, at most one in 10 minutes for a tenant and a code. It never throws. The fleet rules `ads_funds_alarm` and `ads_funds_stranger` (an invoice that leads to no tenant) in `fleet/funds-rules.ts` make one critical alert and one mail of it.
- `funds.get` answers `alarms`, the standing ones; the page of a tenant's money shows them first, under "Needs a person", with a text for each code. The runbook has a part "Alarms of prepaid advertising money" with each of the six codes.
- No new table; additive migration 4173.
- Tests: `tell-staff.test.ts`, `funds-rules.test.ts`, cases in `ads-pace.test.ts`, `tenant.test.tsx`, both `funds`/`staff` tests. On the old code 11 failed, seen (`funds-rules.test.ts` cannot load there: the rules are new).
- Main's tests of the fleet rules count the two new ones: the list, 14 to 16, and 25 to 27.
- Limits: a second case of the same tenant and code while the alert is open sends no second mail (the text says to look for all). The alert closes by itself after a day or two. A process that dies between the commit and the alarm loses the alert; faults of an invoice still stand on the page.

## Finding 4: a workspace that is not open is never charged (`fc7a0f4ee9`)

- Repair: `isAccountOpen`, the job's function, is in `funds/deps.ts`. `attemptCharge` asks it outside the lock, only for a charge it would try. `setBudget` throws `FundsError('account_not_open')`. The job and `setBudget` have asked and say so, so nobody asks twice.
- Tests: `attempt.test.ts` (restricted, shut, closed, and the number of questions), `set-budget.test.ts`. On the old code 5 failed, seen.
- A customer can still pay an open invoice on Stripe's page by hand; that is booked.

## Finding 5: the day of the stop in every zone (`be7f653ee6`)

- Repair: `spendOpen` waits until each account is booked to `lastDayOfStop`, the UTC day 14 hours after the stop.
- Test: `spend-open.test.ts`, stops seen from Tokyo, Kiritimati, Los Angeles and UTC-12. On the old code 5 failed, seen: those ahead of UTC on the behaviour, those behind only because `lastDayOfStop` was not there (the old code waited long enough for them).
- Nine cases in `stop`, `staff`, `deletion` and `closeout.test.ts` booked only to the UTC day of a stop at 12:00 UTC. They now book the last day too; their amounts and refusals are unchanged.
- **For TADS:** it must book every managed account, 0 included, to `lastDayOfStop`: one day more than the contract said, when the stop is after 10:00 UTC. If it does not, the refund waits up to 35 days. The contract (section 13) says so.

## Finding 7: pressed again, booked once (`344711d7f3`)

- Repair: `ConfirmAction` (`apps/admin/src/routes/money/actions.tsx`) makes one request id when it opens and hands it to every press; a correction and a payment back send it as `x-request-id` (`apps/admin/src/api.ts`). After a lost answer the dialog of a correction now stays open with its fields locked, since the same id with another amount would book nothing and look like a success. Closing it says on the page, as before, that it may have been booked.
- Tests: `tenant.test.tsx` (answer lost, pressed again, booked once; a refusal after it; a payment back), `apps/admin/test/request-id.test.tsx` (the header is really sent), and the staff procedure taking everything out twice with one id. On the old code 8 failed, seen.
- Two cases of `tenant.test.tsx` said that the dialog closes after a lost answer; that decision of TADYS13c is replaced in `docs/DECISIONS.md`.

## Results

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0 at `344711d7f3`. After it only this report and one line of `autobuild/steps/TADYS17.md` changed.
- `pnpm test` of `packages/server/test/{advertising,jobs,billing,isolation}`, `ads-connectors.test.ts`, `packages/jobs/test` and `tools/kpi/test/ads-funds.test.ts`: 10,382 passed, 3 skipped, **1 failed**, exit 1.
- `pnpm test` of `packages/server-admin/test/{advertising,lifecycle,export-delete,revenue,fleet,staff-roles*}`, `restore/advertising-money.test.ts`, `packages/db/test/platform`, `ads-funds-tables.test.ts`, `ads-pace.test.ts`, `tools/seed`, `apps/admin`, `packages/api-contract-admin`, `packages/i18n`: 2,583 passed, exit 0.
- The failure: `packages/server/test/billing/ended-debt.test.ts`, "goes the whole way", main's file, unchanged here. It got no mail where it expects one `payment_failed` notice. Alone it passed 3 times of 3 (7 cases), and the whole folder `billing` with the two tests of finding 4 that put tenants in arrears passed twice (760). Suspected, not proven: `test/isolation`, which ran beside it, also calls `billing_notices_claim`, which claims the due notices of the whole installation. If it fails again in the full verify, look there first.

## Not verified

- No full `pnpm verify` (the orchestrator runs it), no browser suite, no KPI run of KAD15 or KAD16 (`tools/kpi/test/ads-funds.test.ts` ran). The number of calls of the job is unchanged by construction: it asked before and passes the answer on.
- No real alert mail, error report or refund at Stripe.
- The staff page was not looked at in a browser.

## Local databases

- 4106 changed after it had been applied, so databases that hold the old one refuse `db:migrate`. `erp_test` was dropped and built again. `erp_multi_platform`, `erp_multi_a`, `erp_multi_b`, `erp_moved_platform` and `erp_moved_tenant` were renamed to `old4106_<name>` and made anew; the copies are still there and can be dropped.
- `erp_dev` and `erp_rehearsal` still hold the old 4106 and must be built again before their next migration. `erp_e2e` is made anew by its own tool.
