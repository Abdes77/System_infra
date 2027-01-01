# TOF2S06: review

Reviewed: `git show f9e7d47320` (the step's one commit), with the brief, `docs/design/part-42.md` 3.1 to 3.3, 4.1 and 7, Q42.206, `billing/prices.ts`, `billing/open-checkout.ts`, migration 4220 (`signup_set_price`, `plan_price_use`, `plan_price_hold_started`, `tenant_held_price`), `signup_insert` and `signup_mark_trial`, the signup page's `terms.ts` and `signup.tsx`, and `procedures/billing.ts` (`checkout`). The reviewer did not see the work. The builder's report was read as claims and checked.

No source file was changed by this review. One test file got seven tests and a corrected comment.

## Problems found

### 1. Two rules of the takeover had no test that fails without them (should; repaired with tests)

The brief asks: a price by lookup key that staff take over while a signup starts is stored when its terms are the ones compared, else the answer is `terms_changed`. Each rule was taken out of `keepPrice` in turn:

- Without the comparison of the taken-over line with what was compared (`samePrice`), all 22 tests of `price.test.ts` passed. A signup shown 10.00 would have stored and paid 13.00 in silence.
- Without the second read of the price after the signup is written, one test failed, and for another reason: in every test the takeover ran after the signup was written, so `plan_price_hold_started` gave the signup its line and the second read decided nothing.

The case the second read is for is a takeover that ends before the signup is written: it finds no signup of this visitor, and only the start itself can give it the line. The tests now have a hook at that place (`beforeWritten`).

Added to `packages/server/test/signup/price.test.ts`, "a price by lookup key that staff take over":
- "before the signup is written, at the same terms: the line is stored, and kept when the price changes"
- "before the signup is written, and another price right after it: terms_changed, never the new price", for no offer, a trial with a card and a trial without one; each counts funnel events, offers used, payment pages, customers and mails before and after, then reads the terms again and starts at the new price
- "before the signup is written: who sends nothing they saw gets the line of now"

With the comparison taken out, the three cases of the second title fail; with the second read taken out, all five fail. Both were put back.

### 2. "No price" before the first write was not tested for a plan with a line (note; repaired with a test)

With `priced` set to true in `signup.start`, `price.test.ts` passed: the refusal then came from the payment page, after a signup and a funnel event were written. The older `sale.test.ts` catches this for a plan sold by lookup key only.

Added: "who has to pay is refused before anything is written, with what they saw or without" (a line whose price at the stand-in differs; no row in `signups` afterwards). It fails with the rule taken out.

### 3. The page's second try was tested with a new subdomain only (note; repaired with a test)

After `terms_changed` at the storing, a signup row stays behind. The page sends the same entries again, the subdomain too; the tests used a new subdomain each time. Added: "the page asks again with the same entries, the subdomain too, and gets the new price"; it also shows that the row left behind holds no price and has no payment page.

### 4. One point about the takeover by staff is not repaired (should; for the step that builds the takeover)

The takeover (`adopt` in the design) is not built in this branch, and what is needed lies in it, not in the files of this step. It is told to the chain session directly and is not described here.

## Checked and found right

- **The amount on the payment page is the one read last.** `signup.start` reads the price once (`saleOf`, or `saleUnasked` for a trial without a card that sends nothing), compares that answer with `seen`, and stores the line of that same answer. `signup_set_price` stores only a line that is in use at that moment, under a lock that a change of the price waits for or is seen by. So a change before the storing is `terms_changed`, a change after it is "after the signup", and `createCheckout` and `createTenantCheckout` then take the stored line (`storedPrice`, `tenant_held_price`), each through `chargedPrice`. Orders gone through by hand: a change after the terms; between the comparison and the storing; between the storing and the payment page; while the page is open; a second and third change; a stop of the price; a takeover before and after the signup is written, at the same and at other terms; the payment service away; a trial refused after its code; a trial that pays after 14 days.
- **Nobody chooses a price by what they send.** The client sends a plan, an offer code, seats and `seen`. `seen` is read in `stillHolds` and nowhere else; beside that only its presence is used (which read is made, and whether a change at the storing is `terms_changed` or one more try). No procedure takes a price id or an amount to charge; `billing.checkout` takes a plan and seats. Unknown fields (`priceId`, `price`, `amount`) change nothing (tested).
- **`terms_changed` has no effects.** Before the signup is written nothing is written. At the storing the signup row exists, with its region, and nothing else: no funnel event, no offer stored or used, no code mailed, no payment page, no customer at the stand-in (counted in tests, for the three kinds). The row left behind has no offer, so it cannot become a trial; no code was sent for it; `signup.status` answers `started` and makes no page for it; a started signup does not hold its subdomain (`signup_insert`), so the second try is not refused.
- **A signup without a stored price.** It goes on only when nothing was shown to store: the plan is sold by its lookup key (known, left as is), a trial without a card was told no price (no line in use, or the line is not what Stripe has), or the terms said `priceUnknown`. A failure of the database at the storing is an error and the signup cannot go on.
- **The check at Stripe.** `saleOf` passes every price through `chargedPrice`, so a line that is archived, gone or different is neither told nor sold; `createCheckout` and `createTenantCheckout` check again. A stored line of the other mode or of another plan is `no_price`, never the price of now. Who has paid still hears of the payment first.
- **The open payment page.** The terms hash holds the Stripe price id, so a page with another price is expired and replaced; never two can be paid (tested).
- **The KPI measures what was shown.** `shown` is the answer of `signup.terms` the visitor got last, `charged` is read from the payment page at the stand-in (price and quantity of its one line), never from our tables. With `createTenantCheckout` made to take the price of now it reads 135 of 200 and exits 1; with the refusal at the storing turned into "go on" it reads 195 of 200 and exits 1. A run without the 20 refusals, with fewer than 5 prices or with a signup lost is no reading (tested).
- **The tests fail when a rule is broken.** Each of these was taken out, the test run, and put back:

| Rule taken out | Result |
| --- | --- |
| the price is stored at all | 13 tests fail |
| `terms_changed` when the line went out of use at the storing | 4 fail; KPI 195 of 200 |
| the storing comes before the funnel event and the offer | 3 fail |
| `createCheckout` takes the stored line | 6 fail |
| `createTenantCheckout` takes the held line | 4 fail; KPI 135 of 200 |
| the tax in `seen` is compared | 1 fails |
| `saleOf` checks the line at Stripe | 3 fail |
| the checks at Stripe in both checkouts | 2 and 1 fail |
| what is stored is what was compared (a second read used instead) | 5 fail |
| `createCheckout` reads the signup once more | 1 fails |
| one more try for who sent nothing | 1 fails |
| a line is told while the payment service is away | 1 fails |
| the taken-over line is compared | none failed; now 3 (problem 1) |
| the second read after the signup is written | now 5 (problem 1) |
| `no_price` before the first write | none in this file; now 1 (problem 2) |

- **What a person sees, and the failure paths.** For a plan sold by lookup key, which is every plan today, `signup.terms` and `signup.start` ask the payment service as often as before and read our lines once more. A trial without a card on a plan with a line now gets its terms and its start while the payment service is away, with the price from the line. With a card the error stays. The older tests nearest to the change pass unchanged (see the commands).
- **Rules of the repository.** Only the stand-in is used, in tests and in the KPI; no key; nothing copied; no migration, no frozen contract file and none of the files the brief forbids was changed, by the step or by this review.

## Noted, not changed

- A refusal at the storing leaves a started signup row for good. It can do nothing and holds nothing; nothing clears such rows, as for any signup a person gives up.
- A client that sends no `seen` can get `seen: terms_changed` when the price changes twice during its start, or is stopped. The page of today always sends `seen`.
- A trial without a card whose line Stripe does not have as we have it: with `seen` and a payment service that answers it is told no price and stores none; with no `seen`, or while the service is away, the line is stored unchecked. Both are safe, because nothing is sold without the check; the builder recorded the first as a default in `docs/DECISIONS.md`.
- `signup.terms` can now open or refresh the alert `billing_price_differs`. It is one row per line, and the procedure is limited to 60 calls a minute for each user.
- The KPI changes only the amount, and reads the payment page of a signup with a card once, at its start. Tax, a return to the page after a change and the takeover are in the tests.
- `seen` holds the price per user; the seats are not part of it. The page reads the terms again when the seats change, and the payment page shows the quantity. This is the offer's own rule (TOF1) and was left.
- The name `KOF3` was in `autobuild/kpi.json` already, for the offline part (track T21C, archived); this step's reading replaced it, as the plan's name demands. `KOF1` and `KOF2` of part 42 are the names `tools/kpi/offline.mjs` writes today: the steps that build them need other names, or the two will overwrite each other. (Since repaired: the reading is `TOF2-KOF3`, and the entry of the offline part is back.)
- `packages/server/src/billing/index.ts` is not in the brief's "Owns"; the step added exports there and nothing else.
- The comment of the test helper `takeOver` said it runs in one transaction as `adoptPrice` does. It runs in four, and there is no `adoptPrice` yet; the comment was corrected.

## Not verified

- Stripe itself was not asked; the stand-in only.
- The whole folders `packages/server/test/signup/` and `packages/server/test/billing/` were not run, because no source file changed; the builder's "65 older files pass unchanged" is checked for the 12 files below only.
- No browser suite was run; no screen changed.

## Commands run

Each under `flock /tmp/heavy.lock`, output in `.tmp/`.

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/signup/price.test.ts` (as built) | exit 0, 22 tests |
| the same, once for each rule taken out (table above), with `billing/checkout-price.test.ts` where the rule is in `checkout.ts` | as in the table; every file restored after its run |
| `pnpm test packages/server/test/signup/price.test.ts` (with the added tests) | exit 0, 29 tests |
| `pnpm test` of `signup/{price,sale,terms,signup}.test.ts`, `billing/checkout-price.test.ts`, `tools/kpi/test/plans.test.ts` | exit 0, 6 files, 115 tests |
| `pnpm test` of `signup/{trial,trial-cardless,start-values}.test.ts`, `billing/{checkout-tenant,checkout-once,signup-checkout-once,prices,signup-purchase,own-plan}.test.ts` | exit 0, 9 files, 176 tests |
| `node tools/kpi/plans.mjs --only KOF3 --gate` (as built) | exit 0, 200 of 200, 28 times `terms_changed` |
| the same with two rules taken out, one at a time | exit 1: 135 of 200, 195 of 200 |
| `pnpm typecheck` in `packages/server`; `tsc --noEmit -p tools` | exit 0 |
| `biome check` of the changed files | exit 0 |
| `pnpm check` | exit 0 |

The readings of these KPI runs were not kept: `autobuild/kpi.json` and `docs/KPI_LOG.md` are as the builder left them. A whole `pnpm verify` was not run. No server was left running, nothing was committed or pushed.
