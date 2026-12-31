# TOF3S03 · The last place of an offer goes to one person

Depends on: nothing of this plan. In `main`: TOF1S06, TOF1S09a, TOF2S06. Requirement Q42.305; `docs/HUMAN_TODO.md` 1.TUI08-7.

**Touches: money and sign-up. An independent review that did not see the work is required.** Permissions and tenant isolation: no.

## Outcome

Staff who set "10 times" get at most 10. Whoever has a payment page with the offer open has its place; the next person is told that the offer is gone before they enter a card, not after.

## How this step is worked

- What the permission check refuses stays refused: stop that action, name it in the report, do not reach the same change another way. Source files by Edit and Write, never by a script that writes their text.
- The repository is public: no secret, no person's address, no account of how a limit could be passed, in code, tests, reports or commit messages. People are "they".
- Stripe is the stand-in only (`tools/stripe-mock`). Nothing is bought, no key is asked for, no lookup key is moved, nothing goes online.
- **Tests first:** write them, see them fail for the right reason, then build. The report has a line `Red first: <file>: <what failed>`.
- Long runs detached, output in `.tmp/`. Your runs: the new tests, `pnpm test packages/db/test/platform/`, `pnpm test packages/server/test/signup/ packages/server/test/billing/`, typecheck, lint, check. The gate runs the tests of the touched packages.
- **This is a third step: the whole `pnpm verify` runs once, detached, on your final tree**, and the report has the line `Verify: exit 0 in <seconds> s`. When the track session has GitHub run it instead, it writes `Whole run: GitHub run <number>, every job green at <commit>`. The reviewer does not repeat it.
- `autobuild/SPEC.md`, this brief and the code disagree about a name: the code of `main` is right. They disagree about a rule: `STATUS: BLOCKED` with the case.

## Read

- `autobuild/SPEC.md`: Q42.305, KOF5, "Where the track starts"
- the newest bodies, by `git grep`, of `trial_offer_resolve`, `signup_set_offer`, `signup_mark_trial`, `tenant_take_offer` (TOF1), `provision_tenant` (3111, unless a later one is in `main`), `plan_by_offer` and `signup_plan_by_offer` (5986); how TOF1 keeps `uses` equal over a family
- `packages/server/src/procedures/signup.ts`: `soldTo`, `storeOffer`, `start`, `status`, `verify`; `billing/{checkout,open-checkout}.ts` with the head comment of the second
- `packages/server/test/signup/{support,trial,trial-cardless,resume}.test.ts`; `test/billing/signup-checkout-once.test.ts`; `packages/db/test/platform/` of TOF1S06 (20 at once)

## Owns

- `packages/db/migrations/platform/4242_offer_places.sql` (new); `packages/db/src/{contract,platform-api}.ts`, `src/schema/platform.ts`; `packages/db/test/client-role.extras.json`; `packages/db/test/platform/offer-places.test.ts` (new)
- `packages/server/src/procedures/signup.ts`; `billing/{open-checkout,index}.ts`, only to end a signup's own page and to say when it ends; `billing/checkout.ts`, only the look at the hold right before a page is made
- `packages/server/test/signup/last-place.test.ts` (new); `packages/server/test/isolation-inputs/platform-api.ts` and `test/isolation/{client-functions,platform-api}.test.ts`, rows only
- `tools/kpi/plans.mjs`, `tools/kpi/test/plans.test.ts` (KOF5); `docs/HUMAN_TODO.md` 1.TUI08-7; one line at the end of `docs/DECISIONS.md`

## Do not change

- `provision_tenant`, the two functions of 5986, `billing/events.ts`, the length of a payment page, what is answered for an offer that is gone.

## Interfaces

- **First a test of what is there:** a purchase with a card raises `uses` on every row of the family, not only on its version's. When it does not, TOF1's rule is broken: repair it in `4242` by a trigger, and say so.
- **`signups.offer_held_until timestamptz`**, null: holds nothing. An index on `(trial_offer_id)` where it is set. Set and past: the hold is over; it is never set back to null. A `started` signup holds until this time; a `paid` one whose column is set holds until it is `provisioned`, whatever the time says: a payment whose company is made late has its place.
- **Free places** in one function `platform.offer_places_left(family, without_signup)`, null for no limit; revoked from everybody, called by the four functions below. `platform_api` functions keep their names, arguments and columns:
  - `signup_set_offer`, called right before the page is made: for a version that needs a card in a family with `max_uses`: the lock on the family's first row, then the count without this signup. None left, or another started signup of the same user holds a place of the family: `OFFER_NOT_VALID`. Else the version and `offer_held_until` = now + the page's longest life + 30 minutes. A version without a card holds nothing.
  - `signup_mark_trial`: its lock as TOF1 has it; places held by others count as taken.
  - `tenant_take_offer` (TOF1): its lock as TOF1 has it; places held by signups count as taken.
  - `trial_offer_resolve`: the same count without a lock; holds of the caller's own address are left out, so that starting again finds the offer.
- **Starting again.** New `platform_api.signup_offer_mine(signup)`: the other started signups of the same user that hold a place of the same family. When `signup_set_offer` refuses and there is one, the server ends that page at Stripe (`endSignupCheckout(signupId)` in `open-checkout.ts`: expire, and read again when Stripe says no), then `signup_offer_release(signup)` (the time becomes now), then ends the page once more, then asks once more. A page that was paid in that moment keeps its place, and the person hears today's answer for a payment on its way.
- **A page in the making while its place is taken over:** `endSignupCheckout` also raises the version of the stored session (`signup_checkout_store` with null), so a page being made at that moment is not stored and not handed out; and right before a page is made (`mayMake`) a signup whose `offer_held_until` is set and past is refused as for an offer that is gone. The second ending above catches a page that was stored in between.
- **No page was made** (Stripe failed, the plan or its price went): `signup.start` gives the place back before it answers.
- **The place was lost between the comparison and `signup_set_offer`:** with `seen`, `terms_changed`: no code, no page, and the signup left behind is never started. Never a page that charges at once in place of the trial that was shown. A client that sends no `seen` goes on as today.
- **A plan that is not public** is opened by `plan_by_offer` (5986), which does not know held places and cannot be replaced here. So `soldTo` sells such a plan only together with the campaign or prospect offer that opens it: does `trial_offer_resolve` give none, `terms` and `start` answer as for an unknown plan.
- The page's end and the hold come from one constant: the SQL takes the time as it is stored, the server passes none. A test compares the two numbers.
- Nothing is held for a signup without an offer or with an offer without a limit, and such a signup takes no new lock.
- **`docs/HUMAN_TODO.md` 1.TUI08-7** is rewritten in plain words: the last place goes to one person; an offer you end stays payable for whoever has its page open, at most 70 minutes; what remains (Q42.305, last point).
- **KOF5:** 50 people at once, one place, 20 rounds, half of them with a card at the stand-in, where every page that was handed out is paid.

## Done when

- `offer-places.test.ts`, 20 connections at once at one place: exactly one holds it; two versions of a family share their places; a rolled-back transaction gives its place back; a hold that ran out is free; `paid` counts, `provisioned` does not count twice; no `max_uses`: no lock is taken (seen in `pg_locks`)
- `last-place.test.ts`: two people, one place, with a card: one page with the trial, the other gets the answer of an offer that is gone, before any page; the first lets the page run out, the second gets the place 30 minutes later; the first pays: the count is right
- `seen` shows the trial and the place is lost before it is stored: `terms_changed`, nothing at the stand-in; a plan that is not public with every place held: `terms` and `start` answer as for an unknown code
- one person starts with places to spare, twice and twice at once: one place held, one page payable, also when the first page is made between each two parts of the taking over (through hooks); a page that could not be made leaves no place held
- a signup `paid` whose company is made an hour after its hold ran out: its place was not given away
- two versions of one family: a purchase provisioned while another person starts, 20 rounds: no deadlock, no payment left behind
- one person starts twice with another number of users: one page is payable, one place is held; the first page was paid meanwhile: no second one
- without a card: a place held by a page counts, at `verify` and for `billing.takeOffer`; the last place at `verify` goes to one
- KOF5: exactly 1 in 20 of 20 rounds; the report has `KOF5: <reading>`
- a new database migrates from nothing, and so does one that has 59xx already
- `docs/HUMAN_TODO.md`, `docs/DECISIONS.md` (`- TOF3S03: ...`), and the report `autobuild/reports/TOF3S03.md` with `Red first:`, `KOF5:`, `Verify:` or `Whole run:`, `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

You did not see the work. Can two payable pages with one place exist, by any order of start, verify, expiry, payment and a late event? Can somebody hold places without end, or keep others out for longer than one page? Do two signups of one family ever wait for each other in opposite order, also with `provision_tenant`? Is a person who paid ever refused the trial they were shown? Does an old server beside the new one break the count? Repair with a test.

## Out of scope

- Shortening a page, ending pages when staff end an offer, telling staff that an offer is used up, an offer's price (S04).
