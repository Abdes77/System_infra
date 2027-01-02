STATUS: IN PROGRESS

# TOF3S11 · After a cancellation: the pages, and the whole way in a browser

Staff choose on a plan what may follow a cancellation. Who cancels reads it before they confirm. Whoever comes back after the last day finds "Go on with ..." beside buying again. A browser walks the whole way.

Built by the second machine of track TOF1 on `claude/final-build-tof1-s09-e`, on the track's head `311b0721f8`.

## What was added

- **Staff, a plan** (`apps/admin/src/routes/plans/`, new `after-cancellation.tsx`): the field "After a cancellation" with the offers that have no end and need no card, by title and code; what happens when the named one cannot be taken now; a hint when the plan lacks `billing.offers`. The page of the plan says the same in one line, also to who may only read.
- **Staff, a customer:** one fact on the billing tab: which offer after its plan it is on and since when (`offerAfterPlan` of `overrides.get`, optional).
- **The question before the end:** after all it says today one point more, "As things stand now, you can go on with ...", with what the offer holds. Without such an offer it is the question of before, word for word.
- **Cancelled and still open:** the offer, the day it can be taken from, and no button.
- **After the last day:** the part of TOF1S09c, which now also says that the workspace opens at once and that kinds of record outside the offer stay readable. Buying again stays the main action and stands first.
- **Server:** `billing.status.offerAfterEnd` (optional), by `platform_api.tenant_offer_after_end` (`6191_offer_after_end.sql`).

NOT FROM BLOCKS: /plans/$planKey, /billing: they exist as hand-coded pages, for staff and for a closed workspace; this step adds a field and a sentence. The billing tab of a customer too: one fact more.

Red first: apps/admin/test/plan-next-offer.test.tsx: 18 of 19: there is no such field and no text.
Red first: apps/client/test/billing-after-plan.test.tsx: 6 of 13: the question names no offer, no day is told, nothing says that the workspace opens or that other kinds stay readable. The other 7 hold what was there.
Red first: e2e/offer-after-plan.spec.ts: "You are now on ..." was never seen: a workspace that opens goes to its first page, so it is now said by a notice of the app.

## Where the brief and the code differ

- **The offer before the cancellation:** the brief reads `nextOffer`, which the server gives only once a subscription is cancelled, and forbids a change of the procedures. Settled with the track's session: one optional field, by a migration of its own. `tenant_next_offer` answers what it answered: a case compares it with the body of `6190` over 252 companies.
- **The focus after the press from a shut workspace** is where the shell puts it on the first page; the brief's message is the notice.
- The rest is in the line `- TOF3S11:` of `docs/DECISIONS.md`.

## Tests of before that changed, and why

- `apps/admin/test/plans.test.tsx`, `plans-link.test.tsx`: what a save sends has one field more, `nextFamily`.

## Done when

RUNS_TABLE

First load: 328.39 kB to 328.38 kB (limit 350).
Browser time: 16.5 s
Floor: 41 tests added, 1 of them in a browser.

No name or number of an offer is in the code or a text: `grep -rnE "free version|Small and steady|zz-after" apps/*/src packages/*/src packages/i18n/locales` finds nothing of this step.

Deploy: `6191` after `6190`, before the servers; then the servers and the pages. An older page does not know `offerAfterEnd` and shows what it showed. From now on staff can name an offer for a plan.

Not verified: Stripe itself (the stand-in only); real screen readers.

## Closing block

- New: `platform.tenant_offer_told` (the rules of what is told; whoever changes them changes this one, beside `tenant_take_offer`), `platform_api.tenant_offer_after_end`, `billing.status.offerAfterEnd`, `overrides.get` `billing.offerAfterPlan`.
- For the last reviewer: the sentence before the end, then `6191`, then what a shut workspace reads.
