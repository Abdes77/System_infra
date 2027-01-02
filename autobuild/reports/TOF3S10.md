STATUS: IN PROGRESS

# TOF3S10 · Taking an offer after the plan has ended, and the mails that name it

The billing user of a company whose plan is over goes on with the offer staff named for that plan, by the same call as in a trial and also from a workspace that is shut. Everybody else is refused as before. The mails about the end name the offer when there is one.

Built by the second machine of track TOF1 on `claude/final-build-tof1-s09-e`, on top of `TOF3S09: review`.

## What was added

- **`billing.takeOffer`:** no change of input, feature, scope or guards. The database's refusals have names of their own: `not_ended`, `has_debt`, `deletion_started`.
- **`billing.status`:** `nextOffer` also for a company whose plan is over, and with `from` while it is cancelled and still open.
- **`plans.save`:** `nextFamily`, left out as stored; refused `unknown_offer`, `offer_not_offered`, `offer_has_end`, `offer_needs_card`. It is part of the plan's version and of its log, and `plans.get` and `plans.list` answer it.
- **Mails:** `ending` names the offer and the day it can be taken from, `ended` names the offer.
- **`billing.takeOffer` reads anew who the billing user is,** inside its transaction.
- **One condition in `6190`:** an offer that runs out before the day it could be taken from is not told.
- **Staff's answer about a subscription's end** says nothing while a company is on such an offer (`packages/server-admin/src/auth/subscription-end.ts`; named by the review of TOF3S09, not in the brief).
- **Three texts on the customer's page** for the new refusals (`problems.ts`, `en.json`, allowed by the track's session). The page itself is S11.

Red first: packages/server/test/billing/offer-after-plan.test.ts: 4 of 11: `has_subscription` in place of `not_ended`, no `from`, and neither mail names the offer. The other 7 hold since S09.
Red first: packages/server-admin/test/plans/next-offer.test.ts: 11 of 11: `nextFamily` is neither kept nor refused, and the plan's version does not change with it.

After the review 7 cases were red without its repairs: 1 in the database, 3 of the server, 3 of the staff server. After the second look 2 more.

## Where the brief was silent, or the code differs

See the line `- TOF3S10:` in `docs/DECISIONS.md`. Besides:

- **`has_subscription` at a cancelled one that still runs:** the brief's `not_ended` is the database's answer for one that is over and still open, as S09 built it. The page shows `from` in both cases.
- **The cases of the mails** are in `offer-after-plan.test.ts` and not in `advance-notices.test.ts`: they need the same company.

## Tests of before that changed, and why

- `packages/server-admin/test/plans/plans.test.ts`: the whole answer of a new plan has one field more, `nextFamily: null`.

## Left

- The audit row `billing.offer` that is written later, when it could not be written at once, names as the plan before the one of the offer before (`tenant_offer_change`), which for such a company may be the plan of its trial. The row written at once names the right one.

## Done when

RUNS_TABLE

Deploy: **never TOF3S09 without this step: `6190` was changed in place.** No plan names an offer until S11 is out, whose page knows the day. `6190` first, then the servers and the staff server together with the pages. Until staff name an offer for a plan nothing changes for anybody. An older staff page leaves `nextFamily` out, and it stays as stored.

Not verified: Stripe itself (the stand-in only); how the mails look in a mail program; the pages (S11).

## Closing block

- For S11: `billing.status.nextOffer.from`: while it is there, show the day and no button. `plans.save` takes `nextFamily` (the family's id) and refuses with the four codes at `nextFamily`; `plans.get` and `plans.list` answer it, null for none. When staff ended that family since, the plan still names it and `nextOffer` is absent: the staff page has to say so.
- New texts: `billing.problems.offerNotEnded`, `offerDebt`, `offerDeletion`; `billingMail.nextOfferFrom`.
- For the last reviewer: who may take it from a shut workspace, then the case beside a purchase, then `plans.save`.
