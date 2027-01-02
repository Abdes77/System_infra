# TOF3S06 · independent review

The reviewer did not see the work. Read: the brief, Q42.304 and Q42.303, `docs/design/part-42.md` 3.1, 3.2, 8 and 10, the commit of the step and the merge with TOF1S09b, the migrations 4220, 4240, 4242, 4245, 4203 and 4248, `billing/{prices,events,change,checkout,take-offer}.ts`, `procedures/{billing,tenant-price,overrides,reopen}.ts`, the tests, the documents, then the report.

## Verdict

**Accepted with the repairs below, made in place. Two must-findings (1 and 2a), so a second look at them is needed.** No way was found for a company to get another company's price, or one of another plan, currency, interval or mode, and nobody is charged an amount their payment page did not say. What was wrong is what happens when a company leaves its plan without buying another one, which the join with TOF1S09b made an ordinary case.

## Findings

| # | Weight | Problem | Change, or why left |
| --- | --- | --- | --- |
| 1 | must | "A change of plan ends it" (Q42.304) held only after a purchase, when a price was noted. An offer of another plan (`billing.takeOffer`) or staff (`overrides.setPlan`) change the plan without one. The row stayed open, came back with the old plan, and a company that bought that plan again at the 9.00 it was shown had a price of 12.00 given for its new subscription, due for a later period. | A trigger of 4245 on `platform.tenants` ends the open row in the transaction that changes the plan, whoever does it. The note no longer looks at the plan. Tests red before: 4 in `price-for-one`, 4 in `given-price` (through `billing.takeOffer` and the stand-in), 1 in `price`. |
| 2 | should | An open price could not be taken back from a company that pays a price at Stripe which is no line of ours (`held.id` is null, so there was nothing to name), nor from one whose own price is archived at Stripe (`price_differs`, although nothing is sold). It could only be replaced, and S07 would put it on the subscription. | The price held can always be named: whether it can be sold is not asked then, and `priceId` null names one that is no line of ours. Two tests, red before. Contract comment, RUNBOOK, the brief of S08. |
| 2a | must (tests) | The second right of `give` was asked for after the runs that the report names: three tests of the permission gate (`gate.test.ts` twice, `coverage.test.ts` once) were red on the commit, because they say that whoever holds the right a procedure names is not refused. | The procedures that always need a second right stand in one list of the tests (`test/gate/second-right.ts`, one row). The three tests now ask for more: the first right alone is refused, both are let through, and `support` is refused. Nothing of the gate, the roles or the rights changed. |
| 3 | should (test) | Two changes of a condition stayed green: a note while two subscriptions run beside each other, and two calls of `give` on one version for a company that pays (the price held does not change by the first, as it does for a trial). | A case for each, red under that change. The code was right. |
| 4 | small (docs) | RUNBOOK, "Change the price of a plan", still said that moving a company to another price is not built. ARCHITECTURE said that the note ends a row by the plan. | Corrected. |
| 5 | small | A staff server from before this step cannot delete a company that has such a row: the table has no cascade, as its neighbours have none. | Left, as the other tables are; said under `Deploy:` of the report. |
| 6 | small | When staff change the plan, the log says so but not that a price given ended with it. The row says it, and `past` shows it. | Left: `overrides.ts` is not this step's. |
| 7 | small | The price given goes before the own price of an offer of the same plan, also when that one is lower. | Left: Q42.304 says so. Shown and charged are the same, which two tests now hold. S08 could say it to staff. |

One expectation of two existing tests is another one now, by finding 1: "only on the plan and in the mode of the line given" expected the price to come back with the plan, and "on another plan an open one counts for nothing, and staff can still end it" expected it to stay open. Both contradicted Q42.304 and section 3.2 of the design ("a company that goes back to a plan it left gets the price of now").

## Answers

1. **Another's price, another plan, currency, interval or mode.** No. The table refuses a line of another plan, an unfinished one and another company's subscription; `give` asks for mode, currency and interval and compares the version under the lock; the price held is read for the present plan and mode only. Every amount in `given-price.test.ts` is compared with what the payment page asks and the next bill has.
2. **Two open rows, or one nobody can end.** Two: no, by a unique index, 20 at once. Nobody can end: finding 2. Races: a run of 25 s with 14 connections on three companies, with plans billed for AI use so that the last lock is taken too, and with giving, changing the plan, saving a subscription and noting it, taking an offer and removing a subscription at once: no deadlock, never two open rows, never one of another plan. Closing and deleting hold the same lock; the tests of `give` cover a purchase, an end and a closing while Stripe is asked. Taking over a price changes the price held, so `give` is `stale`.
3. **One price said, another charged.** Not found after finding 1. Trial, former customer, page opened before, one more user and a subscription that ended are in the tests; a trial with a card and an unpaid subscription were read: the first pays the price on its subscription, the second is shown the one given and, when it pays its debt instead, goes on at its old price with the row given for it.
4. **What the client learns.** A price line, as before. No right on the table or the helpers; no reason, no id, no name in `tenant_held_price`, `billing.status` or `billing.plans`.
5. **The two rights.** Right. Complete in the code and the documents, not in the tests (finding 2a), and complete now: the handler refuses before it reads anything, each right alone gives nothing, `support` reads and may not give, and the contract comment, ARCHITECTURE, RUNBOOK, DECISIONS and the brief of S08 say both. The list in the contract test shows `billing.override` alone, since a procedure names one; the other is held by `price.test.ts`. `tenants.reopen` is built the same way.
6. **The join.** The same plan: the price given stays and is paid, whether or not the offer names one. Another plan: the row ends, and the company is shown and pays the price of that offer, else of that plan. Back on the old plan, by a page opened before or a new one: it pays what that page said and nothing else is due. **4248** is the body of 4203 with one condition changed (compared line by line), the same name, arguments, answer, rights and search path, and the condition is the one `tenant_take_offer` has. With the old condition put back `offer-places.test.ts` is red.
7. **Locks.** The company's row first, then the table, then `tenant_billing`, as 4201, 5990 and `tenant-lock.ts` have it. The trigger comes to the table after the lock of the AI meter, which is the last one; it cannot wait there, because whoever writes a row of the table holds the company's row. That is a condition for S07 and stands in the head of 4245.
8. **The note.** Twice, late, for no subscription that runs, and with a second one beside it: settled by nothing but the present state. For S07:
   - The note names a price and no subscription. With two that run, one of them the one the row was given for and the newer one, a note about the other can still count for it. Before it says that a price is applied S07 should read the subscription itself.
   - A note that fails is only logged. Until the next event of the subscription an open row can have no subscription while one runs; S07 must not take it for a company without one.
   - What was told is taken back when the row passes to a subscription, so the key of the mail has to hold the subscription. `not_before` is to be counted from the price then on the subscription.
   - A row can have passed to a subscription of another currency or interval: it cannot be put on it.
   - The row can end between reading and changing. It is to be read again under the company's lock.
9. **Deleting, restoring, copies.** Deleted with the company and only then; kept by a restore, with its reason; the standby takes its list of tables from the database. In the list of prices of a plan the company counts. An older client server works on the new database. A step back leaves the rows, which then still count, and finding 5.
10. **Tests.** Eight changes of a condition or statement (3 in 4245, 1 in 4248, 4 in the staff server), put back: six red at once, two green, which is finding 3, and red since. No test was weakened by the step and no list hides anything.
11. **Documents.** True after finding 4, in plain words, without an account of how a price or limit could be passed.

## Files changed by the review

- `packages/db/migrations/platform/4245_price_for_one.sql` (in place: no shared database has it), `packages/db/src/contract.ts` (a comment)
- `packages/server-admin/src/procedures/tenant-price.ts`, `packages/api-contract-admin/src/contract.ts`
- `packages/db/test/platform/{price-for-one.test.ts,plan-prices-migrate.slow.test.ts}`, `packages/server/test/billing/given-price.test.ts`, `packages/server/test/offers/next-support.ts` (an offer of the tests can name a price), `packages/server-admin/test/{tenants/price,gate/gate,coverage}.test.ts`, `packages/server-admin/test/gate/second-right.ts` (new)
- `docs/{ARCHITECTURE,RUNBOOK,DECISIONS}.md`, `autobuild/steps/TOF3S08.md` (half a sentence), `autobuild/reports/TOF3S06.md`

4248, roles, permissions and the rules of `priceFor` are unchanged.

## What was run

On the final tree, after the test databases were made anew from the changed migration. After these runs only the line breaks of one function head in `tenant-price.ts`, the gate's tests and reports changed; what they concern was run again.

- `packages/db/test/platform`: 44 files, 917 tests. `plan-prices-migrate.slow.test.ts`, a new database and one that has 59xx already, now with the trigger on `platform.tenants`: 1.
- `packages/api-contract-admin`: 183.
- `packages/server-admin/test/` `tenants`, `plans`, `prices`, `trials`: 23 files, 443. `gate`, `overrides`, `export-delete`, `coverage.test.ts` and `tenants` again: 27 files, 315. `restore` and `lifecycle`: 64 files, 966 passed and 6 skipped; three files could not start, because the database server had no shared memory for their copy, and passed alone (`import-schedules` 1, `inbox-leads` 1, `voice` 4).
- `packages/server/test/` `billing`: 56 files, 1,362. `billing-stage`: 151. `offers`: 90. `isolation`: 96 files, 5,767.
- Typecheck, lint, `pnpm check` and `frozen.mjs`: exit 0.
- Once, and not kept: the run of 25 s of answer 2.

Not verified: Stripe itself (the stand-in only); an older server beside the new database and a step back (read, not run); the switch to a standby with such rows (read); the whole `pnpm verify`.

**A second look is needed,** because of findings 1 and 2a: at the trigger `tenant_prices_plan_left`, at the note without its look at the plan, at `keeps` in `give`, and at the three changed tests of the gate.

## Second look

By a reviewer who saw neither the work nor how the first review was made. Looked at: the four places named above, as they are in the commit of the repairs. **Accepted: no must and no should. One test added, no code changed.**

| # | Weight | Found | Change, or why left |
| --- | --- | --- | --- |
| 1 | small (test) | Staff can move a company to another plan while its subscription goes on; the price it holds is then a line of the plan before. `give` takes the open price back by that line, as it should, but nothing held it: refusing it as `other_plan` left the other tests of the file green. | A case in `price.test.ts`, red under that change. |
| 2 | small | In the same case the next event of the subscription puts the company back on the plan of its price (as before this step), and the price given for the other plan ends with it. Right by Q42.304. | Left. S07 and S08: such a row can end before its period comes. |
| 3 | small | That an open row is always of the present plan rests on every writer of a new row holding the company's row. `give` is the only one and does. | Left: the head of 4245 says it. |

1. **The trigger.** `plan_key` is changed by `tenant_take_offer`, `billing_subscription_save`, `tenant_set_plan` (no caller in the product) and `overrides.setPlan`. The three functions run as the owner; besides the owner only `erp_admin` may write the column, and it has every right the trigger needs (read from the catalog). `erp_client` can write it only through the functions. Tried: staff, owner and client; `insert ... on conflict`; the plan changed and a price of the new plan given in one transaction (it stays open); there and back in one transaction (it is over); the same plan written again (nothing). Restoring and reopening a company do not write the plan; a dump makes its triggers after the rows, and a standby runs none of them and gets the rows of both tables.
2. **The note.** 15 s with 14 connections on two companies, whose plans are billed for AI use: giving, changing the plan as staff and as client, saving subscriptions, noting at once and late. No deadlock, and no open row of a plan the company was not on in 651 looks during the run and one after it. The line of a row and the plan of a line never change, so the look at the plan had nothing left to find.
3. **`keeps`.** A price is written only when it was not held before Stripe was asked, and then every refusal was asked for. Null, an archived price, an unknown one and no id: tried on a trial and on a company that pays, with and without an open price, 20 calls: each refused with its reason, no row changed. While Stripe was being asked: the plan changed, a purchase, a price given by somebody else: `stale`; another price put in use: the archived one is refused as before. With `keeps` always true 22 of the 24 tests are red.
4. **The tests of the gate.** Stricter. Put in and taken out again: the check removed from the handler: 3 red; a wrong path in the list: 3 red; a wrong right: 1 red; a procedure in the list that needs no second right: 1 red. A new procedure with a second right that is not in the list is red too.

Run: `price-for-one`, `price`, `gate`, `coverage` and `given-price`: 8 files, 110 tests, before the change, and 111 after it. Typecheck, lint and `pnpm check`: exit 0. 4245 is unchanged, so the test databases were not made anew.

Not verified: Stripe itself (the stand-in only); a real restore of a dump and a standby (read); the whole `pnpm verify`.
