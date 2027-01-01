# TOF2S03b: review

Reviewed: `git diff 318bbe0d1a b1b7a49d18` (the step's one commit), with migration 4220 (every function of it), `packages/server/src/billing/prices.ts`, `checkout.ts` (`priceObjectOf`), `sale-price.ts` (`priceView`), `adapters/stripe-decimals.ts`, `authDb` in `packages/db/src/platform-api.ts`, `throttledReport` and `reportableError` in `packages/jobs/src/report.ts`, the stand-in's prices, paging and idempotency, and the functions that lock a plan, a signup or a company: `provision_tenant` (3111), `billing_clock_save` (5993), `billing_subscription_save` (5981), the meter's trigger (0670).

## The guard's comparison

`git diff --name-only 318bbe0d1a b1b7a49d18 -- <path>` was run for each of the 50 paths of point 5 and for `autobuild/plan.json`, `autobuild/RULES.md`, `autobuild/ORCHESTRATOR.md`, `autobuild/ab.mjs`, `autobuild/steps` and `.claude/agents`: empty for every one. The commit changes 13 files: the three of `src/prices/`, the three of `test/prices/`, `tools/stripe-mock/prices.mjs` with its test, `packages/server-admin/test/credits/tools.d.ts`, `packages/server-admin/test/gate/fixtures/hosted-child.mjs`, `docs/DECISIONS.md`, the builder's report and `autobuild/state.json` (the orchestrator's). No frozen contract file changed. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Problems found

### 1. The second look could give a signup a line it was not shown (low: needs two things at the same moment; repaired)

After its transaction the takeover called `plan_price_hold_started` once more, outside any transaction and without the plan's lock. The function gives the line to every signup of the plan without one while the line is in use. A line of another interval or currency can be put in use right after the takeover commits (a `plan_price_use` that waited for the takeover's lock goes on at once), and the line taken over then stays in use. A signup that was shown the new line and committed before the second call would have been given the line taken over, and would hold it for good. It needs a stall of the staff process between two statements, so it is unlikely; but "who holds a price keeps it", and nothing finds such a signup afterwards.

Changed in `packages/server-admin/src/prices/adopt.ts` (`holdStartedSince`): the second look runs in a short transaction of its own, with the plan's row locked as in the takeover, and gives nothing once another line of the plan in this mode was ever in use. Such a signup is then without a line, which is the state the signup code already handles by asking for its price again (S06). Failures are caught as before; the takeover stands.

Tests in `adopt-price.test.ts`: "another line put in use before the second look: the signup may have been shown that one, and is given none". With the guard taken out it fails (`expected '01a2d01c-…' to be null`); it was put back. The helper `secondLook` now steps in before the takeover's second transaction instead of matching the text of a query; the two tests that use it assert what they did before.

## The stronger lock in place of the second look: it does not hold

The proposal: lock the plan's row `for update` at the start of the takeover's transaction and drop the second look. I tried it with the lock changed in `adoptPrice` and these tests; the change was taken back afterwards.

- **It closes the gap it names.** A signup whose insert was open before the takeover: the takeover waited for it (no line after 1.5 s), and after the signup's commit the first look gave it the line, seen inside `written`.
- **It leaves the same signup code to write.** A signup begun while the takeover was open waited for the whole takeover (more than 1.5 s, until the commit) and was without a line after its own commit. A signup that read its price before it waited was shown the lookup price and still has no line. So the signup code asks for its price again either way; the second look does not become unnecessary for S06, and `for update` does not spare S06 anything.
- **It deadlocks with `provision_tenant`.** That function locks the signup's row `for update`, and only then writes the company, whose foreign key takes `for key share` on the plan. The takeover holds the plan and then waits for that signup's row in `plan_price_hold_started`. Reproduced on the real functions, with `provision_tenant` held at its lock on the hostname: `PostgresError: deadlock detected`, code `40P01`, "while locking tuple in relation signups … plan_price_hold_started". In this run the takeover was ended; in the other order of waiting it is the customer's provisioning. With `for no key update` both end and the company holds the line. Migration 3111 cannot be changed in this step, so the order cannot be turned.
- **What would wait.** Every insert with a foreign key to the plan: `signups`, `tenants`, `plan_features`, `trial_offers`, `ads_fees`, `plan_prices`; also a change of a company's plan (`billing_subscription_save`, the meter's trigger), which take `for key share` by name. They would wait for the whole takeover, which itself waits for every locked signup row of the plan. `billing_clock_save` and `billing_subscription_save` lock no signup, so they would only wait, not deadlock.
- **The right is there.** `erp_admin` has `update` on `platform.plans` from the default privileges of migration 0001 (`has_table_privilege` is true in the local database built from the migrations), and `procedures/plans.ts` already locks a plan `for update`. No request to Stripe happens inside the transaction, today as before.

Kept: the plan's row `for no key update`, and the second look (with the repair above). `makePrice` was not touched. Two tests stay in `adopt-price.test.ts` under "the order of locks", and both go red with `for update`: "a signup that is made a company while the plan is taken over: both end, and the company holds the line" (deadlock) and "a signup that is written while the takeover holds the plan does not wait for it, and gets the line" (times out). The comment on `adoptPrice` says why the lock is not stronger. `docs/DECISIONS.md` has one new line at its end, `- TOF2S03b (review): ...`; the step's own line is still right and is unchanged.

## The second look, as asked

- **Can it give a signup a price it was not shown?** Before the repair: yes, in the case of problem 1. Now: it gives the line only while it is in use and no other line of the plan was ever in use, under the plan's lock; every signup without a line was then shown the lookup price or this line, which are the same Stripe price.
- **Can its failure hide or undo a takeover?** No. The takeover's transaction has committed before it starts. Everything it throws is caught; `throttledReport` lets neither a throw nor a rejection out; the line is answered. The test "a second look that fails" shows the line in use, the trial holding it, a second takeover refused, one log line and one report without the text of the failure.
- **Does anything else read a signup without a line wrongly in between?** Nothing reads it yet: no code outside the tests calls `priceFor`, `storedPrice`, `salePrice` or `tenant_held_price`. When S06 wires them, a company without a line falls to `salePrice`, which answers the line taken over while it is the only one in use: the same price.
- **Left open, as the builder said:** a signup that commits after the second look has no line until its writer asks again (S06). If the commit of the takeover succeeds and its answer is lost, the second look does not run; the same holds for those signups.

## Checked and found right

- **One line, one Stripe price.** The line is written alone first; its canonical id is the metadata and the idempotency key. The look before the request goes through every page of the plan's own product and of the product of every line of the plan in this mode, archived prices too; each product a try could have used is still the product of a line, because lines are never removed. Two processes at the same point send the same key: with another product Stripe refuses the second (tested), with the same one it answers the first price. A price found is read again by its id with its currencies and compared.
- **No line gets another's price.** A price is taken by `planPriceId` equal to the line's id or from the answer to the line's own key; `plan_price_ready` refuses a Stripe id another line has; a takeover refuses a price that carries a line's id.
- **Nothing is open while Stripe is asked.** Both functions ask Stripe between transactions; every test of both files ends on the check that no request was sent from inside one, and the check is live (one test has to clear it for requests it starts itself).
- **A different amount never becomes usable.** The Stripe id is written only after `compareWithLine` said `ok`; otherwise the line stays without one and `plan_price_use` answers `PRICE_NOT_READY`, with the key known and forgotten. The amount is refused before a line is written when it has no exact form at Stripe.
- **The takeover changes no amount.** The line is written from the price read at that moment and refused unless it says exactly that price (a rounded amount, a second currency, a price by use: `price_differs`). After it `salePrice` answers the line and `chargedPrice` the same Stripe price, for EUR, HUF and KWD. All requests of a takeover are `GET`.
- **Two takeovers at once:** the second waits for the plan's lock, then sees the first line and is `taken_over`.
- **Outside the step:** `tools.d.ts` holds types for the new tests only; `hosted-child.mjs` equals the repair `main` has.

To know: Stripe keeps the answer to an idempotency key for a day, a failure of its own included. If the first request for a price ends in a stored failure at Stripe, "Finish" repeats that failure until the key is forgotten. No second price can come of it. The builder's `Not verified:` covers Stripe's idempotency; this is one more case of it.

## Commands run, on the final state

| Command | Result |
| --- | --- |
| `pnpm test packages/server-admin/test/prices/ tools/stripe-mock/` | exit 0, four times; 14 files, 290 passed (287 before, three new) |
| `pnpm test packages/server-admin/ --shard 1/2` | exit 0, 140 files passed and 1 skipped, 2778 passed |
| `pnpm test packages/server-admin/ --shard 2/2` | exit 0, 139 files passed and 2 skipped, 2170 passed |
| `node tools/verify.mjs --only typecheck` | exit 0 |
| `node tools/verify.mjs --only lint` | exit 0 |
| `node tools/verify.mjs --only check` | exit 0 |
| `node tools/checks/frozen.mjs` | exit 0, 54 frozen files match the manifest |

The whole `pnpm verify` was not run: the brief says the reviewer never runs it, and the step has `skip_verify`. `packages/server/test/billing/` and `apps/admin/` were not run again: nothing of them changed, and nothing outside `src/prices/` imports the new code.

Files changed by the review: `packages/server-admin/src/prices/adopt.ts`, `packages/server-admin/test/prices/adopt-price.test.ts`, `docs/DECISIONS.md` (one line at the end). No path of point 5 and no frozen contract file.
