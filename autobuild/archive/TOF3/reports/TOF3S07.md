STATUS: DONE

# TOF3S07 · The company is told, then the price changes at its next period

A price staff gave one company is told by mail, and then put on its subscription so that the next period is the first that is billed at it, with nothing charged or credited for the present one.

## What was built

- `4246_price_for_one_sweep.sql`: eight functions for the sweep and its mail, four columns on `platform.tenant_prices` (`claimed_at`, `noted_at`, `sent_at`, `back_told_at`), the trigger that closes the two alerts, and `tenant_price_note` of 4245 replaced. 4245 itself is untouched.
- `billing/price-grant.ts`, the last part of `billing-advance`: reads what is paid at Stripe, has the company told, changes the subscription, notes it.
- `jobs/billing-price-notice.ts` and `emails/price-change.tsx`: the mail, for a price from the next bill, from a later period, for a company that buys later, and for a price that does not come.
- The alerts `billing_price_untold` and `billing_price_refused`, with their words, their part in the RUNBOOK and their lines in its daily query.
- `tools/kpi/plans-grants.{mjs,ts}`: KOF6.
- Documents: `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md` (CF-7), `docs/RUNBOOK.md` (it said that the change is not online yet), `docs/DECISIONS.md`.

Red first: packages/db/test/platform/price-for-one-sweep.test.ts: 32 of 33, `function platform_api.tenant_prices_due(text, integer) does not exist` and the same of the other functions.
Red first: packages/server/test/billing/price-grant.test.ts: 54 of 55 against a sweep that does nothing: `expected 'open' to be 'told'`, `expected [] to have a length of 1`, `expected 1800 to be 2400`. The one that passed asks that nobody is written to about a price taken back before its mail.
Red first: packages/server/test/email/price-change.test.ts: the template was missing; then right to left, where the body of every mail was left to right.

## One function of 4245 was replaced

`platform_api.tenant_price_note`, from its present body: where the price noted is the one given it used to apply the row. It names a price and no subscription, so with two side by side it can speak of the other one. Now the row is looked at by the next sweep, and applied only once its subscription was read at Stripe (`tenant_price_applied`). Three cases of `price-for-one.test.ts`, three of `given-price.test.ts` and one of the isolation suite said "applied by the note"; they now say that the row is that subscription's and is looked at, and the applying has cases of its own. For S08: between a purchase at the price given and the next sweep (10 minutes at most) `open` is still there, with `forSubscription`.

## Where the brief was silent, or this differs from it

- **The functions take the company beside the id of the row,** and the subscription where it matters. Beyond the three of the brief: `tenant_price_get`, `tenant_price_telling`, `tenant_price_back_told`, `tenant_price_may_change`, `tenant_price_applied`.
- **`not_before` is the first midnight (UTC) 14 days or more after the mail,** so that the day in the mail is the one that is charged. To the second it is up to a day more than 14 days.
- **The one place that says "now"** is `tenant_price_may_change`, asked right before Stripe is, by what Stripe says at that moment.
- **The mail of a price that is not higher waits** while the present period ends within 2 hours: "from your next bill" would not be true. A higher price is not put on in the last 5 minutes of a period, in which the next one could begin.
- **Something cheaper on the subscription than the company was told of** (changed by hand at Stripe): not charged, alert, to be given anew.
- **Cancelled to a day of a later period:** that period is billed, so the price comes.
- **Taken back in the same second as it is put on:** the price of before is put back, by this run or the next; where that is higher again the lower one stays, staff hear of it, and nobody writes to the company, which pays what it was told.
- **Since the review** (`TOF3S07.review.md`): a price of 0 on the subscription is never changed (`free_now`), because Stripe charges at once then; a company that was told of a lower price and was still billed at the one of before is an alert for a person (`billed_before`); after an answer 500 of Stripe the next try has another key; a change that was refused leaves the plan of the company alone; both alerts are mailed to staff; an alert about a price that was replaced ends with the newer one.
- **Repeated tries write no second row in the company's log:** the first is done by the job, the later ones by the sweep itself.
- **Feature key:** none of its own. The sweep is guarded as the notices are, the job has `core` as `billing.notice`; nothing is done until staff gave a price.
- **Files beyond "Owns":** `billing/ask-end.ts` (`inTime` and `NoAnswer` exported, nothing else), `billing/stripe.ts` (`updateSubscription` takes how long it waits), `emails/layout.tsx` (the direction reaches the body), `packages/db/src/schema/platform.ts` (the four columns), `docs/{ARCHITECTURE,THREAT_MODEL,RUNBOOK}.md`, and in tests `advance-support.ts` (the narrowed sweep of the other files leaves prices alone), `grant-support.ts`, `email/union.test.ts` (the new caller), `isolation-jobs/billing.ts`, `plan-prices-migrate.slow.test.ts`.

NOT FROM BLOCKS: none. No screen.

KOF6: 200 of 200 companies were told once and billed the right amount in both periods (100 a higher price, of them 39 told less than 14 days before a period ended and billed the old price for that one); 0 charges, credits or prorations in between; the sweep stopped at 15 places for every row. Two readings, the second after the last change of the code.

## Mutations

95 of 95 red, each alone. 51 in the functions of 4246 (made in the test databases, not in the file) on the two files of `packages/db/test/platform`: the days and the 48 hours, what is to be done about a row, that it is handed out once in an hour and under the company's lock, what is told and counted from when, each condition of "now", what applies a row, both alerts, the note, and that a row of another company is none. 44 in `price-grant.ts`, the job and its place in the sweep (made while the tests load them) on `price-grant.test.ts`: the plan, the terms and the end of the subscription, `none`, the number of users, the key, the token, a key that is taken, a refusal, an answer that is an older one, the questions and the time of a run, putting back, the log, and the mail's key, order and alerts. Nine of them passed at first; each got a case. A case written before them, for a price taken back in the second in which the process died, found a fault in this step's own code, which is mended: the price of before is put back also when the key of that state was used, and nobody is told that it holds before it does.

Deploy: `pnpm db:migrate` before the servers. 4246 replaces one function the running servers call, with the same arguments and answers: until the new server runs, a price given to a company stays open and nothing is told or changed. A step back to an older server stops the telling and the changing; what is open stays open, what was told keeps its day, and a price that is on a subscription stays there. The new server needs 4246: without it the last part of the sweep fails, after the notices and the ends are done. Nothing is switched on: the first price staff give is the first use.

Not verified: what only Stripe's test mode shows. That `proration_behavior` `none` leaves a proration of an earlier change of users as it is, and makes none of its own; what Stripe credits, in its flexible billing mode, for a user taken away after a lower price was put on in the middle of a period; that a price archived at Stripe is refused, and with which code; that Stripe answers a used key with `idempotency_error`, and one in use with 409, for a change of a subscription; the event of a renewal, which the stand-in does not send by itself. Two servers on two machines. The mail in a mail program.

Runs (before the review; those on the final tree are in `TOF3S07.review.md`): new are 34 cases in `price-for-one-sweep.test.ts`, 66 in `price-grant.test.ts` and 10 in `price-change.test.ts`; with `price-for-one.test.ts` (32) and `given-price.test.ts` (14) 156 passed. `packages/server/test/billing/` and `email/` 1,669 of 1,670: one case of `advance-notices.test.ts` ended at its limit of 5 seconds. It sweeps over every company of the test database, which held about 6,200 by then (the same case is named in `TOF1S07-join.md`); on a new database the file passes alone, 9 of 9. `tools/stripe-mock/` 230; `packages/db/test/` `platform`, `contract`, `security` and `regions` 2,805; `packages/server-admin/test/` `fleet`, `tenants`, `plans` and `restore` 850; `packages/server/test/isolation` 5,801; `packages/server/test/` `jobs`, `regions`, `auth/emails` and `offers` 271; the KPI tool's `plans*` and `kpi` 53; `plan-prices-migrate.slow.test.ts` (a new database, and one that has 59xx already, end alike) and `advance-notices.slow.test.ts` 4. Typecheck, lint, check and `frozen.mjs` exit 0.

Whole run: GitHub run 53243831312 at `289b6a5557`: every job green but one case of `offer-after-plan.test.ts` that ran over its 5 s (mended since); then the track's closing run (`TOF3S12.md`).

## After the second look

Staff hear that a company was billed more than its mail said (`billing_price_refused`, code `billed_before`, its own key and its own mail, once) whatever becomes of the price after that bill. One rule says it, `billedBefore` in `price-grant.ts`: the period that runs began after the mail told a price "from your next bill" and before the row was over, it is none of a trial, and what is paid on that very subscription is more than the line, in the same currency, interval and tax. What cannot be compared says nothing.

- **Taken back or replaced:** `tenants.price.give` asks the rule in its own transaction, by the subscription it has just read at Stripe, before it ends the row. No question more. The sweep that tells the company of a price taken back asks it again, by what it reads anyway.
- **Cancelled:** a subscription that ends with its period is otherwise left alone. In the first two days of a period that began after such a mail it is looked at, until staff have the alert. Nothing is put on it.
- **Ended by a change of the plan or with its subscription:** the row is handed out once more (todo `billed`), one question to Stripe within the 20, and `back_told_at` says that it was looked at. Also of a subscription that is over, and of a plan that staff changed by hand. Where the company changed its plan itself nothing is said: Stripe gives back the rest of the period at the price it was billed at.
- **Not:** the same amount or less, a higher price, a price nobody had told, a row that was over before that bill, another subscription, users paid for in between, a period of a trial (for an open row too), and what a person closed. Nobody writes to the company, and nothing changes at Stripe. A closed workspace is not swept.
- `tenant_price_get` answers `ended_at`. No new function, no new right; the order of the sweep, the 60 minutes and the 20 questions are as they were.
- One expectation of `price-for-one-sweep.test.ts` changed: a told row that a change of the plan ended was nothing to do, and is `billed` now.

Red first: `tenants/price.test.ts` 3 of 6 new cases, `expected [] to deeply equal [ { ... } ]`; `price-for-one-sweep.test.ts` 6, `expected null to be 'billed'` and `'look'`; `price-grant.test.ts` 8 of 10, among them the trial, `expected [ { ... } ] to deeply equal []`. The others hold limits.

Runs: `packages/db/test/platform` 1,012; `packages/server/test/` `billing` and `email` 1,882, `isolation` 5,885; `packages/server-admin/test/` `fleet` and `tenants` 446; KOF6 200 of 200. After them one more case in `price-grant.test.ts` and one more line in `price-for-one-sweep.test.ts`, run with their files. Typecheck, lint, `pnpm check` and `frozen.mjs`: exit 0.

Mutations: 19, each alone, all red at the end: 14 in `price-grant.ts`, 2 in `tenant-price.ts`, 3 in 4246. Two passed at first (the day of a higher price, "looked at already"); each is held by a test now.

Not verified: Stripe itself, the stand-in only.

## Closing block

```ts
grantPrices(budget, { api, deps, auth? }) -> PricesSwept { handed, asked, changed, failed }   // BillingAdvanceResult.prices
sendPriceNotice(tenantId, PriceNotice, { auth?, platform? }) -> 'mailed' | 'lapsed' | 'none'
noteBilledBefore(api, deps, tenantId, grantId, subscription)   // asks Stripe nothing; also in the transaction of tenants.price.give
job billing.price-notice, event billing.price_notice { grantId, subscriptionId, what: 'new' | 'back', paid, users }
company's log: billing.price { step: 'told' | 'changed' | 'back', grantId, subscriptionId, before, after, from }
platform_api (erp_client, erp_admin)
  tenant_prices_due(region, limit)                          -> tenant, row, todo 'tell' | 'look' | 'back' | 'billed', subscription
  tenant_price_get(tenant, row)
  tenant_price_telling(tenant, row, subscription, amount, currency, interval, tax) -> not_before, or no row
  tenant_price_told(tenant, row, subscription), tenant_price_back_told(tenant, row)
  tenant_price_may_change(tenant, row, subscription, amount, currency, interval, tax, period_end)
    -> yes | wait | untold | unannounced | gone
  tenant_price_applied(tenant, row, subscription), tenant_price_missed(tenant, row, code)
alerts: billing_price_untold (nobody, mail_failed), billing_price_refused (other_terms, other_plan, price_moved,
  other_mode, free_now, billed_before, taken_back_late, or Stripe's code); key <alert>:<row>, of billed_before
  <alert>:billed_before:<row>; params { tenantId, code }
S08 reads toldAt, notBefore and appliedAt of tenants.price.get as before
```
