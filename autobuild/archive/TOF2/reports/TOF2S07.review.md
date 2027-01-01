# TOF2S07: review

Reviewed: `git show 32c00efb90` (the step's one commit), with the whole of `billing/events.ts`, `change.ts`, `prices.ts`, `sale.ts`, `plugin.ts`, the parts of `checkout.ts`, `open-checkout.ts`, `ask-end.ts` and `procedures/billing.ts` that call them, migration 4220, `billing_subscription_save` (migration 5981, its only definition) and the triggers on `platform.tenant_billing`. The reviewer did not see the work being done.

## Problems found

### 1. A change to another plan could be made at a price the customer was not shown (should; repaired as a net, the proof needs the contract)

`billing.change` compares one figure with the preview the customer agreed to: the amount due now. To a cheaper plan of the same interval, and during a trial, that amount is 0 whatever the plan costs. So when the price of the plan changed between the preview and the change, the change was made at the new price, and the customer paid it from the next invoice on. Tried before the repair: a company at 30.00 saw a plan at 10.00, the plan's price became 20.00, and the change with the figures of the first preview was answered 200 at 20.00. The same with two plans sold by their lookup key. The step's own test of this ("the price changes between the preview and the change") used a dearer plan, where the amount due now differs.

The step did not make this, but it made it matter: from here on a second price can be put in use, and a change now reads the price afresh each time (before, one process kept it for five minutes).

Changed:
- `packages/server/src/billing/change.ts`: `checkPlanChange` answers since when the price is the plan's (`priceSince`: when our line was put in use; for a plan sold by lookup key, when Stripe made the price). `applyPlanChange`, when the client sent the amount it saw, refuses with `amount_changed` a change whose price came after the second of the preview (`prorationDate`), before Stripe is asked for anything. A change of seats at the price the company has is not touched. `procedures/billing.ts` passes the checked change through as before; no contract changed.
- Tests: `plan-by-line.test.ts`, "a cheaper plan whose price was put in use after the preview"; `seats-keep-price.test.ts`, "the other plan, a cheaper one, got a new price after the preview". Each also shows that a new preview is then accepted at the price of now. With the check taken out, each fails (the change is answered 200); it was put back.
- `docs/DECISIONS.md`: one line `- TOF2S07 (review): ...`.

This is a net, not a proof: it compares seconds of two clocks. The proof is the client sending back what it was shown of the next invoice, which needs a field in the contract of `billing.change` (S08 or S09; the contract's comment on `dueNow` should then name this case too). What remains open is told to the chain session, not written here.

## Checked and found right

- **A plan's features at another plan's price.** Every write of a company's plan by billing goes through `keepSubscription`, and the plan is the one of the price Stripe holds at that moment: our line (one Stripe price is on at most one line, and a line never changes its plan), else the lookup key, else what this server sold a moment ago for that very price, else it stays. An event never saves what it carries, except an end, which changes no plan. A change of plan is saved with the plan of the price it was made at, and that price is read from the plan's own lines. A line of the other mode is not a line (`planOfPrice` compares the mode of the line with the mode of the price).
- **A retired plan.** A line of a retired plan still names that plan, so who pays it keeps it and can change its seats at its price; nobody else is offered it (`judgeSale` with `runsOn` by line). A retired plan the platform names while the company pays for another one is not open to it (before this step a price without a lookup key opened it). A payment of a signup at the line of another plan, retired or not, is not the signup's.
- **Somebody who paid.** The page a signup stored is still accepted before any comparison. For another page: the stored line and no other; without a stored one a line of the signup's plan; only a price without a line as before. The line given to open signups when a price is taken over is the line of that very price, so their open pages stay right.
- **A failure of the database** is thrown at every new read (`keepSubscription`, `checkPlanChange`, `isPriceOfSignup`): nothing is saved, no signup is marked, no alert is raised, and the event comes again. Only the note for staff and the plan named in the audit row after a change that is already made are logged instead.
- **Every guard of `events.ts`.** The commit changes three places there: the plan passed to the save, the note after a save that was kept, and the comparison of a signup's price. The order (older events, ends, tokens), the owner, the second subscription, the clock, the holds and the days of TUI26 are as they were; `ask-end.ts`, `cancel.ts`, `closing.ts` and `end-wish.ts` call `keepSubscription` as before, and a read that fails there is the same case as a save that fails.
- **One charge is one.** The idempotency key of a change is still the token with the terms; two requests at two prices are refused by Stripe and answered `changed_meanwhile`. A second try after a server that stopped meets the used key or another amount.
- **The note** (`tenant_billing.price_id`) is read by nothing that decides. Writing it takes the locks of `tenant_price_note` alone, in no transaction with the save.
- **The plugin.** Its subscription routes are in the blocked list, its webhook is answered by ours; the list of plans by lookup key is used for nothing.
- **The two changed test files.** `clock-model.test.ts`: two functions more in its database in memory, no assertion touched. `seats-keep-price.test.ts`, "something else at the same moment": the key is lost when Stripe is asked, no assertion touched; with `bought` taken out of `keep`, both tests fail as before.
- **The new tests fail without their rule.** Tried, each put back: the plan from the lookup key alone (5 fail, as the report says); the lookup key before the line (1); a failed read taken for "no line" in `keepSubscription` (1) and in `isPriceOfSignup` (1); without the comparison with the stored line (2, as the report says); without the line for a signup that stored none (2); `runsOn` by lookup key (1); the own plan at the price of now (1); `planAfter` always the plan asked for (5 in `seats-keep-price.test.ts`); a failed note thrown (1); the note always null (5).
- **Import cycles.** Each of `billing/prices.ts`, `billing/events.ts`, `billing/checkout.ts`, `billing/index.ts`, `billing/change.ts`, `billing/open-checkout.ts`, `procedures/billing.ts` and `src/index.ts` loads as the first module of a fresh process.
- **Copied code:** none. No migration, contract, procedure, `checkout.ts`, `sale-price.ts`, `prices.ts` or stand-in file was changed, by the step or by this review.

## Added without a fault

- `plan-by-line.test.ts`, "the end of an older subscription, told once more, leaves the note of the one that runs": the note is written only for a current subscription, and no test held that. Without the condition it fails.

## Noted, not changed

- **Which price of another plan** (`salePrice` in `prices.ts`, not this step's file): the plan's sale currency, the month before the year, whatever the subscription pays. A company that pays in a plan's second currency is told `plan_not_available` though a line in its currency is in use, and one that pays by the year is moved to the month (the preview says so, nothing is charged that was not shown). With one price per plan this could not happen. For the step that lets a second currency or the year be sold.
- **The line wins, also against an active plan's key.** A Stripe price that is a line of one plan and carries the lookup key of another gives its buyer the line's plan, as the brief says; only staff can make such a price at Stripe. A change to the plan of the key then says the plan asked for in its audit row while the platform holds the line's plan.
- **A plan staff set by hand** lasts only until the next event of the subscription once its price is a line: the event names the line's plan. It was so for prices with a lookup key; it is new for prices without one.
- **The note** shows the subscription saved last: two saves at one moment (the builder's note), or a subscription staff made beside the company's own, can leave the other one's line until the next save.
- **A signup that stored a price and pays a page at an older price** that this server no longer holds as its page is refused (alert for staff, no workspace), as the brief says. Pages are replaced at the same price or expired, so this needs a payment that races the replacement.
- `billing.plans` still finds the plan of a subscription by lookup key alone (S08).
- **The shared test database.** Files that use `testPlan` leave their plans public and active. At the time of this review `erp_test` held 1,345 such plans and 7,843 companies, from all the sessions of this machine. `billing.plans` asks the stand-in once for each, and the sweep looks at every company, so two tests ran out of their 5 seconds (see below). A fresh database, as the run on GitHub has, does not have this. Two plans of a probe of this review were retired again; nothing else was touched.

## Commands run

Every heavy one under `flock /tmp/heavy.lock`, output in `.tmp/`.

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/billing/plan-by-line.test.ts packages/server/test/billing/purchase-by-line.test.ts` (the commit as it came) | exit 0, 21 tests |
| the mutations above, each with its test file | each exit 1 on the tests named, the source put back |
| `node tools/verify.mjs --only typecheck` | exit 0 |
| `node tools/verify.mjs --only lint` | exit 0 |
| `node tools/verify.mjs --only check` | exit 0 |
| `pnpm check:frozen` | exit 0 |
| `pnpm test packages/server/test/billing/` (first repair, lines only) | exit 0, 54 files, 1324 tests |
| the same (final source) | exit 1: 52 files passed; `own-plan.test.ts` (1 test) and `advance-notices.test.ts` (1 test) ended `Test timed out in 5000ms` |
| those two files with `change.ts` of the commit put in place, then restored | the same two time out, and a third |
| those two files, final source, `--testTimeout=60000` | exit 0, 13 tests |
| `plan-by-line`, `purchase-by-line`, `seats-keep-price`, `clock-model`, `change-race`, `change-preview` (final source) | exit 0, 111 tests |

Not verified: nothing was asked of Stripe itself. That a price put in use is told by the second rests on the clocks of this server, the database and Stripe being close; on this machine they are one clock. The suites outside `packages/server/test/billing/` were not run; none of them sends `dueNow`, except a test of the client with a made-up server and the browser journey, which makes its price before its preview. A whole `pnpm verify` was not run: the brief leaves it to the gate. No server was left running.

## Second look (TOF2S08b)

Looked at: `git show afe263c76` (the repair above taken over, and beside it `price` of `billing.preview`, which `billing.change` takes back and compares in `procedures/billing.ts`, `priceOfChange`).

- **The open cases are closed for a page that sends `price`.** The price is compared by what it says (amount per seat, currency, interval, tax), not by a clock and not by the amount due now: the same second, a lookup key that went to an older price, the month that gave way to the year, a trial, and a change without `dueNow` are all refused when the price is another one.
- **What is compared is what the change is made at.** `priceOfChange` reads the Stripe price of the checked change, the same object whose id `applyPlanChange` sends to Stripe (or, for a change of seats, the price on the subscription, which the check of the basis holds).
- **Nothing that is sent is used.** `price` and `dueNow` are read in one place each, to be compared; the terms Stripe is asked come from the server's own check.
- **A right change is made:** at a held price without a lookup key and archived; at a price in parts of our smallest unit (the same rounded amount comes back); at a price that cannot be said (no `price` is answered, none comes back, nothing is compared). A page of before sends none and is held by the net as before.
- **The tests fail with the comparison out** (tried in `procedures/billing.ts`, put back): "the page sends back the price it was shown" of `plan-by-line.test.ts`, and the first of the two below.

Added, no source changed: `seats-keep-price.test.ts`, "the page sends back the price it was shown (TOF2S08b)": the lookup key of a cheaper plan went to an older price after the preview (refused, then accepted at the price of now); and the three right changes named above.

Noted, not changed (`procedures/**` is not this review's to change):
- The net still runs for a page that sent its price. There it can only refuse a right change: a line replaced by one that says the same, or a clock of the database ahead of the server's. The page then shows new figures and asks again. The procedure could leave `priceSince` out of the change once the price was compared.
- While servers of before and after this step answer side by side, a page that got `price` from a new one and sends it to an old one is refused as a whole (the input is strict): nothing is changed, and the next try goes through.
- A price that cannot be said has no proof, only the net; two prices that differ by less than one of our smallest units say the same. Both only for a plan still sold by its lookup key.

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/billing/seats-keep-price.test.ts` (with the new tests) | exit 0, 27 tests |
| the same two files with the comparison taken out | exit 1, the two tests named |
| `seats-keep-price`, `plan-by-line`, `own-plan`, `change-race`, `change-preview`, `self-service` | exit 0, 128 tests |
| `pnpm test apps/client/test/billing-change.test.tsx` | exit 0, 110 tests |
| `node tools/verify.mjs --only typecheck`, `--only lint` | exit 0 |

The time-outs of the first look did not come again on the database made anew (`own-plan.test.ts` passes in 5 seconds).
