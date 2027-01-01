# TOF3S03b · independent review

The reviewer did not see the work. Read: the brief, Q42.305 and KOF5, the reports of S03a, S03b and S04b, the migrations 0640, 3111, 4201, 4242, 4243, 4244, 5981 and 5986, `billing/{places,open-checkout,checkout,sale}.ts`, the paid path of `billing/events.ts`, `procedures/signup.ts`, the signup page, the tests and the KPI, then the documents.

## Verdict

**Accepted, with the repairs below made in place.** Must-findings: none. The count, the locks and the limits are right. The taking over of one's own place had two endings of the page with the giving back between them, and a stop there was not safe; it has one ending now, in a safe order. A plan that is not public did not have the same answer for every reason.

## Findings

| # | Weight | Problem | Change, or why left |
| --- | --- | --- | --- |
| 1 | should | Taking over one's own place: page ended, place given back, page ended again. When the server stopped or the payment service fell silent after the giving back, a page of the signup before that was stored in between could be paid and had no place, and the next start did not find it. | `signup_offer_close` (`4243`): the signup is closed first, so `signup_place_lost` refuses every new page while the place still counts. Then the page is ended, once, then the place is given back. Wherever it stops the place is held, and the next start goes on from there. Four tests, two red before. |
| 2 | should | A payment that was applied whole between two questions of `endSignupCheckout`: it forgot the stored session of a signup that was paid and answered "nobody can pay". The second ending hid it from the answer. | It asks once more whether the signup was paid before it forgets a session that is complete. Test, red before. |
| 3 | should | A plan that is not public with every place held, beside an offer for the whole plan: `terms` showed the plan and that offer, and `start` refused, or mailed a code that could start nothing. It stood under "Known, and left"; the brief asks for the answer of an unknown plan. | `openedByOffer` in `procedures/signup.ts`: such a plan is sold with the campaign or prospect offer that opens it or is unknown. Two tests, red before. |
| 4 | should | The same plan, asked for with a number of users outside its bounds: the bound was answered while the places were held, and "unknown" for a wrong code. And without a named plan the answer was `unknown` in place of `standard_unavailable`. | The offer is looked at before the seats are judged, so there is one answer. Test for the seats, red before; the second has no test of its own, because the tests share the standard plan. |
| 5 | should (text) | The refusal at the limits said "Too many signups with this offer": wrong for a person, who is counted over all offers, and it told somebody who had begun none that others had, with this offer. | "There are too many unfinished signups from you or from your internet connection. Finish one you began, or try again in two hours." |
| 6 | small (docs) | `HUMAN_TODO` 1.TUI08-7 did not say what remains (Q42.305, last point), and its time was counted from nowhere. | Both said in plain words. |
| 7 | small (docs) | The report said an old server makes no second page. It does not look at the place before it makes one. | Said in the report. The runbook already asks that no such offer is open while the servers change. |
| 8 | small (test) | A test expected that a page made between the two endings is handed out and then ended. | It now asks that this page is never made. |
| 9 | small | Between the giving back and the taking, two statements, another person can get the place of whoever starts again. They are told that the terms have changed. | Left: the brief's design; no page is ever without a place. |
| 10 | small | `offer_held_ip` is never emptied. It is a keyed hash, as `trial_uses.ip_hash` is, and is kept as long as the signup. | Left: the same rule as there. |

## Answers

**Two payable pages with one place?** No, in every order looked at. A start reads the version, then looks at the place, makes the page, and stores it by the version it read. The taking over closes, then raises the version.

- The start read the version before it was raised: its page is not stored, is ended and was given to nobody. Stored a moment before: the ending reads and ends it.
- It read the version after it was raised: the signup was closed by then, and the look refuses.
- Paid while it is being ended: Stripe does one of the two. Paid: the place stays held, the answer is `payment_processing` or `already_paid`, no second page.
- A stored session that Stripe does not know (404) or that is another owner's: nobody can pay it here; the version is raised all the same.
- Stripe silent: the start fails, the page before can still be paid and has its place.
- The server stops: before the closing nothing changed; after it the place is held, until its time or the next start.
- Idempotency: the key holds the version, so a key of before answers a page that can no longer be stored.
- A late event: the signup is `paid` and counts from then on. More than 30 minutes after the page's end its place may be somebody else's: Q42.305 accepts it, and it is written down.
- An old server beside the new one: finding 7.

**The limits.** Counted under a lock of the person and one of the address, after the place was taken, in one transaction; each lock is red when broken. Who paid frees theirs, starting again is no second one, and a request without an address is counted for its person alone. Who starts again while their connection is at its limit gives theirs back first.

**The order of locks.** Signup, person, address, family. The two in the middle are taken by `signup_take_place` alone, which then waits for the family only. `provision_tenant` (signup, hostname, family), `signup_mark_trial` (signup, family, its two own locks), `tenant_take_offer` and staff's save never wait for a signup, person or address while they hold a family. `signup_offer_close` and `signup_offer_release` take one row and nothing after it.

**Paid, and refused the trial?** No. The trial stands in the page at Stripe, and making the company asks for no free place. **Shown a trial, and charged at once?** No: with `seen` it is `terms_changed` before any page (red when broken). Without `seen` it goes on at the plan's price, as the brief says, unless the offer has a price of its own: then `terms_changed`.

**The place after a failure.** Given back when no page could be made. The signup of that start was sent to nobody, so nobody can have paid it, and `signup_offer_release` changes nothing for one that is paid. A page that was handed out never comes by this way.

**`signup_place_lost`.** Right for none held (false), held, given back, closed, paid (false). It uses the clock of the database, the page's end the one of the server: up to 30 minutes of difference and waiting are covered, and at a page's making at least 70 minutes of the place are left.

**What an answer tells.** Nothing about places, numbers or persons. A place that is held reads like an offer that is gone.

**KOF5** is a real measurement: the app's own procedures, a database of its own, the answers and the count of uses compared, each page paid. It runs in one process.

**Cost.** A start without an offer, or with one without a limit: one more question by primary key right before the page (`signup_place_lost`), and no lock of 4242 or 4243. A plan that is not public: two more questions. Both indexes of `4244` are used (seen on 40,000 signups, under 1 ms each).

## What the next steps must do

1. Whoever ends a signup's page closes the signup first: `endSignupCheckout` counts on it.
2. Every new way to a payment page of a signup goes through `createCheckout`, which looks at the place.
3. S05: `signup`/`too_many_unfinished` keeps its text; show no number of places held to visitors.
4. The final join: `docs/contracts/tenancy.md` has no rows for the functions of `4243` (`signup_take_place`, `signup_place_lost`, `signup_offer_close`). Add them with the record.

## Files changed by the review

- `packages/db/migrations/platform/4243_offer_hold_limits.sql`, `packages/db/src/{contract,platform-api}.ts`, `packages/db/test/client-role.extras.json`, `packages/db/test/platform/offer-places.test.ts`
- `packages/server/src/billing/{places,open-checkout}.ts`, `packages/server/src/procedures/signup.ts`
- `packages/server/test/signup/last-place.test.ts`, `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/{client-functions,platform-api}.test.ts`
- `packages/i18n/locales/{en,ar-XB}.json`
- `docs/{HUMAN_TODO,THREAT_MODEL,DECISIONS,KPI_LOG}.md`, `autobuild/reports/TOF3S03b.md`

`4242` and `4244` are unchanged.

## What was run

On the final tree, in databases made anew:

- `packages/db/test/platform/offer-places.test.ts`, `packages/server/test/isolation/{platform-api,client-functions}.test.ts` and `packages/server/test/signup`: 20 files, 1387 tests passed.
- `packages/server/test/billing` in two parts: 653 passed and 1 over its 5 seconds (5,018 ms, `end-refused.test.ts`, which this step does not touch, on a machine with twice as much to do as it has processors); alone, that file passes, 29 tests. The second part: 691 passed.
- `packages/db/test/contract`, `packages/i18n`, `apps/client/test/signup-{offer,terms}.test.tsx`, `tools/kpi/test/plans-places.test.ts`: 11 files, 1752 tests passed.
- `node tools/kpi/plans.mjs --only TOF3-KOF5`: 20 of 20 rounds, target met.
- Types of `packages/db` and `packages/server`: exit 0. `biome check` on every changed file: nothing to fix.
- `node tools/verify.mjs --only check`: red for `frozen` alone, the record of `docs/contracts/tenancy.md` that comes with the final join.
- Red before the repair: 6 cases of `last-place.test.ts`.
- Conditions broken one at a time, each red: 11 in the server (closing, order of closing, ending and giving back, the look after a complete session, the version, the look before a page, giving back after a failure, `terms_changed`, taking again, the address, the two rules of a plan that is not public) and 6 in `4243` (the two locks, and four of the closing). The step's own mutations of `4242`'s count were not repeated.

## Not verified

- Two servers on two machines, and an old server beside the new one: read, not run.
- The real payment service: the stand-in only.
- The answer `standard_unavailable` of finding 4: read, no test.
- The whole `pnpm verify` and the browser suites.

No frozen contract file was changed by the review.

## Second look

By somebody who saw neither the work nor the first review, after the places of a day (6 by one person on one offer, 60 from one address) and `signup_offer_undo` were added and `endSignupCheckout` was joined with `endSession`.

**Accepted, with one repair made in place.**

| # | Weight | Problem | Change |
| --- | --- | --- | --- |
| 1 | should | Somebody who started again over a limit (changed the seats once more than one may in a day, or came to a connection that is full) lost the payment page they had: their place was taken over first and the limit said after it. They were told to finish a signup whose page had just been ended. | `4243`: who holds a place of the offer already is counted before it is taken over, and keeps place and page (`offer_takes_over_limit`, used before and after the taking). Three tests, red before. One line of a test of the day's count expects `OFFER_HOLDS_LIMIT` now where it expected `OFFER_NOT_VALID`. |
| 2 | small (tests) | No test went red without the 24 hours of an address, the signup itself left out of its address's count, an own place left out of those held at once, and `started` in `signup_offer_undo`. The ending of a page that is unknown, run out, complete without a subscription or paid in that moment had none at this place. | Cases added. |
| 3 | small (docs) | The runbook quoted a text the page does not say; the threat model left `signup_offer_undo` out of the functions to narrow. | Corrected. Three places say less. |

**Undo beside a taking over:** in every order the start that gives back has handed out no page, `signup_offer_undo` changes nothing for a place that was given back or paid, and no page that somebody can pay is without its place. When it falls between the two questions of `takePlace`, the other start is told that the terms have changed although the place is free again: left, the next try gets it.

**`endSignupCheckout` after the join:** paid, paid in that moment, complete without a subscription: refused, the place stays. Unknown or run out: a new page. The payment service silent: nothing is given back.

**Cost:** 100,000 signups, both indexes of `4244` used: 0.1 ms for a person and an address that are new, 11 ms for an address with 10,000 signups. The locks last as long as the one call.

**Conditions broken, each in the file itself:** 25 in `4243` and 8 in the server. All red on the final tests but one, the first look of `endSignupCheckout` whether the signup was paid: the look after the session says the same.

**Left:** a payment whose event is late counts as unpaid until the event is here. KOF5, the billing suites beyond the two named below and the browser suites were not run again.

**Runs on the final tree:** `packages/server/test/signup`, `offer-places.test.ts`, the two isolation files, `signup-checkout-once.test.ts` and `checkout-once.test.ts`: 22 files, 1,533 passed. `packages/db/test/contract/{platform-api,client-role}.test.ts`, `packages/server/test/isolation/client-role.test.ts` and `apps/client/test/signup-offer.test.tsx` passed. Types of `packages/db` and `packages/server`, `biome check` on the changed files and the check `frozen`: nothing wrong. `start-values.test.ts` fails when it is the first file on a database made anew, because the feature keys are not there yet, and passes once they are: it is older than this step and was not changed.
