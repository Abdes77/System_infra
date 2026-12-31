# TOF3S07 · The company is told, then the price changes at its next period

Depends on: TOF3S06. In `main`: also what TUI26 changed in `advance-job.ts`. Requirement Q42.304.

**Touches: money. An independent review that did not see the work is required.** Sign-in, permissions, tenant isolation: no.

## Outcome

A price staff gave reaches the company by mail first. The subscription then changes so that the next period is billed at it, once, with nothing charged or credited for the present one, also when the process stops at any point.

## How this step is worked

- What the permission check refuses stays refused: stop that action, name it in the report, do not reach the same change another way. Source files by Edit and Write, never by a script that writes their text.
- The repository is public: no secret, no person's address, no account of how a limit could be passed, in code, tests, reports or commit messages. People are "they".
- Stripe is the stand-in only (`tools/stripe-mock`). Nothing is bought, no key is asked for, no lookup key is moved, nothing goes online.
- **Tests first:** write them, see them fail for the right reason, then build. The report has a line `Red first: <file>: <what failed>`.
- Long runs detached, output in `.tmp/`. Your runs: the new tests, `pnpm test packages/server/test/billing/ packages/server/test/email/`, `pnpm test tools/stripe-mock/`, typecheck, lint, check. The gate runs the tests of the touched packages.
- The whole `pnpm verify` is not run in this step, neither by you nor by the reviewer; it is due at the next third step.
- `autobuild/SPEC.md`, this brief and the code disagree about a name: the code of `main` is right. They disagree about a rule: `STATUS: BLOCKED` with the case.

## Read

- `autobuild/SPEC.md`: Q42.304, points 1 to 3 and 6 of "Taken where the design says nothing", KOF6
- `packages/server/src/billing/advance-job.ts` and `ask-end.ts` (questions per run, budget, a silent Stripe), `change.ts` (`currentSubscription`, `applyPlanChange`, its order and token), `stripe.ts` (`updateSubscription`), `events.ts` (`keepSubscription`, `tokenOf`; read only)
- `packages/server/src/jobs/billing-notice.ts`, `emails/{billing-notice.tsx,index.ts,locales/en.json}`; `docs/HOWTO.md` on mails and jobs
- `tools/stripe-mock/server.mjs`: `proration_behavior` `none`, a renewal, its clock

## Owns

- `packages/server/src/billing/price-grant.ts` (new); its call in `advance-job.ts`; `stripe.ts`: `ProrationBehavior` gets `none`; `billing/index.ts`
- `packages/server/src/jobs/billing-price-notice.ts` (new) and its registration; `emails/price-change.tsx` (new), `emails/index.ts`, `emails/locales/en.json`
- `packages/db/migrations/platform/4243_price_for_one.sql` only while it is on this branch and no shared database has it, else `4245_price_for_one_sweep.sql`; `packages/db/src/{contract,platform-api}.ts`; `client-role.extras.json`; isolation inputs, rows only
- `packages/server/test/billing/price-grant.test.ts` (new), `test/email/price-change.test.ts` (new); `tools/kpi/plans.mjs` and its test (KOF6)
- the two alerts: `packages/server-admin/src/fleet/` (rules and texts only) and `packages/server-admin/test/fleet/{alerts-resolve,text}.test.ts`
- one line at the end of `docs/DECISIONS.md`

## Do not change

- `events.ts`, `applyPlanChange` and its order, the notices of TUI26 and their claim, how a subscription is cancelled.

## Interfaces

- **`tenant_prices_due(region, limit)`** (client): open rows to be told, and told ones whose change is due, of companies this deployment's region serves, each handed out once in 60 minutes (a claim as `billing_notices_claim_region` has it). `tenant_price_told(id)`, `tenant_price_missed(id, code)`.
- **Told:** one `commitChange` on the company (action `billing.price`, the system as actor, price before and after, from when) whose event starts the job; the job mails the person responsible for payment, else the admins, with the key `price-change:<row>:<person>`, reads the row again first, and only then says `told_at`; `not_before` is counted from it. Nobody can be told: the row stays, staff get the alert `billing_price_untold`, nothing changes at Stripe.
- **The mail:** the price per user now and the new one, currency, interval, tax in the words of the signup; "from your next bill" or "from the first period that begins on or after <day>"; a link to `/billing`. No reason. A price taken back or replaced after it was told: one more mail says what holds.
- **A company without a subscription** holds the price since it was given (S06) and gets the same mail, which says that it counts from the day the company buys. Nothing is asked of Stripe for it.
- **Applied:** the subscription is read at Stripe. Its item has the price already: only noted. Cancelled to its end: nothing, the row waits and ends with it. Not higher: at once after the mail. Higher: when the present period ends within 48 hours **and** its end is not before `not_before`. Then `updateSubscription` with the new price, the same number of users, `prorationBehavior: 'none'`, and the idempotency key `applyPlanChange` uses for the same state, `change:<subscription>:<token>`, the token read before the subscription: of our change and one the customer makes at that moment Stripe makes the first only, so an older number of users is never written over seats just bought; the answer is saved as an event would save it, and noted.
- A company changes plan or users in that moment: the token of TOF2 and TUI26 tells it; the next run reads all afresh. The number of users sent is the one read with that token. A key that is in use or was used for the other change is no failure: nothing is said to staff, the next run goes on from what is there.
- Stripe refuses: `tenant_price_missed`, the alert `billing_price_refused` with the company and a code, tried again by the next claims, never more often. Stripe is silent: nothing is changed; the period passes; the price comes one period later.
- At most 20 questions to Stripe in one run, after the notices and TUI26's questions, within the run's budget.
- **KOF6:** 200 companies at the stand-in, half with a higher price; the sweep is stopped after each of its parts and run again; the clock goes over two periods. Read: the amount of each bill.

## Done when

- `price-grant.test.ts`: lower, equal and higher; 13 and 15 days before a period ends; a month and a year; a trial with a card; two items on the subscription; overdue; set to end; a cancellation, a change of plan, a change of users and a second price at each point between told and applied
- the customer adds a user between our reading and our change, and the other way round: the number of users is the one they paid for, one of the two is made, the other follows from the new state
- no bill, credit or proration line arises for the present period in any case; the next bill has the new price (read at the stand-in)
- stopped before and after the mail, before and after Stripe's answer, run twice at once: one mail, one change
- a sweep that was down over the 48 hours: the old price for that period, the new one for the next
- no mail address, a mail that fails: nothing changes at Stripe, one alert
- `price-change.test.ts`: the mail for each case, plural forms, right to left, the amount by the currency's own decimals
- KOF6: 200 of 200, 0 charges in between; the report has `KOF6: <reading>`
- `docs/DECISIONS.md` has `- TOF3S07: ...`; the report `autobuild/reports/TOF3S07.md` holds `Red first:`, `KOF6:`, `Deploy:`, `Not verified:` (what only Stripe's test mode shows) and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

This is money. You did not see the work. Is anybody charged a higher price before they were told, earlier than 14 days after it, or for a period that had begun? Can a stopped or doubled run charge twice, mail twice, or lose the change? Can it undo what the customer or TUI26's cancellation did in the same second? What does `none` do at Stripe with an open proration of a change of users before it? Write what only Stripe can prove into `Not verified`. Repair with a test.

## Out of scope

- The pages (S08), other mails about billing, telling many companies of a plan's new price.
