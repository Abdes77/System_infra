# TOF3S04a · independent review

The reviewer did not see the work. Read: the brief, Q42.303, the migrations 0642, 3111, 4201, 4220, 4240 and 4242, `4202` of TOF1S06b as it stands in its own branch, the wrapper and its transaction plumbing in `packages/db/src/platform-api.ts`, the rows of the isolation tests and of the threat model, `packages/server-admin/src/procedures/trials.ts`, the server's `prices.ts`, `checkout.ts` and `procedures/signup.ts`, then the report.

## Verdict

**Accepted, with the repairs below made in place.** Must-findings: 1, repaired. The database part does what the brief asks of it. One rule of `tenant_held_price` gave a company a price that no version it holds names; it is changed and tested. What the database cannot decide alone is listed for part b, and part b is not to be built without that list.

## Findings

| # | Weight | Problem | Change, or why left |
| --- | --- | --- | --- |
| 1 | **must** | `tenant_held_price` kept the own price of the signup's version while the company was on any version of the same offer. A company that left its offer and came back to it, onto a newer version that names no price, held the price of the version it had left: a price no version it holds names, and not the one it was shown when it took the offer. | The price of the signup's version holds only while the company is on that very version. On any other version it is there by `tenant_take_offer`, and what that one names is rule 1. Test, red before. |
| 2 | should | `signup_set_offer_price` stored the price of a version whose time was over. `signup_set_offer` refuses that version, so the signup had the offer's price and could never get the offer. | A version that is out of time answers false and nothing is written. Test, red before. |
| 3 | ordered by the track session | The guard refused every change of `price_id`, on a draft too. TOF1S06b (`4202`) lets a draft change in everything but its family, and staff's new save edits drafts in place. | `price_id` may change while the row is a draft before and after the statement; plan and "finished at Stripe" are still checked. On every other row, and in the statement that publishes a draft or would make a row a draft again, it is refused as `4202` refuses: `check_violation`, `OFFER_VERSION_FIXED`, detail `price_id`. The trigger stays its own. Tests, red before. |
| 4 | should (part b) | The database cannot tell an offer's price on a signup from a plan's price. The price is stored first and the offer second, by two calls. When the second is refused, or names another version, the signup has an offer's price without that offer. A company made from such a signup would hold that price, and a payment page of it would charge it. | Left: the brief fixes the two functions and their order. What part b must do is below. A mark on the signup that says which version gave the price would let the database refuse it; it is named there as an option. |
| 5 | should (test) | The test as it was built stayed green with each of these broken: rule 1 without "taken by `tenant_take_offer`"; a plan's price, stored on an offer with a price, lost when the offer is left; the address of a prospect offer compared without regard to capitals. It did not try an update by `insert ... on conflict`, a price changed beside another column, or rule 1 on another plan. | Tests added. Each of 28 conditions is now red when broken; see "What was run". |
| 6 | should (test) | Nothing tested the plumbing of `provision_tenant` that the merge joined by hand: that the lock and the provisioning are one transaction, that it works over an open transaction, that a call counts one change of hostnames. | Three tests added, each red with the plumbing broken. The code was right and is unchanged. |
| 7 | small | Staff's present procedure (`trials.ts`) names `plan_key` in every update, so the guard runs on every edit. A row without a price is not held up. An edit that moves a row with a price to another plan is refused by the database with a message the procedure does not know: an error of the server, nothing written. | Left: no row has a price before part b, which owns the procedure and maps the three refusals. |
| 8 | small | In this tree the owner of the table can make a row a draft again, and then its price may change. Staff's procedure has no such status. | Left: `4202` refuses the way back to `draft` for everybody. `4240` is not to reach a shared database without it. |
| 9 | small | Neither function knows the mode of the server. `signup_set_offer_price` stores a line of the other mode when a version names one, and for a company that took an offer whose line is of the other mode `tenant_held_price` goes on to the signup's price. | Left: as TOF2 has it for the plan's lines. The server reads the mode; see part b. |
| 10 | small | An offer whose own price is the plan's price in use: whoever leaves that offer holds none afterwards and pays the plan's price of then, although their signup stored the plan's line. | Left: it is the rule of the brief. The price was stored because the version named it, and it ends with the offer. Written into `docs/DECISIONS.md`. |
| 11 | small (docs) | `docs/design/part-42.md` 3.4 says of `tenant_billing.offer_taken_at` that no rule reads it. Rule 1 reads it: it is the only mark of an offer that was taken by `tenant_take_offer`, which alone writes it, together with the offer. | Written into `docs/DECISIONS.md`; the design file is the plan's. |
| 12 | small (test) | The isolation tests called `signup_set_offer_price` only with ids that name nothing. | A case added: with a version that names a line it writes that signup's price and nothing else. |
| 13 | small (docs) | The comments of `contract.ts`, the row of `docs/THREAT_MODEL.md`, the line of `docs/DECISIONS.md` and the step's report said the rules as they were. | Brought up to date. |

## Answers

**`tenant_held_price`: is anything of the old rule lost?** No. The body of 4220 and the new one were compared in a database of the review's own over 630 made-up companies: every pair of the signup's price (none, the plan's old and present line, two lines never in use, a line of the other mode, a line of another plan), the signup's offer, the company's present offer, taken or not, with and without a row in `tenant_billing`, in both modes. Where no version with a price is involved the two answer the same in all of them. The 186 differences are the new rules and nothing else.

- Signup with the plan's price, with or without an offer that names none: as before, in use or not.
- Signup with the offer's own price, still on that version: that price, also after the plan's price changed and the offer got a new version.
- Signup with no price: none, also on an offer that names one. What the signup stored decides, not what its offer names.
- On another version of its offer, or on another offer: it got there by `tenant_take_offer`. That version names a price: that one (rule 1). It names none: the signup's price when that was not the own price of the signup's version, else none.
- Back again on the version it came by: what that version names (rule 1).
- An offer whose own price is the plan's price in use: finding 10.
- No row in `tenant_billing`: a signup's price that was its version's own is not held, because the company is on no offer. Any other signup's price as before.
- Several signups of one company: the newest whose price counts, as before. The API makes one.
- The other mode, another plan: none, for both rules. A subscription: none from the first status that is not `incomplete`, `incomplete_expired` or `paused`, as before; the test of TOF2 for every status runs against the new body.
- The order is right: an offer taken later was shown later. Rule 1 cannot name the price of an offer the company did not take: `trial_offer_id` and `offer_taken_at` are written together, by `tenant_take_offer` alone, and `provision_tenant` writes the offer without the time.

**Can an order of calls store an offer's price without the offer, a price of another plan or mode, or overwrite one?**

- Overwrite: no. All three writers (`signup_set_price`, `signup_set_offer_price`, `plan_price_hold_started`) write only where none is stored, under the lock of the signup's row.
- Another plan: no. The version is of the signup's plan, and the trigger keeps a version's line in the version's plan.
- Another mode: the database does not know the mode (finding 9).
- Without the offer: yes, by design (finding 4). The database does not compare the version of the first call with the version of the second.

**The trigger.** It runs on an insert and on an update that names `price_id` or `plan_key`, also the update of an `insert ... on conflict`. It reads one line and takes no lock. The count of uses, the end of an offer and the trigger that keeps a family equal do not start it (seen in a database of the review's own), and it waits for nobody. It runs before `trial_offers_version_new` and before the trigger of `4202`, by its name; none of them changes a column another one reads. The foreign key makes the insert of a version wait for the moment in which its line is being finished. As the staff role an insert and an edit of a version with a price work. Staff's present procedure: finding 7.

**`offer_price`.** A caller with the client role that knows the id of a version learns its line, as `plan_price_get` says it by the line's id: amount, currency, interval, tax, seller, mode, the id at Stripe, whether and since when it is in use. Never who made it, never of a draft, and `signup_set_offer_price` answers false for a draft as for any other refusal.

**`provision_tenant` after the merge.** Read and tested. `platformApi()` opens one read committed transaction on one connection, locks first (`offer_family_lock`), then provisions; an error is said as before. Over an open transaction (`platformApiIn`) both statements run in that one, in the same order; that transaction has to be read committed, which a transaction of `authDb` is. No caller in the code provisions that way today. A call counts one change of hostnames, made or refused, as on `main`.

**Migration order.** A database built from every file in order and one that got `4240` after all the others have the same schema, compared as two whole dumps, with the final file. `4240` and `4242` replace no function of each other. The slow test of TOF2 for both orders passes.

**An old server beside the new database.** It ignores the column: on a version with a price it sells the plan's price and stores that. The company then holds what it was shown. No version has a price before part b, so nothing is at stake until the new server runs everywhere.

**Can the tests fail.** Yes, now. The builder's file was not seen red by its builder. The review broke 28 conditions of the four functions and the trigger, one at a time, in the test's own database: 28 red runs, green again without the change. Against the file as it was built, a sample of the same changes showed the gaps of finding 5.

## What part b must do

1. **One version for both calls.** `signup.start` reads the version's price with `offer_price`, compares it with `seen`, creates the signup, calls `signup_set_offer_price(signup, version, price)` and then `signup_set_offer(signup, version)` with the same version. False from the first: `terms_changed`, and nothing else happens.
2. **The offer is lost after its price was stored** (`OFFER_NOT_VALID`, also for the last place): `terms_changed`. No code is mailed, no payment page is made, the signup's id is not answered, its place is given back. Today's code goes on "without a trial" to a payment page when the offer is lost; with a version that names a price that must not happen. The signup left behind keeps the price for good: nothing may ever charge it.
3. **A trial refused at `verify`** on a version that names a price: `signup.status` must not make the payment page it makes today for a refused trial. It answers as for an offer that is gone; the new start with `withoutOffer` makes a new signup with the plan's price.
4. **Before every payment page of a signup** the server checks what the database cannot: when the signup's version names a price, the signup's stored price is that one; and a stored line that was never in use is sold only together with the version that names it. Otherwise `no_price`. A test for each.
5. **The mode.** A version's line of the other mode, archived or different at Stripe: `no_price` and the alert, before anything is stored; never the plan's price instead. For a company on an offer it took, `tenant_held_price` answers only a line of this mode and otherwise goes on to the signup's price and the plan's: if the company must not be sold the plan's price then, the server looks at `offer_price` of the company's offer.
6. **What is shown before `billing.takeOffer`** is what `tenant_held_price` answers after it: the price the next version names; else the signup's price when that was not the own price of the signup's version; else the plan's price in use. Do not build that rule a second time in TypeScript without a test against the function.
7. **Staff's save.** The database raises `OFFER_PRICE_PLAN` and `OFFER_PRICE_NOT_READY`, and `OFFER_VERSION_FIXED` with the detail `price_id` (`check_violation`). Ask first and map them. A draft's price changes in place; any other row gets a new version. A draft that moves to another plan takes a price of that plan in the same statement, or none.
8. **With `4202`.** `offer-fixed.test.ts` names `price_id`: fixed on a version, free on a draft. Test there that a version with a price cannot be made a draft again.
9. **Optional, and stronger than 2 to 4 alone:** a column on the signup that says which version gave its price, set by `signup_set_offer_price`. Then `tenant_held_price` can refuse a price whose version is not the signup's, and the server sees it before a payment page.

## Files changed by the review

- `packages/db/migrations/platform/4240_offer_price.sql` (findings 1 to 3; it is on no shared database, so it was changed in place)
- `packages/db/test/platform/offer-price.test.ts` (3 tests added, 4 widened)
- `packages/db/test/platform/offer-versions.test.ts` (2 tests added), `packages/db/test/platform-api-in.test.ts` (1 test added)
- `packages/server/test/isolation/platform-api.test.ts` (1 case added)
- `packages/db/src/contract.ts` (comments), `docs/THREAT_MODEL.md`, `docs/DECISIONS.md`, `autobuild/reports/TOF3S04a.md`

`packages/db/src/platform-api.ts` was changed only to break it for the three tests of finding 6 and is as it was. The local test databases were made anew, because `4240` changed after it had been applied to them.

## What was run

- Red first: the widened `packages/db/test/platform/offer-price.test.ts` against the `4240` of the step: 4 failed (finding 1 at the company that comes back, finding 2, the two cases of finding 3), 8 passed.
- The same file after the repair, on databases migrated from nothing: 12 passed.
- The same file with each of 28 changes of one condition (8 of the trigger, 9 of `signup_set_offer_price`, 10 of `tenant_held_price`, 1 of `offer_price`), made in the test's own database: 28 red runs.
- The file as it was built against 7 of those changes: 2 were noticed, 5 were not (finding 5, and the rules of findings 1 and 2).
- The plumbing: `offer-versions.test.ts` and `platform-api-in.test.ts`, 62 passed. With the lock and the provisioning in two transactions, with the lock taken last, with the path over an open transaction broken and with the count taken out: red each time. Then `platform-api.ts` as it was, with no difference to the commit.
- `pnpm test packages/db/test/platform/ packages/db/test/platform-api-in.test.ts packages/server/test/signup/ packages/server/test/billing/ packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/trials/`: 114 files, 3497 tests passed.
- `ERP_SLOW_TESTS=1 pnpm test packages/db/test/platform/plan-prices-migrate.slow.test.ts`: passed.
- After the last change of layout: the four changed test files, 1154 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- By hand in databases of the review's own, dropped afterwards: the 630 companies under the old and the new rule; a company through the functions, there and back between two offers; the trigger as the staff role and by `insert ... on conflict`; which updates start the trigger; both orders of the migrations with the final file.

Not run: the whole `pnpm verify` and the browser suites, which this step does not run. Nothing went online and Stripe was not called.

## The frozen file

No frozen contract file was changed: none names these functions.
