# The one required review of TOF1's second half: where to begin

For the reviewer of TOF1S10, who did not see the work. The questions to answer stand in `TOF1S10.md`, "For the reviewer"; this page says where things are and what was looked at before, so that no time goes into finding them. **It is the track's own view: check it, do not trust it.** Nothing here says how a limit could be passed, and neither does your review; that goes to the track session by message.

## What to read, in this order

1. `autobuild/specs/TOF1/SPEC.md` (Q42.104, Q42.107 to Q42.114) and `docs/design/part-42.md` 3.4, 3.5, 4.3 to 4.5, 7.
2. The header of `packages/db/migrations/platform/4201_offers.sql` (the order of locks) and the locks drawn in `autobuild/reports/TOF1S06aa.review.md`, `TOF1S06b.review.md` and `TOF1S09b.review.md`. **One line there is older than the code:** since TOF1S09ab `trials.offers.reoffer` takes the plan's row `for share` (8) before the family (10 > 11).
3. `git diff origin/main...HEAD`, with TOF2 in `main` by then. Reports and briefs under `autobuild/` can be left out.
4. The closing blocks of the ten reports, then their reviews.

## Who decides what

| Question | One place | Who asks it |
|---|---|---|
| Is an offer in force, and with which features and limits? | `platform_api.billing_state` (5998), `offerInForce` (`packages/db/src/offer-in-force.ts`) | `applyTrial` (`middleware/allowance.ts`), `jobFeatures` (`packages/jobs/src/account.ts`), `lockOf` (`shell/locks.ts`) |
| Which kinds of record may be added to and changed? | `tenant_offer_kinds`, `limits/offer-kinds.ts` (kept 30 s) | `accessFor` (`context.ts`), `role-access.ts`, the portal, and `withinOffer` for the stores of the system |
| Do amounts refuse, and by which count? | `amountsHold`, `quotaRefusal` (`limits/quota.ts`), `liveRecordsOf` (`limits/record-count.ts`) | the checks `quota-count` and `offers/store-callers.test.ts` hold the lists |
| How many people? | `limitMembers`, `lockSeats` (`auth/seats.ts`), `seatsInForce` | inviting, joining in every way, `billing.takeOffer` |
| What may an offer hold? | `contentIssues`, `planIssues` (`server-admin/src/procedures/trials.ts`) and the triggers of 4201 and 4202 | staff's save, publish, offering again, making active again |
| Which offer does a visitor get, and what is said of it? | `trial_offer_resolve`, `offer_get`, `signup.terms` | the signup; `signup_set_offer` keeps what was shown |
| With which offer can a company go on? | `tenant_next_offer`, `tenant_take_offer` (4203, 4201) | `billing.takeOffer`, `billing.status`, the mails |

## Where the parts met

Each of these was joined after the steps were reviewed by themselves, or changed by more than one step. `autobuild/reports/TOF1S07-join.md` has the story of each.

- `packages/server/src/auth/instance.ts` and `auth/seats.ts`: the first half, TUI26 and S09b.
- Storage: the lock of a file's upload beside the amounts of an offer (`TOF1S07join.review.md`).
- The websites of a company (`sites/serve.ts`, `siteAllowance`) take the seats that were bought, as the request path does.
- The load of an import (`intake/load-start.ts`, `room.ts`, `preview-read.ts`; TIMPS) asks the count of the moment and the amounts of an offer.
- `billing_advance` (6004) and `subscription_end` (6002) were replaced in `main` after 5998 was written. 5998 is the last file that defines `billing_state`, `meter_note` and `offer_get`.
- TOF2's prices of an offer: `toPay`, `signup_set_price` and the offer a company is on.

## Known and left, each with its reason in the report or review named

- A change of an offer reaches a server within 30 s, an open page within about 2 minutes, with the change feed within about 6.5 (`TOF1S09ab.md`).
- Single creates at the same moment may end above a small limit by at most one less than there are; KOF2 states the bound (`TOF1S07b.md`).
- `provision_tenant` for an offer with a card and `billing_clock_save` can wait for each other; PostgreSQL ends one and it is asked for again (4201, header).
- An override of staff does not win over an offer in force (`autobuild/FINDINGS.md`, TOF1-F3).
- The setup of an import can offer a new record type to a company whose offer names kinds; the load refuses it (`TOF1S07-join.md`).
- An open invitation can for a moment be one too many, and then cannot be accepted (`TOF1S09b.review.md`).

## For your own trials

- A company on an offer: `offerOf` and `putOn` (`packages/server/test/offers/support.ts`); through the signup: `no-end-limits.test.ts`; on a small plan with its cases: `small-plan.ts`.
- Every combination of what `billing_state` reads, beside the body of before: `packages/db/test/platform/offer-state.test.ts`.
- Taking an offer beside a payment, an invitation and a joining: S09b's tests, named in its report.
- Run single test files only. The whole run is GitHub's; the KPIs are the gate's.
