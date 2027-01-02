# Spec of track TOF3: running trials, an offer's own price, a price for one company, an offer after a cancelled plan

Part 42, plans, prices and offers (`docs/REQUIREMENTS.md` sections 1, 9, 17; board orders 974, 977, 1264, 1270 to 1272; the owner's answers C10 and C15). Design: `docs/design/part-42.md`; **read sections 3.2, 3.5, 3.6, 4.3, 5, 7, 8 (TOF3) and 9 (TOF3) of it**, and finding M1 of `docs/design/part-42-review.md`.

Step ids `TOF3S01` to `TOF3S12`. Branch `claude/final-build-tof3-e` (taken over from `claude/final-build-tof3-f` at `abf9c8081d` on 1 January 2027; started from TOF1S06aa, `fcc87d3c56`). Written on 31 December 2026 from the specs of TOF1 and TOF2, from what of them is built (`claude/final-build-tof1-f` at `30f73f70c9`, `claude/final-build-tof2-f` at `4636fc74e5`) and from `claude/final-build-tui26-f` at `d92b137a27`.

**What each step waits for**

| Steps | Wait for, in `main` |
| --- | --- |
| S01 | TOF1S06 (versions, the column `family`) |
| S02 | also TOF1S08 (staff's page of offers with versions and drafts) |
| S03 | TOF1S06, TOF1S09a and TOF2S06 (the order of `signup.start`) |
| S04 to S08 | the whole of TOF1 and TOF2 |
| S09 to S11 | also the second part of TUI26 (its deletion, S04b, and its staff page, S06), and TOF1's `5998` |
| S12 | all of them |

**The briefs are checked once more against the merged code before the plan starts**: names of TOF1S06 to S10 and TOF2S02 to S10 are those of their specs and briefs, not of code. Lines are not named for that reason, functions are.

## The numbers of the migrations

Looked up on 31 December 2026 on this branch, on the two branches above and on every other branch of the remote.

| File | Step | What |
| --- | --- | --- |
| `4240_offer_price.sql` | S04 | the number the design names for `price_id` |
| `4241_offer_figures_idx.sql` | S01 | indexes only |
| `4242_offer_places.sql` | S03 | places of an offer |
| `4245_price_for_one.sql` | S06 | another price for one company |
| `4247_plan_next_offer.sql` | S09 | two columns |
| `6190_offer_after_plan.sql` | S09 | `billing_state`, `workspace_end`, `tenant_take_offer`, `tenant_held_price` |

- **`4240` to `4259` is the block of TOF3** (design 3.6) and is free on every branch: the only 42xx file anywhere is `4200_offer_get.sql` of TOF1. `4243` and `4244` went to S03b, so S06 and S09 moved to `4245` and `4247`; `4248` is the join with TOF1S09b, `4249` is S08's; `4250` to `4259` stay free.
- **There is no free number in the block for S09's functions.** The first two replace bodies of 5990, 5996 and 5998, so they must run after them on a new database. TUI26 keeps 5996, 5997 and 5999 for itself, 5998 is TOF1's, and 6000 to 6099 is reserved by part 60. **Proposed: `6190` to `6199`**, which no track file, no design and no branch names. The chain session confirms it on the board before S09; whoever makes a part 61 leaves these ten out.
- 42xx runs before 59xx on a new database: no 42xx file here uses a table or replaces a function of 59xx. The order among 4240 to 4247 does not matter, except that `tenant_held_price` is replaced by 4240, then 4245, then 6190, each with the body before it and one case more; so is `tenant_take_offer` by 4242 and 6190.

## Where the track starts

- The staff's page of offers exists (TUI08): list, make, change, end, extend a trial, the trial on a customer's billing tab. TOF1 adds versions, "no end", kinds, what follows, draft, the link. **None of it is built again.**
- **How uses are counted.** `trial_offers.uses` and `max_uses`; TOF1 makes them the same on every row of a family, in one statement under a lock on the family's first row. A place is counted in two moments: without a card in `signup_mark_trial` (under a lock, so two at once are told apart there), with a card in `provision_tenant` after the payment. `trial_offer_resolve` and `signup_set_offer` read the count and take no place. So with a card everybody whose payment page is open has the offer (`docs/HUMAN_TODO.md` 1.TUI08-7).
- A payment page lives 60 to 70 minutes (`PAGE_LIFE_SECONDS`, `PAGE_STEP_SECONDS` in `packages/server/src/billing/open-checkout.ts`); one address per signup is payable at a time.
- `platform.trial_uses` has one row per trial started and per offer taken, with the company; `signups.trial_offer_id` the version a signup was shown.
- **Prices** (TOF2): `plan_prices`, `signup_set_price` (only a line in use), `tenant_held_price`, `tenant_price_note`; in `packages/server/src/billing/`: `prices.ts` (`billingMode`, `priceFor`, `storedPrice`, `shownPrice`, `chargedPrice`, `checkLine`), `sale-price.ts` (`saleOf`). `priceFor` has three rules; the first is the price on the subscription.
- `billing_state` (5990, then TOF1's `5998`) and `workspace_end` (5990, then TUI26's 5996) both ask `platform.subscription_end`. A debt is decided before an end. `billing.takeOffer` refuses whoever ever had a subscription.
- The sweep `billing-advance` (`packages/server/src/billing/advance-job.ts`) runs every ten minutes and starts the mails by one `commitChange` on the company. TUI26 changes that file.
- The staff server may read sign-in tables only in `packages/server-admin/src/auth/`, the client server only in `src/auth/` and `src/billing/` (`tools/checks/auth-imports.mjs`).

## Rules that hold for every step

- **The owner's decisions, kept:** the seller is a value of the price line, today Vanyre Group LLC; the first trial is 14 days without a card; the free version has 2 users, 500 records, contacts and tasks, no AI; both are offers to test, so no code, text or test outside the seed knows them by name or number; prices and offers are shown to staff first, so everything made here starts as a draft or needs a press; cancelling is at the end of the period.
- **Nobody moves a lookup key or changes a price before TOF2 is in `main`.** This track moves none afterwards either, archives no Stripe price and makes none: a price is made on TOF2's page.
- **The price shown is the price charged.** No procedure takes an amount. Staff name a line by its id; the client names none.
- **Never by itself.** No company gets an offer or a plan because time passed.
- **No new feature key.** `billing.offers` (TOF1, off) also covers an offer after a cancelled plan. Should a step need one after all, it starts off.
- **Nothing goes online. Stripe is only the stand-in** (`tools/stripe-mock`). What only the real test mode can show is an item of `docs/HUMAN_TODO.md` for the release list (S12).
- Platform tables are reached by the client only through `platform_api.*`: `security definer`, `set search_path = pg_catalog, platform, pg_temp`, revoked from public, granted by name; rows in `packages/server/test/isolation-inputs/platform-api.ts`, `packages/db/test/client-role.extras.json`, `packages/db/src/{platform-api,contract}.ts`. A replaced function keeps name, arguments, columns, `stable`, `rows 1` and grants, said again.
- Locks in the order of TUI26 (head of 5990): `tenants`, `auth.subscription`, `tenant_billing`; for offers the signup, then the family's first row.
- No new block, no settings table, no tenant table, no CRM word. Money in minor units with a currency, times in UTC, ids from `newId()` (in SQL as the function beside it does).
- Texts from the catalogue, `start` and `end`, 360 px, keyboard and screen reader, loading, empty and error states.
- **The first load has almost no room left** (K6 read 343.94 kB on 31 December): a screen loads with its own page. Nothing of this track is imported by a shell.
- Tests come first and are seen to fail; the report says so (`Red first: `). Code is fixed, a test or check never weakened.
- The repository is public: no secret, no person's address, no description of how a limit could be passed, in code, tests, reports or commit messages.
- **Gates.** A step: its own checks, typecheck, lint, check, and the tests of the packages it touches (`autobuild/steps/tof3-gate.mjs`). **The whole `pnpm verify` after every third step (S03, S06, S09, S12), at the acceptance (S12) and at closing** (GitHub's run on the last head). A brief's step is built in under three hours; one that is not is split by the track session, not stretched.

## Requirements

- **Q42.301 Running trials** (S01, S02). `trials.running` (`tenants.read`): companies whose trial runs, those without a card and those with one, by their last day, the nearest first, then by company; 50 in a page by a cursor; filter by offer and by "with a card". Each row: company, plan, offer (title or code) and version, last day, card or not. It holds exactly the companies `billing_state` calls `trialing`; an offer without an end has no last day and is not in it.
- **Q42.302 Figures per offer** (S01, S02). `trials.offers.figures` (`tenants.read`), per version and for the family:
  - `signups`: rows of `platform.signups` with this version;
  - `workspaces`: companies that exist and have a row in `platform.trial_uses` with it: they began on it or took it later;
  - `paying`: those of them with a subscription that is `active` or `past_due` now.
  A company that went from one offer to another counts at both; a signup whose trial was refused is a signup and no workspace; a deleted company counts nowhere. The page says these three things. The numbers equal the rows, by a test that counts them another way.
- **Q42.305 The last place** (S03; `docs/HUMAN_TODO.md` 1.TUI08-7). An offer with `max_uses` never has more takers than places through pages open at the same time:
  - A signup on a version that needs a card **holds a place** from before its payment page is made until 30 minutes after the page can no longer be paid. `signups.offer_held_until` says until when. No new table.
  - Free places of a family = `max_uses` minus `uses` minus the places held: by a signup that is `started`, until its time; by one that is `paid`, until its company is made, however long that takes. Counted under the lock on the family's first row, in `signup_set_offer`, `signup_mark_trial`, `tenant_take_offer` and, without the lock, `trial_offer_resolve`, which leaves out the caller's own.
  - No free place: `terms` and `start` answer as for an offer that is gone; lost after `seen` was compared: `terms_changed`, and no page is made. A plan that is not public is then not shown or sold either, although `plan_by_offer` (5986) knows nothing of held places.
  - One person holds one place of a family, however often they start: their earlier page is ended at Stripe first, then the place goes to the new signup. No page could be made: the place is given back at once. A page that was paid in that moment keeps its place.
  - A family without `max_uses` takes no lock and holds nothing.
  - An offer ended, or a plan retired, while a page is open: unchanged, at most 70 minutes. What was shown is kept.
  - **What remains, and is written down:** a payment of which Stripe tells us more than 30 minutes after the page ended is honoured even when the place was given to somebody else.
- **Q42.303 An offer with a price of its own** (S04, S05). `trial_offers.price_id`, null: the plan's price in use.
  - It is part of what a version gives: another price is a new version, and the trigger of TOF1 refuses a change of it.
  - `trials.offers.save` takes `priceId`: a line of the offer's plan, of the present mode, finished at Stripe. It need not be in use. Refused with a reason: `unknown_price`, `other_plan`, `other_mode`, `not_ready`, and `take_over_first` as `plans.priceUse` does while the plan is still sold by lookup key.
  - Whoever comes by the offer is **shown, stores and pays** that price: `signup.terms`, `seen`, `signup.start`, the payment page, 14 days later the first payment of a trial without a card, and whoever takes the offer by `billing.takeOffer`. A line that went out of use in the plan stays the offer's.
  - The price goes with the offer: a signup that loses the offer before its page is made gets `terms_changed`, never the offer's price without the offer. When a trial without a card is refused at `verify`, no payment page is made at the offer's price: the page shows the terms that hold without it, and the visitor can go on by them (`withoutOffer`), or whoever is refused once could never buy.
  - A price of an offer ends with the offer: whoever goes on with another offer keeps the price of their signup only when it was the plan's.
  - Without a price of its own everything is as before, to the last field.
- **Q42.304 Another price for one company** (S06, S07, S08). `tenants.price.get` (`tenants.read`), `tenants.price.give` (`billing.override`, reason required).
  - A line of the company's **present plan**, of the present mode, finished at Stripe, in the currency and interval of its subscription. Refused with a reason otherwise. In use or not.
  - `tenant_held_price` answers it before the offer's and the signup's (design 3.1); `priceFor` keeps its rules. A company without a subscription is shown and pays it from then on.
  - A company with a subscription pays it **from a next period on**, never in the middle of one: nothing is charged or credited for the present period. A lower or equal price: the period after the mail. **A higher price: the first period that begins at least 14 days after the mail.** The number is one constant.
  - **The mail goes first**, to the person responsible for payment, else the admins: the price now, the new one, and from which bill on. No mail, no change at Stripe. A company without a subscription gets the mail too; it pays nothing yet and sees the price before it buys.
  - A price given for a subscription counts for that subscription only: when it is over before the change, the company buys at the price of now.
  - One open price per company: giving another replaces it, giving the price held takes it back. A change of plan ends it. After a subscription that ended, the company buys at the price of now (design, point 10), unless staff gave it one afterwards or it is on an offer that names one (Q42.306).
  - Staff's log: who, why, before, after, from when. The company's own log has the change when it happens. `/billing` says it from the mail on.
- **Q42.306 An offer after a cancelled plan** (S09, S10, S11). `plans.next_family`, null: none, the start for every plan.
  - It names a family whose offered version has **no end and needs no card**; others are refused at `plans.save`. Set by staff on `/plans/$planKey`, "After a cancellation".
  - It is a choice of the billing user, once the last paid day is over and until the deletion of the data has begun: `billing.takeOffer`, with every other check as TOF1 has them. Refused: `not_ended`, `has_subscription`, `has_debt`, `deletion_started`.
  - **The rule, without a clock.** When the offer is taken, the ids of the company's subscriptions are stored (`tenant_billing.left_subscriptions`). The company is on an offer after its plan while every subscription it has is among them and is over. A new one, or one that comes back, ends that by itself, for good: the write of a subscription that is current clears the list.
  - While it holds and nothing is owed: `billing_state` answers `active` with the offer's features and limits, `workspace_end` answers no end, no day and no deletion. A debt keeps its stages, and while one runs nothing is counted towards the deletion. Here a debt is any running clock (`past_due_since`), also one TUI26 leaves to the rule of the end because it began after the last paid day. For every other company every column of both functions is what it was.
  - The company is shown and pays, when it buys again on that plan, the price the offer names; without one the price of now.
  - Bought again and cancelled again: it ends as TUI26 decided, and may take an offer again.
  - Who cancels reads before confirming that they can go on with it afterwards; so do the mails about the end.

## The clauses of the design, and their steps

| Clause | Where it stands | Step |
| --- | --- | --- |
| Running trials with their last day, sorted, 5,000 in pages | design 2, 5, 8 (Q42.301), 9 | S01 server, S02 page |
| Signups, workspaces, paying per offer; the same as the rows | design 2, 5, 8 (Q42.302), 9 | S01 server, S02 page |
| A version names a price of its plan; `price_id`, `4240` | design 8 (Q42.303), 9 | S04 |
| `signup.terms` and storing the price take it before the price in use (stored by a function of its own; `signup_set_price` keeps its rule) | design 9 | S04 |
| Whoever comes by the offer is shown, stores and pays it | design 8 (Q42.303) | S04; in the browser S05 |
| Admin `/trials`: an offer's price | design 5 | S05 |
| `tenant_held_price`: a price staff gave comes first | design 3.1 | S06 |
| Another price of its plan for one company, from the next period on | design 8 (Q42.304), 9 | S06, S07 |
| The customer is told by mail before | design 8 (Q42.304), 9 | S07 |
| The log has who and why | design 8 (Q42.304) | S06 |
| Admin, a customer: the price it holds, "Give another price" | design 5 | S08 |
| A customer on an old price wants the new, lower one: staff | design 10, point 11 | S06, S08 |
| An offer after a cancelled plan, designed with `workspace_end` | design 3.5, 10 (5a); review M1 | S09, S10 |
| `plans.next_family` | design 9; review M1 | S09 |
| Admin `/plans/$planKey`: "After a cancellation" | design 5 | S11 |
| Going on is a choice, never by itself; cancelled later, no falling back by itself | design 4.3, 8 (Q42.110) | S10 |
| Acceptance | design 9 | S12 |
| The last place of an offer | `docs/HUMAN_TODO.md` 1.TUI08-7 | S03 |
| What staff pages of TUI08 did not need: running trials, figures | `autobuild/archive/TUI08/SPEC.md` | S01, S02 |

**One clause has no place here.** `docs/design/part-48.md` (section on the tracks, point 4): "If TOF3 is built later, its list of offers shows the links that use one." The links are TIP5's (`platform.signup_links`), and TIP5 is not built. Whoever comes second adds the column: TOF3S02 when TIP5 is in `main` by then, else TIP5. The chain session writes it into TIP5's spec.

## Taken where the design says nothing

Each is a constant or a refusal, and cheap to change.

1. 14 days between the mail and a higher price; 0 for a lower one (Q42.304).
2. Within the 48 hours before a period ends, the sweep puts the higher price on the subscription. Should it miss that, the price comes a period later, never in the middle of one. What a user costs who is added after the price is on the subscription follows the new price for the rest of the period, and the preview says that amount before anybody confirms.
3. Month to year is no "other price": it would begin a new period at once. The company does that itself by changing its plan.
4. An offer after a cancelled plan has no end and needs no card: one with days would need a trial for somebody who was a customer, which `billing_state` does not know.
5. A held place outlives the page by 30 minutes (Q42.305).
6. What a mail or page says about a price names no reason; the reason is staff's.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KOF4: 5,000 companies on trials, 50 offers: p95 of a page of `trials.running`, first and last; p95 of the figures of all offers | at most 50 ms; at most 150 ms | `node tools/kpi/plans.mjs --only KOF4 --gate` |
| KOF5: 50 people at once at the last place, 20 rounds, with and without a card: takers | exactly 1 in 20 of 20 rounds | `node tools/kpi/plans.mjs --only KOF5 --gate` |
| KOF6: 200 companies with another price, the sweep stopped at every point and run again: amount charged at the next period, charges in between | 200 of 200 right; 0 | `node tools/kpi/plans.mjs --only KOF6 --gate` |

## Scale and switching off (`autobuild/COORDINATION.md`, section 15)

5,000 companies: KOF4; a normal request asks nothing new (`billing_state` reads one more column of a row it reads already). A job killed or run twice: KOF6. Off for one company: take `billing.offers` away; give the price held. Off for all, without a deployment: end the offer, set "After a cancellation" to none; an offer's earlier version offered again.

## What changes for people using the app

Nothing, until staff give an offer a price, give a company another one, or name an offer for after a cancellation. Then: whoever comes by the offer sees its price; the company is told by mail and on `/billing`; whoever cancelled can go on with the offer.

## Frozen clauses changed

The list of `platform_api` functions grows; `billing_state`, `workspace_end`, `tenant_take_offer` and `tenant_held_price` answer differently for one new case; the refusals of `billing.takeOffer` and `plans.save` grow. Each gets its line in `docs/DECISIONS.md` and an independent review.

## Browser time

At most 50 seconds: `e2e/admin/plans-offers.spec.ts` 10 s more, `e2e/offer-price.spec.ts` 20 s, `e2e/offer-after-plan.spec.ts` 20 s. All other states by component tests.

## Owns, and shared files

Owns `server-admin/src/auth/trial-figures.ts`, `server-admin/src/procedures/{trial-figures,tenant-price}.ts`, `server/src/billing/price-grant.ts`, `server/src/jobs/billing-price-notice.ts`, `apps/admin/src/routes/trials/{running,figures}.tsx`, `apps/admin/src/views/tenants/price.tsx`.

**Neighbours.** TUI26 (second part) and chain E's repairs 18 change `packages/server/src/billing/events.ts` and `packages/server-admin/src/procedures/tenants.ts`. This track keeps out of both: `tenants.price.*` stands in a file of its own, and the end of a given price is found by `tenant_price_note` and the sweep, not in `events.ts`. Shared all the same, `main` merged first: `billing/advance-job.ts` (S07), `procedures/billing.ts` and `views/billing/**` (S08, S10, S11), `procedures/signup.ts` (S03, then S04), `procedures/trials.ts` (S04), `jobs/billing-notice.ts` (S10).

## Out of scope

Tests of offers and prices (TAB5), pages and websites for an offer (TIP5, TWS15), limits on what staff may set (TAB5), making a price (TOF2), discounts and vouchers, a second selling company, an offer with days after a cancelled plan, going on by itself, telling many companies of a new price at once.

## Step outline

"Fable" stands where money, sign-up or access is touched: the independent review `docs/REQUIREMENTS.md` section 12 and `autobuild/COORDINATION.md` section 13 ask for. Every review is done by an agent that did not see the work.

| Step | Needs | Build | Review | Touches | Covers |
| --- | --- | --- | --- | --- | --- |
| TOF3S01 Running trials and figures, server | - | Opus, high | Opus, high | reads only | 301 302 |
| TOF3S02 Their page | S01 | Sonnet, medium | Opus, high | nothing of these | 301 302 |
| TOF3S03 The last place; **whole verify** | - | Opus, high | Fable, high | money, sign-up | 305 |
| TOF3S04 An offer's price, server | S03 | Opus, high | Fable, high | money, sign-up | 303 |
| TOF3S05 An offer's price, staff's page and the browser | S02, S04 | Sonnet, medium | Opus, high | shows money | 303 |
| TOF3S06 A price for one company: given and held; **whole verify** | S04 | Opus, high | Fable, high | money | 304 |
| TOF3S07 The mail, and the change at the next period | S06 | Opus, high | Fable, high | money | 304 |
| TOF3S08 The customer's page for staff, one line on `/billing` | S07 | Sonnet, medium | Opus, high | shows money | 304 |
| TOF3S09 After a cancelled plan: the database; **whole verify** | S04 | Opus, high | Fable, high | money, access to a workspace | 306 |
| TOF3S10 Taking it: procedure and mails | S09 | Opus, high | Fable, high | money, access to a workspace | 306 |
| TOF3S11 Its pages and the browser | S08, S10 | Sonnet, medium | Opus, high | shows money | 306 |
| TOF3S12 Acceptance, documents, KPIs; **whole verify** | all | Sonnet, medium | Fable, high | the whole diff | all |

No step changes a role, a grant or tenant isolation. A step that finds it must stops and says so. The track file estimates 8 steps; they are 12, because server and page, and the giving and the charging of a price, are each a sitting of their own.
