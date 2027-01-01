STATUS: DONE

# TOF3S03a · The last place of an offer goes to one person: the database

The first of two parts of S03. The database counts a place from the moment a signup with a card gets the offer, and not only when its company is made. Part b is the server (`signup.start`, ending a person's earlier page, `terms_changed`) and KOF5; it waits for TOF1S09a and TOF2S06.

Red first: packages/db/test/platform/offer-places.test.ts: 17 of 17 failed without `4242` (23 after the review), as a place was counted only after the payment and the two new functions did not exist.

## What was added

- `4242_offer_places.sql`: `signups.offer_held_until`; `platform.offer_hold_time()` (100 minutes) and `platform.offer_places_left(family, without_signup, without_email)`, both for nobody but the functions of this file; `signup_offer_mine`, `signup_offer_release`; `signup_set_offer`, `trial_offer_resolve`, `signup_mark_trial` and `tenant_take_offer` replaced.
- The wrapper and its types, the grants, the isolation inputs and their two tests, the rows of `docs/contracts/tenancy.md` and `docs/THREAT_MODEL.md`.

## Done when, of the brief's list, what the database decides

- 20 connections at one place: one holds it; over two versions with room for 5: 5; with and without a card together: never more than the places.
- A transaction that is undone gives its place back; a hold that ran out is free; `paid` counts whatever the time says; `provisioned` is in `uses` and not counted twice.
- A purchase with a card raises `uses` on every version of the family: TOF1's rule holds, nothing was repaired.
- Without `max_uses`, or without a card, nothing is held and no lock is taken (read in `pg_locks`).
- A place held counts at `verify`, for `tenant_take_offer` and for who asks; the address that holds it still finds the offer.
- One person, one place, also with 20 signups at once. Who has paid keeps theirs.
- Provisioning beside others who take places, 20 rounds over two versions: no deadlock.
- A new database migrates from nothing, and one that has the 59xx files of this branch takes `4242` afterwards.

## Deviations

- **`signup_offer_mine(signup, offer)`** and not `(signup)`: a signup that was refused the offer has none stored, so the family is not known from it.
- **`offer_places_left` has a third argument,** the address that asks: `trial_offer_resolve` knows no signup.
- **No index of its own:** `signups_trial_offer_id_idx` of `4241` serves the count.
- **One test of before changed:** `packages/server/test/signup/sale.test.ts`, "the last place of a code, taken twice at the same moment". It held the known limit of `docs/HUMAN_TODO.md` 1.TUI08-7, that both start. Q42.305 takes that limit away: one starts, the other is refused before any payment page. The new test asks for more than the old one.
- **Setting another offer gives a place back** that the signup held. The brief does not name the case.

Deploy: one additive migration, `4242_offer_places.sql`, **only in the same release as part b**, never before it. A server of before does not know that a place is held: whoever starts again on an offer with a limit and a card is shown the trial and then gets a payment page without it. Between the migration and the new server that can last some minutes; no offer with a card and a limit should be open in them.

Whole run: GitHub run 53176813684, every job green at cd6b2c4bf8ab2069166489d55a19b5d2814352ac

Not verified: KOF5 and everything that needs the payment page (part b).

## Closing block

```ts
signup_set_offer(signupId, offerId)   // OFFER_NOT_VALID: also no free place, or signup_offer_mine names one
signup_offer_mine(signupId, offerId): string[]      // the same user's other started signups that hold a place
signup_offer_release(signupId): boolean             // false: held none, or paid
// Part b: end the page of each id, release it, end it once more, then signup_set_offer once more.
// PAGE_LIFE_SECONDS + PAGE_STEP_SECONDS + 30 minutes = platform.offer_hold_time(): part b compares them in a test.
```

For part b, from the review: every later payment page of a signup takes the place again before it is made. For whoever gives staff several versions of an offer: the lock of the family comes before the lock of a row, as the header of 4201 says.

## The gate

Typecheck, lint, check exit 0. `packages/db` and the contracts passed. `packages/server`, all six parts: 36,218 tests passed and one failed, the one named above, which passes as it is now. After the review's repairs: 288 files with 7,473 tests of db, signup, billing, isolation and trials passed.
