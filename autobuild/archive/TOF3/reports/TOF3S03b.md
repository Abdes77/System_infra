STATUS: DONE

# TOF3S03b · The last place of an offer goes to one person: the server

The second part of S03; part a is the database (`4242`). Staff who set "10 times" get at most 10. Whoever has a payment page with the offer open has its place, and the next person is told before they enter a card.

## What was added

- `packages/server/src/billing/places.ts` `takePlace`: stores the offer with its place; whoever starts again takes over their own.
- `billing/open-checkout.ts` `endSignupCheckout`: ends the page of a signup, and one that is being made is not handed out. The signup is closed before (`signup_offer_close`, review), so no page is made for it again.
- `billing/checkout.ts`: no page for a signup whose place was given back or has less left than a page can be paid (`place_lost`).
- `procedures/signup.ts`: `terms_changed` when the place went after the comparison; the place given back when no page could be made; a plan that is not public only with the offer that opens it, in `terms` too, judged before its seats are (review).
- `4243_offer_hold_limits.sql` and two indexes `4244_*`: how many places one person (3) and one client address (10) hold unpaid. `platformApi().signup_take_place`, `signup_place_lost`, `signup_offer_close` (review).
- A text on the signup page for a person who reached the limit, in English and the test language.
- `TOF3-KOF5`: `tools/kpi/plans-places.mjs`, `plans-places.ts`.
- `docs/HUMAN_TODO.md` 1.TUI08-7 in plain words, `docs/RUNBOOK.md` "Places and prices of an offer", `docs/THREAT_MODEL.md`, `docs/DECISIONS.md`.

NOT FROM BLOCKS: none. The signup page is hand-coded since before (it stands before any workspace); this adds one text.

KOF5: 20 of 20 rounds with exactly one of 50 people at the last place; 10 got it with a card and paid, 10 without; 980 were told that it is gone.

Red first: `terms_changed` after a lost place, the page of the same person ended, and the place given back are each shown by a mutation below; the file was written beside the code.

## Mutations

20 of 20 red: 14 in `last-place.test.ts`, 6 in `offer-places.test.ts` (the two locks and the time a page needs only after cases were added). The review broke 17 conditions on its final code, each red: `TOF3S03b.review.md`.

## Deviations from the brief

- **A place is taken over in another order** (review): closed, page ended once, place given back. The brief gives the place back and then ends the page a second time.
- **The limits of one person and one address** are not in the brief; the chain's session agreed to them.
- **`signup_place_lost` asks for the time a page needs**, not only whether the hold is past: a page made late would outlive its place.
- **KOF5 has two halves in time:** a code that is proven takes its place sooner than a page that is made, so with one start for all nobody with a card ever had it. In every second round the codes come over the time in which the pages are made.
- **No lock test beside `pg_locks` of part a:** `4243` adds two locks, only for an offer with a card and a limit.
- **The purchase of two versions under load, the payment an hour late, a trial proven while a place is held** are tested at the functions (`offer-places.test.ts`), the last one also here.

## After the review: places of a day

`4243` also counts the places taken in 24 hours: 6 of one offer by one person, 60 from one client address over all offers, decided with the chain's session after the review. Who paid is not counted, and neither is a start for which no payment page could be made (`signup_offer_undo`, called by `signup.start`). The refusal is the same one, and its text says "try again later". It comes before the own place is taken over, so whoever is refused keeps the payment page they have (second look).

## Known, and left

- Staff do not see the places held yet: the figures of the page of offers, S02 or S05. Until then the query in the runbook.

Deploy: `pnpm db:migrate` before the new servers; `4242`, `4243`, `4244` and this server go out together. The change of servers is short, and no offer with a card and a limit is open in it (the runbook's condition of the release).

Runs, on the join with TOF1S09a before its review: `packages/server/test/signup` and `test/billing` 1,724 passed, and `billing/ended-debt.test.ts` once not started, because it waited too long for a lock of the tests (passes alone); `packages/db/test/platform`, `test/contract` and `packages/server/test/isolation` 7,872 passed; `apps/client/test/signup*`, `packages/i18n`, `tools/kpi`, `packages/api-contract`, `packages/server/test/regions` and `packages/server-admin/test/trials` 2,917 passed and one over its time under load (passes alone); lint exit 0; check exit 0 but for the record of `docs/contracts/tenancy.md`, which comes with the final join. After the review: signup, offer places and the two isolation files 1,387 passed; billing 1,344 passed and one over its time under load (passes alone); KOF5 20 of 20. Whole run: GitHub run 53176813684, every job green at cd6b2c4bf8ab2069166489d55a19b5d2814352ac.

Not verified: two servers on two machines; only calls side by side in one process and, for the database, over five pools.

## Closing block

```ts
takePlace(signupId, offerId, ipHash, deps?): 'held' | 'gone' | 'too_many' | 'payment_processing' | 'has_subscription'
endSignupCheckout(signupId, deps?): CheckoutRefused | null   // close the signup first
BillingError.reason 'place_lost'                       // signup.start: seen/terms_changed
signup.start: VALIDATION signup/too_many_unfinished
platform_api.signup_take_place(signup, offer, ip_hash), signup_place_lost(signup), signup_offer_close(signup), signup_offer_undo(signup)
```
