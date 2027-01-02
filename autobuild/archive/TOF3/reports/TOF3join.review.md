# TOF3join: review of the join of TOF3, main 5a021f0f7d (TWS1) and TOF1S09a

Review of the join alone, by a reviewer who did not see the work; the steps in it were reviewed by themselves. Read: the merges `d7ac3741c1` and `89148360f1`, by line against their parents (what a side added is there, what a side removed stays away), and the files named as solved by hand.

**Verdict: the join is sound.** Nothing of a side is lost. Four texts did not fit the joined state and are repaired; two gaps in the tests are closed. It may not go into `main` yet, for the reasons under "Before main".

## What was judged

1. **Nothing lost.** In every file both sides changed, each added line is in the result, except the lines rewritten in the solved places and three record lines of `docs/DECISIONS.md` (below). No removed line came back.
   **Migrations.** Five orders were run: all files on an empty database, and the files of `19a0e5aa2d`, of main, of TOF3 and of TOF1S09a, each followed by the joined ones. The five schemas are the same, functions, triggers and rights included; only the order of columns in `platform.tenant_billing` differs, and no statement goes by it. `provision_tenant` ends as 4502: the body of 3111 and the look at `platform.site_domains`. An offer without an end gets no end there, and the triggers of 4201 need nothing of the body. `billing_state`, `meter_note` and `offer_get` end as 5998, `workspace_end` as 5999, `trial_offer_resolve` as 4242.
2. **`platform-api.ts`.** `provision_tenant` is two statements of one read committed transaction, the family first: by the pool without limits, by `heldTransaction` with them, in the open transaction with `platformApiIn`. It stands within `changingHosts`, and errors are translated as before. The order of locks of 4201 (signup, hostname, family) holds with the locks of 4500 (hostname, then the tenant).
3. **Websites.** The gate and the addresses in the workspace follow an offer in force, with and without an end, as the workspace does. `null` for the seats is right: both use the features only, and the one limit the gate reads is the cap on database work.
4. **The contract.** See below.

## Findings

| Weight | What | Change |
| --- | --- | --- |
| Medium | `docs/HUMAN_TODO.md` 7.TOF1-3 is to be run before the release, but its query read `trial_offers.offered`, a column that release brings: on a database of main it ended with an error | the query works before and after it; run on both |
| Medium | Two lists of `docs/RUNBOOK.md` (a workspace of a signup without a subscription) would name every company on an offer without an end as one whose payment was lost | both leave these out, and the text says so; run on both databases |
| Low | `trials.ts` and the staff contract said that TOF1S07a and TOF1S09a take the two refusals `not_yet` away. Both are in, the refusals stay | they name TOF1S09ab, as the runbook does |
| Medium (test) | Nothing tried `provision_tenant` with limits of time, a place solved by hand | new case in `packages/db/test/db-limits.test.ts`: the family is locked while it waits for a version, a wait past the limit leaves nothing and no lock, the next call makes the workspace. Red when the two statements are not one transaction |
| Medium (test) | No test had a website on an offer without an end | cases in `sites/gate.test.ts` and `procedures/sites.test.ts`. Red when the website goes by the state `trialing` |

Left as they are:

- Low: `offer_get` names the next offer by `uses` and `max_uses` and does not count the places that are held (4242); `tenant_take_offer` does. They differ only when versions with a card of the next offer hold the last places. Going on is then refused with `OFFER_CHANGED`. For TOF1S09b.
- Low: `docs/RUNBOOK.md`, "What a change of a live plan does", says that there are no kept prices and that the page shows none, beside the section on `billing_price_differs`, which has staff make prices in the staff app. It came with TOF2, not with this join.

## The frozen file

`docs/contracts/tenancy.md`, sha256 `3af16e08e1796ecb290f51e5d0bbcf0f5ebe4412059ba767a336fd1236120122`, approved and not changed by this review. Compared with the files of TOF3 (`45c72eb0…`), main (`2fb94f94…`) and TOF1S09a (`1aeab00d…`): every line that one of them added is there, in the order of each, none twice, and no line is in none of them. TOF3 gives the five rows of offers and signups, main the websites, `provision_tenant`, `hostnames_leaving`, `hostnames_connected` and `workspace_end`, TOF1S09a `billing_state` and `meter_open`. The rows of the replaced functions agree with their last bodies.

Three merge lines of TOF3 (`a9c090d2…`, `45c72eb0…`, `91c50226…`) gave way to one full record: two of the merges have a parent in common, which the check does not allow. The record names where each text came from.

## Runs

- `packages/server/test/signup` and `test/sites`, on the final tree: 54 files, 880 tests passed.
- `packages/db/test/platform` and `test/contract`: 50 files, 2,402 tests passed (run of the chain, before the repairs, none of which touches them).
- With the same and the procedures of websites, offers, stages, menu, seats and the isolation of the platform's functions: 83 files, 2,466 passed.
- Limits of time, website names, regions, placement, write path, staff's offers and prices, isolation of billing, portal names and regions, jobs: 33 files, 624 passed.
- Types: 66 of 66. Format of the changed files: clean. `frozen`: ok.
- `pnpm check`: red in `no-crm-code` alone (see "Before main").

## Not verified

No browser suite, no whole `pnpm verify`, no `packages/server/test/billing`, no measurement. The migrations ran on databases without customers' rows.

## Before main

- The runbook lets TOF1S09a into `main` only together with TOF1S09ab and TOF1S09b, and the migrations 4240 and 4242 only together with TOF3S03b. None of these three is in this branch.
- `no-crm-code` has to be green (`apps/admin/src/routes/trials/running.tsx`, in the review of TOF3S02).

---

# The join of S06 to S10: a price for one company, and an offer after a plan (2 January 2027)

An independent reading at `7f31562280`, by a reader who saw none of the work. Each step was reviewed by itself; read here is what nobody had read: the last repairs of TOF3S10 and TOF3S07, and the five steps together. The part above is the earlier join and stands as it was.

**Verdict: the join holds.** In every life that was walked through, `/billing`, the mails, the staff's page and the bill said the same amount. Two faults are repaired, neither in what a company pays or may do. No migration was changed.

## Findings

| # | Weight | Problem | What was done |
| --- | --- | --- | --- |
| 1 | should (test) | `plan-prices-migrate.slow.test.ts` was red on the joined head: it leaves out 4220 and what stands on it, and kept 4249, which reads the table of 4245. An order no database can have; no migration is wrong. It would have been red in the nightly run of the slow tests | 4249 is in the test's list. Red before, green after |
| 2 | should | The page of a plan's prices did not count a company that holds the price of an offer it went on with, when its signup had stored none. S09 made that an ordinary case. A number for staff; nothing is charged by it | `plan-tenants.ts` asks for such a company too. The new case in `plans/prices.test.ts` counted 2 of 4 before |

Three small notes on texts and on a step back went to the track's session.

## Answers

1. **The three repairs of TOF3S10.** Right at their limits.
   - The offer's own last day: told only when it is later than the day it can be taken from, and later than now. Equal to that day: not told, as it could not be taken then. No last day: told. No day to wait for: now counts.
   - A closed company on such an offer, with a debt or without: nothing of an end is said. An open one has none to begin with.
   - After an opening: nothing is said while it is on the offer; a subscription that Stripe says runs is saved first, which ends the offer, so "goes on" is still said.
   - Mutations: 9 of 10 red, 4 in `tenant_next_offer` and 5 in the staff server. The tenth, the same answer for a company that is not closed, changes nothing that can be seen.
2. **The repairs of TOF3S07.**
   - `settleHeld` runs in the transaction of `give`, under the company's lock, and marks only rows that are over, were told, and whose price is the one on the subscription as Stripe said it a moment ago. With that price there is nothing to put back and nothing to tell. When Stripe does not say the price, `give` refuses before it comes to this.
   - Tried with the real procedures and the real sweep, a lower and a higher price each: taken back, and another one given, between "yes" and the change; the price named as held between the change and the note; the sweep died after the change, and another price was given, told and taken back. Each time the next bill was the amount last told, or a lower one. Two open tabs: the second is `stale`.
   - Five minutes is enough: an answer of Stripe is waited for 5 seconds, without another try, and a question is begun only while the run has 8 seconds left.
   - `canCostNothing` leaves out a price of 0 and one without an amount; staff get an alert of each. A trial, a discount and a price of less than a cent go on.
   - 4249 still does the right thing: after `billed_before` alone the price does come with the next bill, which is what the line says. Beside a refusal of Stripe the line is gone, as before.
3. **The lives**, with the procedures of the company and of staff, the sweep, the mails and the stand-in:

   | Life | Said and billed |
   | --- | --- |
   | a. Given and told (7.00 or 12.00 for 9.00), cancelled, over, offer, bought again | the price given ends with its subscription; then the offer's own price, else that of now, is shown and billed |
   | a. Put on, billed, cancelled, offer, given again, bought by an older page | billed what the page said, told again, the next bill has the price given |
   | b. On the offer (5.00), 6.00 or 12.00 given, bought | shown from that moment, told "from the day you buy", billed |
   | c. A debt beside it: an old bill fails on the offer, a price is given, it is paid, bought; or bought with the debt | the stages of a debt with what the offer gives; shown and billed the price given |
   | d. An offer of another plan | the price given ends; the other plan's offer price is shown and billed. Bought back on the first plan: the price of now |
   | e. Taken back before the mail, after it, and with a payment page open | no mail; one mail that names the price that holds (the offer's); the page that was open is honoured |
   | f. The old subscription is paid after all | the offer ends, the price of that subscription holds, the price given is told anew: a lower one from the next bill, a higher one 14 days later. One told before for that subscription comes on its day |
   | g. Closed and opened by staff, before and on the offer | nothing is told or given while it is closed; opened again the offer and the price given are there, and are billed |
4. **The order of the migrations.** Two databases were made: all files on a new one; and the files of `main` (95b113c9f6), then ours, with rows in it. The runner applied the 14 new ones after 59xx and 60xx, in the order of their names. Both end the same: columns, constraints, indexes, triggers, rights, comments and every function of `platform` and `platform_api`.
   - 4245, 4246 and 4249 need nothing of 5998, 6009 or 6190. 6190 needs 4242, 4245, 4247, 5998 and 6009.
   - Defined more than once, the last one wins in both orders, and no file of `main` above 4240 defines one that an earlier number of ours replaces:

   | Function | Files | Wins |
   | --- | --- | --- |
   | `platform_api.billing_state` | 0641, 5990, 5998, 6190 | 6190 |
   | `platform.meter_note` | 0670, 5998, 6190 | 6190 |
   | `platform_api.workspace_end` | 5990, 5996, 5999, 6009, 6190 | 6190, which asks the body of 6009 by another name |
   | `platform_api.tenant_take_offer` | 4201, 4242, 6190 | 6190 |
   | `platform_api.tenant_next_offer` | 4203, 4248, 6190 | 6190 |
   | `platform.tenant_held_line` | 4245, 6190 | 6190 |
   | `platform_api.tenant_held_price` | 4220, 4240, 4245 | 4245 |
   | `platform_api.tenant_price_note` | 4220, 4245, 4246 | 4246 |
   | `platform_api.signup_mark_trial` | 0643, 4201, 4242 | 4242 |
   | `platform_api.signup_set_offer` | 0642, 4242 | 4242 |
   | `platform_api.trial_offer_resolve` | 0642, 4201, 4242 | 4242 |

   The six replaced by 4246 and 6190 were compared with the body before them: only the changes their heads name.
5. **An older server, and a step back.** The code and the tests of `main` were run on the new database: `billing`, `billing-stage` and `offers` of the server, `tenants`, `plans`, `trials` and `lifecycle/ended` of the staff server. All passed. An older server has no names for the three new refusals of 6190 and would answer them as a failure; its page shows no button that leads there. What is open stays open after a step back: what a company holds, and whether it is on an offer after its plan, is decided in the database. An older staff server cannot delete a company with a price given (`TOF3S06.md`).
6. **Rights.** New in `platform_api` since `main`, all with the rights of their owner and `pg_temp` last, none for everybody:
   - For `erp_client` and `erp_admin`: `offer_price`, `signup_set_offer_price`, `signup_offer_mine`, `signup_offer_release`, `signup_offer_close`, `signup_offer_undo`, `signup_take_place`, `signup_place_lost`, `subscription_left_behind`, `tenant_prices_due`, `tenant_price_get`, `tenant_price_telling`, `tenant_price_told`, `tenant_price_back_told`, `tenant_price_may_change`, `tenant_price_applied`, `tenant_price_missed`.
   - For `erp_client` alone: `tenant_price_next`. For nobody: `left_subscriptions_over`, which triggers run.
   - The isolation inputs name each of the eighteen that can be called, and the pinned list of functions all nineteen. `offer_price` and `tenant_prices_due` take no company and stand in the list of those with the reason.
   - In `platform`, `erp_admin` may run `offer_after_plan`, `tenant_held_line`, `tenant_subscription_now`, `tenant_price_over`, `tenant_price_notice`, `tenant_price_not_before` and `tenant_price_day`; `erp_client` none of the new ones.

## Files changed

`packages/server-admin/src/auth/plan-tenants.ts`, `packages/server-admin/test/plans/prices.test.ts`, `packages/db/test/platform/plan-prices-migrate.slow.test.ts`, this report.

## Runs

On the final tree. No migration changed after the test databases were made anew.

- `packages/db/test/platform`: 49 files, 1,007 tests passed.
- `packages/server/test/billing`: 1,620 of 1,630. `own-plan.test.ts` ran into the limit of 5 seconds and `advance-notices.test.ts` (9) did not get its test lock in time, on a machine with two other runs; alone: 4 of 4 and 9 of 9.
- `packages/server-admin/test/` `plans`, `tenants` and `lifecycle/offer-after-plan`: 17 files, 284 passed.
- Nine slow files of this subject (`plan-prices-migrate`, `offer-versions`, `billing-races`, `billing-state-mapping`, `billing-plans-mapping`, `billing-trial-signup`, `billing-notices`, `plan-follows`, `advance-notices`): 24 passed.
- The code and tests of `main` on the new database: 74 files, 1,590 passed (server); 18 files, 338 passed (staff server).
- Typecheck, lint and `pnpm check`: exit 0.
- Once, and not kept: 18 lives and 11 races on real procedures, the two databases of answer 4, the 10 mutations.

## Not verified

Stripe itself (the stand-in only). Two servers of different age at the same moment: the older one ran alone on the new database. A step back with companies that are on an offer after their plan was read, not run. The pages in a browser. The whole `pnpm verify`.
