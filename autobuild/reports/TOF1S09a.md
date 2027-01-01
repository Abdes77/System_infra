STATUS: DONE

# TOF1S09a · An offer without an end

What a customer gains: whoever signs up on an offer without an end has a workspace that goes on, with exactly the features and amounts they were shown, without a card. What they use before they buy is never charged. When they buy a plan, the plan holds from the payment on. Until TOF1S09ab nobody can save or publish such an offer, and the next offer the signup page names can be taken only with TOF1S09b: **S09a, S09ab and S09b go into `main` together** (see `Deploy:`).

## What this step added

- **Migration `platform/5998_offer_state.sql`** (additive): `platform_api.billing_state` from the body of 5990, `platform.meter_note` from that of 0670 and, after the review, `platform_api.offer_get` from that of 4201.
- **One rule for who applies an offer:** `offerInForce` of `@erp/db` (`packages/db/src/offer-in-force.ts`), asked by `applyTrial` (`middleware/allowance.ts`), `jobFeatures` (`packages/jobs/src/account.ts`) and `lockOf` (`shell/locks.ts`).
- **The signup on the server** (`procedures/signup.ts`) **and its contract:** an offer without an end is given like any other; `after` says what really follows; `codeUnused`; `days` of `start` optional; title, text and kinds of the offer in `terms`; the refusal `seats`/`offer_seats`.
- **The signup pages:** "This offer has no end. No card is needed.", no line about a charge, the next offer by its title, a code that was not applied, the step of the code without a word of a trial, and the plain sentence with the way back when an offer is refused and its plan has no price.
- **An offer with a card never allows more users than the seats it sells:** refused at the signup (`seats.md`), and while it runs the smaller of its number and the bought seats holds (`applyTrial` with the bought seats, which were read already).
- **Provisioning that runs again** knows a workspace on an offer without an end as one without a payment (`provision.ts`).
- **Two texts for a module the offer leaves out**, true with and without an end.

NOT FROM BLOCKS: none. No new screen; the signup pages exist and are hand-coded since before (they stand before any workspace and its configuration).

Existing code: none was searched for; the offers, the state and the meter are this platform's own.

## The functions, compared with the bodies before

`billing_state`, 5990 to 5998: the last block alone.

```
<   if v_state = 'trialing' and v_offer is not null then
>   if v_offer is not null
>      and (v_state = 'trialing'
>           or (v_state = 'active' and not v_ever_subscribed and v_trial_ends is null)) then
<      where f.id = v_offer;
>      where f.id = v_offer
>        and case when v_state = 'trialing' then f.days is not null or not v_ever_subscribed
>                 else f.days is null end;
```

`meter_note`, 0670 to 5998: one more case in `trial`.

```
>                 when tb.trial_offer_id is not null and tb.trial_ends_at is null
>                      and tb.past_due_since is null
>                 then exists (select 1 from platform.trial_offers f
>                               where f.id = tb.trial_offer_id and f.days is null)
>                      and not exists (select 1 from auth.subscription s
>                                       where s.reference_id = t.id
>                                         and s.status not in ('incomplete', 'incomplete_expired',
>                                                              'paused'))
```

`offer_get`, 4201 to 5998: `next` also asks for no card, time and uses left, and a plan that is not retired.

"No card" is not asked apart: the check of the table allows no days only without a card (4201).

**The triggers of the meter stay.** The brief asked for two cases first, and to change the triggers only if one is red. Both are green without a change: on an insert the trigger compares a missing old row with the new one, finds a difference each time and notes the company, so the row of the month is closed when the workspace is made.

## Runs

**The gate**, whole, on the pushed commit `16fe832ac92ddba3a833cf9c7926e4249387f88a`; every part exit 0. After it only `autobuild/reports` changed (`git diff --name-only 16fe832ac9`), and `main` was not merged in between (order 1454).

| Part | Test files | Tests |
|---|---|---|
| `tof1-gate.mjs 1/6` | 338 passed | 7 skipped (345) | 7458 passed | 22 skipped (7480) |
| `tof1-gate.mjs 2/6` | 346 passed | 7 skipped (353) | 8968 passed | 13 skipped (8981) |
| `tof1-gate.mjs 3/6` | 347 passed | 5 skipped (352) | 9090 passed | 6 skipped (9096) |
| `tof1-gate.mjs 4/6` | 347 passed | 6 skipped (353) | 9428 passed | 11 skipped (9439) |
| `tof1-gate.mjs 5/6` | 345 passed | 8 skipped (353) | 11546 passed | 16 skipped (11562) |
| `tof1-gate.mjs 6/6` | 346 passed | 7 skipped (353) | 8685 passed | 12 skipped (8697) |
| `pnpm test packages/jobs/ packages/config/ packages/runtime/ apps/ tools/seed/` | 558 passed | 1 skipped (559) | 13921 passed | 3 skipped (13924) |

An earlier gate on `cfbb567d4c` passed in six parts and had one red test in part 3 (1 of 9,096): `write-path/exports.test.ts` wants each export of `@erp/db` listed with its reason, and `offerInForce` was missing there. The entry was added, and as a file of code had changed, the whole gate was run again.

- **Typecheck, lint and the checks** (`node tools/verify.mjs --only typecheck`, `lint`, `check`): exit 0 each, run again after the gate with the reports as they are now.
- **In a browser:** `e2e/signup-trial.spec.ts`, `e2e/signup.spec.ts` and a walk made for this once (see "Not done"): 6 passed. That was before the two commits after `cfbb567d4c`, which changed no code of a page or a server.
- **On the way:** the sets for the seats, the billing stages, the signup and the database, each green on the code of that moment; the gate holds all of them.

## Done when

1. **`offer-state.test.ts`, every answer beside the old body:** 11,520 combinations (four kinds of offer and none, twelve sets of subscriptions, four ends of a trial, four debts, three sets of dates by staff, closed or not, two policies). Equal in every column for everybody but a company on an offer without an end; for that one only features and limits differ: they are added before the first subscription, and gone with it, also where that one is in a trial of its own. A second case compares the meter with `billing_state` over the same ground: the same companies are free.
2. **State `active`, stage `ok`, no date, today and after a year;** `billing_advance`, `billing_notices_claim` and `workspace_end` have nothing for it.
3. **`signup/no-end.test.ts`:** terms, start, code, workspace; no end in the row; nothing at the stand-in; a second one of the same address refused; an offer changed on the way finished as shown; `after` in twelve cases; `codeUnused` the same for six kinds of code, beside an offer for everybody and without one, absent for a code that gives its offer and without a code; the seats of an offer with a card: more, the same, fewer, no number, no card.
4. **`offers/no-end.test.ts`:** features off for a member and for a job, limits over the plan's, `seatsInForce`; paid by `billing.checkout` at the stand-in: the plan holds at the next request that reads anew. The menu is a case of `shell/locks.test.ts`, joining one of `auth/seats-in-force.test.ts`.
5. **Use before the first subscription is never charged:** with and without the hourly pass, in the same month and over the end of one, and after a trial that went on with such an offer. What follows counts as for anybody. `billing-meter.test.ts` is unchanged.
6. **Cancelled and over:** every column of `billing_state` and `workspace_end` equal to those of a company without an offer, also 200 days later.
7. **`trials.offers.save` refuses an offer without an end as before;** no file of `packages/server-admin/src` is changed.
8. **The signup pages:** component tests for no end, a next offer, a code not applied, both directions. Width: see "Not done".

## Tests of before that changed, and the sentence that asks for it

- `packages/jobs/test/account.test.ts`, `packages/server/test/billing-stage/state-rules.test.ts`: design 3.5, "`applyTrial` then applies them whenever they are given, not only in `trialing`."
- `packages/server/test/signup/terms.test.ts`: "an offer without an end is not given yet" becomes the case that it is given (Q42.107). "A wrong, ended, late or used-up code": the answer is the one without a code and `codeUnused` (the brief: "`terms` gets one optional value"); it is still the same bytes for every reason. One row of "limits in force" had an offer with a card for 10 users on 4 seats: refused now (`seats.md`); two rows take its place.
- `packages/db/test/platform/offer-versions.test.ts`: one comment is gone.
- `apps/client/test/shell-entries.test.tsx`, `packages/runtime/test/nav/menu.test.ts`: the new words.
- `apps/client/test/signup-terms.test.tsx`, "a code that gives no offer is said": the brief, "it replaces the guess that `codeGivesNothing` makes today".
- `packages/server/test/auth/seats-in-force.test.ts`: with a card and 2 seats bought on an offer for 3 users the number is 2, not 3 (the rule of orders 1398 and 1410; `docs/DECISIONS.md`).
- `apps/client/test/signup-offer.test.tsx`, "a refusal with its reason": a plan without a price after a refused offer is said in the words the brief asks for ("that it cannot go on").
- Added to, nothing taken away: `shell/support.ts`, `shell/locks.test.ts`.

## An older page during the release

It reads `trial.days` of `start` as a number. Without it the step of the code shows the name of a text in place of the days, and that something differs, beside the button "Start the trial", for the minutes until the page is loaded anew; the code is accepted and the workspace is the right one. Nobody meets it: no offer without an end can be published before S09ab is released. It ignores `codeUnused`, shows its general sentence for `next_offer`, and its general refusal for `offer_seats`.

Whole run: owed until TOF1S09c

Deploy: run `pnpm db:migrate` before the new servers: one migration, 5998, which replaces three functions and nothing else. The code of before works with it: it applies an offer in the state `trialing` only, so for a company on an offer without an end it would leave the plan's features and limits in force until the new server is there; there is no such company yet. No new variable, no start-up check. **Only together with S09ab and S09b:** the signup names the offer a company can go on with, and `billing.takeOffer` comes with S09b. Before the release (`docs/HUMAN_TODO.md` item 7.TOF1-2), look whether an offer with a card allows more users than its plan sells at least; from then on a signup with fewer seats on it is refused, and its offer needs a new version: `select o.id, o.scope, o.code, o.plan_key, o.limits -> 'seats' as users, p.seat_min, p.seat_max from platform.trial_offers o join platform.plans p on p.key = o.plan_key where o.card_required and o.status = 'active' and o.offered and (o.limits ->> 'seats')::numeric > p.seat_min;`

For TOF1S09ab: `billing_state` and `tenant_offer_kinds` answer an offer without an end (kinds tested in `offer-state.test.ts`), and `signup.terms` tells its kinds. Left to it: `kindsKey`, the two refusals `not_yet`, the seats of an offer with a card at save, publish and reoffer (`seats.md`), and the amounts with the small plan. The check on `kindsKey` in the plan's S09a belongs to it (`changes.md`, section 5).

## Deviations

- `packages/server/test/shell/support.ts` and `auth/seats-in-force.test.ts` are not named under "Owns"; each got one option, so that no second copy of their helpers was made.
- `offerInForce` takes the limits as optional, because a job reads the features alone.
- The refusal of an offer with a card is made where plan and seats are judged for both procedures, so `start` reads the offer once more than before.
- `packages/server/src/provision.ts`, `middleware/runtime.ts` and `offer_get` are not under "Owns": the review and the chain session's decision asked for them.

## Not done

- The whole `pnpm verify` and the whole run on GitHub were not run here; the run on GitHub is owed until TOF1S09c (above).
- The width of 360 px is held by no test that stays. A walk through the signup on an offer without an end, up to the workspace, at 360 px and in both directions, found no page wider than the screen. It was made for this once and is not in the repository, because component tests here have no layout. TOF1S09c has the browser test.
- `kindsKey` is TOF1S09ab's.
- Two sentences of `docs/ARCHITECTURE.md` are behind (`applyTrial`, `offer_get`); TOF1S09b puts them right.

## Closing block

- New: 5998; `offerInForce`, `OfferValues` (`@erp/db`); `codeUnused`, `after.kind` `next_offer`, `trial.days` optional, `seats`/`offer_seats` (`signup.terms`, `signup.start`).
- Changed meaning: `trialFeaturesOff` and `trialLimits` of `BillingState` are those of the offer in force, whatever the state.
- For the last reviewer: open the two diffs above first, then `soldTo` and `whatFollows` in `procedures/signup.ts`.
