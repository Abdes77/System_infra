STATUS: DONE

# TOF3S03a · The last place of an offer goes to one person: the database

The first of two parts of S03. The database counts a place from the moment a signup with a card gets the offer, and not only when its company is made. Part b is the server (`signup.start`, ending a person's earlier page, `terms_changed`) and KOF5; it waits for TOF1S09a and TOF2S06.

Red first: packages/db/test/platform/offer-places.test.ts: 17 of 17 failed without `4242`, as a place was counted only after the payment and the two new functions did not exist.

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
- **Setting another offer gives a place back** that the signup held. The brief does not name the case.

Deploy: one additive migration, `4242_offer_places.sql`, before the new server. A server of before calls `signup_set_offer` as it does and then holds places too; it cannot end a person's earlier page, so whoever starts again within 100 minutes on an offer with a limit and a card goes on without the trial, as for an offer that is gone. So this part is not released without part b.

Whole run: owed, shared with the next reviewed steps.

Not verified: KOF5 and everything that needs the payment page (part b).

## Closing block

```ts
signup_set_offer(signupId, offerId)   // OFFER_NOT_VALID: also no free place, or signup_offer_mine names one
signup_offer_mine(signupId, offerId): string[]      // the same user's other started signups that hold a place
signup_offer_release(signupId): boolean             // false: held none, or paid
// Part b: end the page of each id, release it, end it once more, then signup_set_offer once more.
// PAGE_LIFE_SECONDS + PAGE_STEP_SECONDS + 30 minutes = platform.offer_hold_time(): part b compares them in a test.
```
