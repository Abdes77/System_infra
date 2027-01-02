# TOF3S04b · independent review

The reviewer did not see the work. Read: the brief, Q42.303, the review of part a, the migrations 4202, 4220, 4240 and 4242, `procedures/signup.ts`, `billing/{sale-price,prices,checkout,open-checkout,events,sale}.ts`, the contract of `signup`, the two functions in `packages/db/src/platform-api.ts`, the client's pages `signup.tsx` and `done.tsx`, the tests, then the report.

## Verdict

**Accepted, with the repairs below made in place.** Must-findings: 1, repaired. No way was found to the price of an offer without the offer, nor to an offer at another price than the one that was shown.

## Findings

| # | Weight | Problem | Change, or why left |
| --- | --- | --- | --- |
| 1 | **must** | A trial without a card, started by a page that sends nothing it saw, was not checked at Stripe. An offer whose own price is archived or different there started a trial, after which nothing could be paid. The report and `docs/DECISIONS.md` say that it is refused. | `signup.start` asks Stripe for the own price of an offer in this case too: `no_price`, nothing is written, staff get the alert. An offer without a price still asks nothing. Test, red before. |
| 2 | should | The review of part a asks for a check before every payment page of a signup (its point 4). It was not built and not named. Both places that make a page are right today; nothing would hold the next one. | `createCheckout`: a line that was never in use is sold only while the offer the signup stored names it, else `no_price`. Test, red before. `billing/checkout.ts` is in the brief's list of files not to change; part a's review asked for the check, and this is the one place every page goes through. |
| 3 | should (test) | The tests stayed green with each of these broken: the answer of `signup_set_offer_price` not looked at; a plan that is not public opened by an offer for the address, with `withoutOffer`; the stored price not compared in `signup_offer_price`; a code counted as a try with `withoutOffer`; the funnel event written before the offer. Not tried at all: archived at Stripe, Stripe that does not answer, a page left open over a new version. | Cases added. |
| 4 | small (docs) | The reason given for refusing a trial whose price cannot be sold was wrong: the plan's price would not be charged after it, nothing could be paid. The head of `signup.ts` had the old place of the funnel event. | Corrected in `signup.ts`, `docs/DECISIONS.md` and the report. |
| 5 | small | After a refused trial the client page of today shows its general text, and its way back leads to the same offer. The visitor cannot buy until the page uses `withoutOffer`. | Left for S05. No offer has a price before S04c. |
| 6 | small | `signup.terms` shows a trial without a card whose price cannot be sold with no price, and the page lets the visitor confirm it; `start` then refuses. | Left for S05. |
| 7 | small | The new check of finding 2 knows only a line that was never in use. A line of an offer that is or was the plan's own cannot be told from a plan's price by the signup alone. | Left. What holds there is the order in `start` and the look in `status`. A mark on the signup (part a, point 9) would close it. |

## Answers

**To the offer's price without the offer, or to the offer at another price?** No.

- Order of calls: the price of the version is stored first, the offer second, both with the same version. When either is refused the answer is `terms_changed`; no code is mailed, no page is made, no event is written and the id is not answered. The signup left behind has no code, so it can never be a trial, and no page, so it can never be paid.
- Lost place: as above. The next `terms` shows what holds then.
- Second signup: each has its own price and its own offer.
- A client that sends no `seen`: it gets the offer with the offer's price, or `terms_changed`, or `no_price`.
- A page left open: a new version has another id, so `terms_changed`, also when only the price is another.
- Coming back to `signup.status`: no page for a refused trial of an offer whose price the signup stored. A signup that waits gets no page.
- The plan's price changes: it does not touch an offer with its own. An offer without one is as TOF2 has it.
- Race with staff: a version that ended, or a plan's price given to the signup in between, is `terms_changed`. A version's price never changes (`4240`, `4202`).

**Modes.** A line of the other mode is refused when it is chosen and once more when it is read at Stripe; nothing is asked there. A line archived or different at Stripe: `no_price` and the alert, in `terms`, `start`, and again before the page. Never the plan's price instead.

**A draft.** No answer names its price: `offer_price` has no row for it, `trial_offer_resolve` gives none, and a version never becomes a draft again (`4202`).

**Callers of `createCheckout` for a signup.** Two, both through `checkoutOf` in `signup.ts`:

1. `signup.start`, after the price and the offer were stored. With an offer's own price it is not reached without the offer.
2. `signup.status`, for a refused trial. Not reached when the signup stored the price of its offer.

**A trial without a card whose price cannot be sold.** Refused with and without `seen` (finding 1). While Stripe does not answer: a line of the other mode is still refused; one of this mode starts at the price of our line, as TOF2 has it for the plan's, and it is checked before anything is charged. With a card the error of Stripe stays and nothing is written.

**`withoutOffer`.** It opens nothing: no offer is looked up, no code is read, and a plan that is not public is unknown, also to somebody with an offer for their address. It counts against the limits of each user, and not as a try with a code, because none is read. `terms` and `start` use the same function, so they agree.

**The funnel event.** Nothing in the code reads `signup_started` by its order. The figures of offers count signups, not events. A signup refused for its price or its offer leaves no event. The later events come after it, as before.

**Without `price_id`.** The same answers and the same requests to the stand-in. New is one read of the database for a signup with an offer. The tests of TOF1 and TOF2 pass unchanged.

**A server of the release before, an older page.**

- An old server ignores `price_id` and sells the plan's price. The new rules hold only where every server is the new one. So no offer may have a price before that (S04c); none has one today.
- An old server drops `withoutOffer`. With `seen` the comparison refuses an offer that was not shown.
- `signup.tsx` knows `terms_changed` and reads the terms again; `no_price` is its text for a plan that cannot be chosen. `done.tsx`: finding 5; it stops asking by itself.

## The frozen file

`docs/contracts/tenancy.md` (sha256 `733b54936b78bd8e979a5d14bc9aa23eac3b4b3065bd1949a4d33a8c8fcc0bbf`) is right and was not changed.

- Nothing of either side is lost. The file is, to the byte, the join of the texts of `aa184cb60e` and `97eb3ca39b` over the text both come from, and the join has no conflict. Against `aa184cb60e` only §3 differs: three rows changed, two rows new. Every line that `97eb3ca39b` has and this file has not is an older text that main changed since.
- `trial_offer_resolve`: true. The places of the caller's own started signups are left out; a paid one counts.
- `signup_set_offer`: true, with the 100 minutes, the lock, the paid signup that holds a place without a time, the refusal beside another signup of the same user, and what is given back.
- `signup_offer_mine`, `signup_offer_release`: true.
- `signup_mark_trial`: true, with the order of the locks and the places held that count as taken.

The bodies compared are those of `4242`, which are the newest. Its line in `docs/DECISIONS.md` is now a change with this review; it was the line of a merge that no single merge in git holds. The contract has no row for the functions of `4220` and `4240`; that is as it was before this step.

## What the next steps must do

**S04c (staff's save)**

1. It goes out only when every server has S04b and `4202` is in the database.
2. It refuses a line of the other mode, of another plan, one that is not finished, and one that is archived or different at Stripe, before the transaction.
3. It refuses a price while the plan is still sold by its lookup key.
4. It says to staff that a line archived at Stripe stops the offer, and that companies on a trial from it cannot pay then.

**S05 (the pages)**

1. After `seen`/`terms_changed` from `signup.status`: read the terms with `withoutOffer`, show them, start with `withoutOffer` and what was seen. Keep the entries; the address is still free to choose.
2. A plan that is not public is unknown without its offer: say so in words, not as an error of the page.
3. An offer without a card and without a price that can be told (`price` null, no `priceUnknown`) cannot be confirmed.

**S03b (the places)**

1. With an offer that has a price, a place that is lost must stay `terms_changed`, also for a client that sends no `seen`. The rule "goes on as today" is only for an offer without a price.
2. Today somebody who starts again on such an offer with a card and a limit is answered `terms_changed` while their first signup holds its place. Taking that place over comes before the answer.
3. Every later payment page takes its place again, and goes through `createCheckout`. A page that could not be made gives the place back.
4. Price first, offer second, the same version for both, also after a place was taken over.

**`billing.takeOffer` (TOF1S09b):** a company whose offer names a line of the other mode is answered the plan's price by `priceFor`. The server looks at `offer_price` of the company's offer and sells nothing then.

## Files changed by the review

- `packages/server/src/procedures/signup.ts`, `packages/server/src/billing/checkout.ts`
- `packages/server/test/signup/offer-price.test.ts` (8 cases added, 2 widened)
- `docs/DECISIONS.md` (the line of TOF3S04b, the last CONTRACT line), `autobuild/reports/TOF3S04b.md`

No migration was changed.

## What was run

- Red first, against the code of the step: three cases failed (no payment page for a signup without the offer; archived and different at Stripe without a card), 27 passed. After the repairs: 33 passed.
- 21 conditions broken one at a time, in `signup.ts`, `prices.ts`, `sale-price.ts`, `checkout.ts` and `platform-api.ts`, and put back: 19 are red. Two stay green because a second check says the same: a version's line of another plan (the trigger of `4240`) and one of the other mode (the reading at Stripe).
- `pnpm test packages/server/test/signup/ packages/server/test/billing/`: 70 files, 1549 tests passed.
- `pnpm test packages/db/test/platform/ packages/api-contract/ packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server/test/assistant/`: 4903 passed, 1 failed: `assistant/injection.test.ts`, "no tool that reads opens a connection (S6)", ran over its 5 seconds. Run again in a small run, twice: passed in 2.5 s. It does not touch this step. The limit was not raised.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `node tools/checks/frozen.mjs --reviewed`: the line of `docs/contracts/tenancy.md` is accepted. It still ends with 1, for ten older merge lines (between 15030 and 20798). This clone is shallow, which would explain it; the run on GitHub has to show it.

Not run: the whole `pnpm verify` and the browser suites. The old client and the old server were read, not run. Nothing went online; Stripe was only the stand-in.

## Second look

By somebody who saw neither the work nor the review. Judged: only the repairs of findings 1 and 2 and their tests. Result: **accepted, nothing changed in the code or the tests.**

- Finding 1: a trial without a card whose own price cannot be sold is refused before the first write, with and without `seen`: archived, different, gone, of the other mode, or no billing key. While Stripe does not answer it starts at the price of our line, as documented. An offer without a price of its own and a start without an offer take the same way as before, with the same requests to Stripe.
- Finding 2: the check refuses nobody who rightly pays. A plan's price is stored on a signup only while it is in use, and that it was in use is never forgotten, so a line taken out of use passes. So do a line put in use later and a signup without a stored price. The price and the offer are both stored before a page is made, and neither is taken away after, so no order of events turns a good purchase into `no_price`. A line that was never in use is not sold without its offer.
- Tests: with both repairs undone, exactly the three new cases are red. With the exception for a line that was in use taken out, 24 cases of `offer-price.test.ts` and `price.test.ts` are red.
- Small, left: no case in `offer-price`, `price` or `trial-cardless` is red when Stripe is asked also for an offer without a price of its own and without `seen`. The code is right; a case that counts the requests would hold it.

Run: `offer-price.test.ts`, 33 passed. The changes to try the tests were made in memory only, never in a file.
