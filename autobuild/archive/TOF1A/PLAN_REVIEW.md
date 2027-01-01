# TOF1, first half (S01 to S05): review of the plan

One independent review (Opus, high) by an agent that did not write the plan; it read the plan against the code and ran no tests. "Applied" means the plan or the brief says it now.

## Findings

| # | Finding | Decision |
| --- | --- | --- |
| 1 MUST | S03's test of the 11th user was not exact | Applied. S03 tests: the 11th is refused with `SEAT_LIMIT` and both numbers by `members.invite` (`packages/server/src/procedures/members.ts`), also when several invite at once; open invitations count as seats. New step TOF1S03b: a trial that offers more users than its plan holds lets them join |
| 2 MUST | S02: when an offer without a code is lost between comparison and storing (`storeOffer` answers null), `nextStepOf(answer, wanted !== '')` in `signup.tsx` goes straight to the payment page; and `seen` does not carry the card rule | Applied. `nextStepOf` gets `wanted !== '' \|\| shown.offer !== null`, so a lost offer gives `offer-gone`. When `cardRequired` or the days in the answer differ from the terms shown, the page never leaves by itself. A test for each. One DECISIONS line: limits and features changed under the same id are not seen until S06 |
| 3 MUST | S01 did not name the stored keys | Applied. `limits.records` is read from `records.count`, `limits.seats` from `seats`; tested with 10 and 10,000. `description` goes through `storedMap`, as `plans_public` does. With a card, `terms` shows the smaller of the plan's seats and the seats bought unless the offer sets its own (`limitsWithSeats`, then `applyTrial`) |
| 4 MUST | S04 checked a Stripe column that `platform.tenant_billing` does not have | Applied. `auth.organization.stripe_customer_id` is null for the workspace, and `auth.subscription` has no row whose `reference_id` is the workspace |
| 5 MUST | S05 could run the whole browser suite four times | Applied, see (c) |
| 6 | The same tests run several times | Applied. S01: the narrow server and db runs leave the gate, the brief names them as the builder's commands, the four shards belong to the gate. All briefs: "every short command of this step exits 0; the gate runs the long ones". S03: `packages/server-admin/ apps/` is dropped, unless the step changes something they use. S04: the lone run of `signup-trial.spec.ts` is dropped where the next check contains it (the browser time stays measured), and `tools/` becomes `tools/stripe-mock/ packages/server/test/billing/ packages/server/test/signup/` |
| 7 | `e2e/nonpayment.spec.ts` uses the changed button and is in no gate | Applied: in S02's browser check |
| 8 | S01: "the price is asked once per request" is false for a paying start | Applied. Before the first write the price is asked once, for the `no_price` check and the comparison together; `createCheckout` asks again as today, and TOF2S06 closes that. Without `seen` the check stays on `priceObjectOf` |
| 9 | S01: `terms` has no range check on seats | Applied. The check of `signupIssues` moves into a function both call; `terms` answers `seats: out_of_range`. Tests: 0, a fraction, `SEATS_MAX + 1` |
| 10 | S02: nothing is said when a code gives no offer | Applied. The `offerGone` text stands beside the terms at once; a test |
| 11 | S02: `terms_changed` has no way out of the code step | Applied. `refusalOfStart` maps `seen: terms_changed`; from the code step the page goes back to the form, reads the terms again and moves the focus to them; a test |
| 12 | S02: `done.tsx` has a second confirming button | Applied. `trialRefused` says that no trial starts, that payment begins today, and that the payment page shows the price before anything is paid; a test |
| 13 | S03: the lock and the database of the test are not named | Applied. `pg_advisory_xact_lock(hashtext('trial_offer_plan:' \|\| plan))` before looking for an offer, as `trials.offers.save` takes it. The brief writes out how its own database is created, migrated, pointed at and dropped, and how the staff owner is made. `why` says that the lock is written out |
| 14 | S01: the shared buckets now count a signup more than once | Applied. The buckets stay shared (Q42.103); the comment in `signup.ts` is corrected; a test: one signup with a code and three changes of seats stays inside the limits |
| 15 | S04's review is not worth its price | NOT applied: the spec's outline asks for it and a Sonnet build needs a stronger reader. Its question (does the file go red when the terms are missing or a customer is made?) goes into S04's and S05's "For the reviewer" |

## The open points

- **(a) The price in a trial without a card when the payment service is down.** For an offer without a card only: `terms` answers null price and total with the optional `priceUnknown: true`; the page says that the price cannot be shown now and that nothing is charged; `start` still compares the offer's id and its days and skips the price fields. If the service is back at `start` and `seen` had no amount, the answer is `terms_changed` as for any difference. With a card, or without an offer, the error stays. One DECISIONS line. Tests for each case.
- **(b) `4200_offer_get.sql` in S01.** Kept: Q42.101 needs what is left out and the limits, and the client role cannot read them otherwise. One DECISIONS line; the migration of S06 becomes `4201_offers.sql`.
- **(c) The gate of S05.** The builder runs once, detached: the whole `pnpm verify`, K4, K5 and K6, each with its report line. The gate: K1, K2, `frozen --reviewed`, `e2e-gate --reviewed`, typecheck, lint, check, findings and the half's own tests. The whole browser suite is GitHub's run on the pull request's final head (board order 1031), and nothing is reported ready before it is green. The report says "Browser suite: GitHub's run on the pull request" and "Floor: unchanged". The whole recorded run is owed at the close of the track (S10).

## Warning of `validate`

"No step of kind harden": the review of S05 on the strongest tier reads the whole half for sign-up and money, and is that pass.

## After the review

TOF1S03b was added at the chain session's request (one function gives the number of users in force for inviting and joining). It is a sign-in change: reviewed in its step and again by S05's review. The whole `pnpm verify` runs in it, as the third step.

## Correction of 31 December: the gates (orders 1263, 1031, 1214; the chain session's answer)

- The gate of TOF1S01 could not pass: the whole suite in four parts of 1,200 s, and part 1/4 took 1,268 s, all green. S03 and S03b had the same mistake (`packages/server/` alone in two parts: about 1,300 to 1,650 s each). No limit was raised, no test left out.
- S01a, S03 and S03b now run typecheck, lint, check and all tests of `packages/{server,server-admin,api-contract,db}` in six parts of 1,200 s; at the slowest pace measured a part needs about 640 s (estimate: the four are 75 % of the suite's time).
- `autobuild/steps/tof1-gate.mjs` runs everything after the build. After the review it compares with `current.built`: changed code runs all four, because their tests import each other; a changed text runs the packages that read it; otherwise it skips and says why; in doubt everything runs. Protected in every step.
- The other users of `@erp/db`: one GitHub run on the draft pull request after S03b's review. It replaces S03b's own whole `pnpm verify`. S05 asks for its line in `autobuild/reports/TOF1-whole-runs.md`, written by the track session.
- S02, S04 and S05 were checked: their unit tests need at most about 325 s of 900 or 1,200 s; browser files and KPIs could not be estimated here. S05's brief now says that its own `pnpm verify` takes 75 to 90 minutes.
- TOF1S01a replaces TOF1S01: it applies the saved patch, and `seen` gets the optional `tax` (for TOF2); S02 sends `price.tax` back.
