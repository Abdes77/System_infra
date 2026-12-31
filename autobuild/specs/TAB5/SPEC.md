# Spec of track TAB5: tests of plans, prices and offers

Part 43, tests of everything (`docs/REQUIREMENTS.md` sections 1, 9, 17). The owner: "different plans that I can A/B test as well as [...] different offers", "maximize revenue based on real data", and on old prices: "existing customers keep theirs". Design: `docs/design/part-43.md`; **read
sections 3 to 5, 7.2 to 7.4 and 10.2 of it, nothing else.** Branch `claude/final-build-tab5`. Needs TAB2, TAB3, TOF1 and TOF2 in `main`. Migrations 4340 to 4349. Steps `TAB5S01` to `TAB5S12`.

After this track staff (and the AI, within what staff allowed) can test another plan, price or offer on people who sign up, and each company is charged what it was shown and keeps it. **A test here changes what a real company is charged**, so section 13 of `autobuild/COORDINATION.md` requires a Fable review before the merge.

## Where the track starts

- Signup (`packages/server/src/procedures/signup.ts`) is for a signed-in person: `start` calls `signup_create` with a plan (`standard` when none is named), then `trialOf` (`trial_offer_resolve`, `signup_set_offer`), then the Checkout or the six-digit code. Order of offers: campaign code, offer for the address, the
  plan's offer.
- The price today is the active Stripe price whose lookup key is the plan key (`priceObjectOf`, `billing/checkout.ts`, five minutes in memory). A company on a card-less trial buys later through `billing.plans` and `billing.checkout` (`createTenantCheckout`). TOF2 changes this. **Step 1 finds
  the real names for O1 to O8** (design 10.2): a price row that never changes; one in use per plan, currency and interval; prices that exist without being shown; the signup stores its price and every first Checkout uses it; paying companies keep theirs; a function that makes a price once; a change of seats that keeps the price (O7); seats on a plan that is no longer public (O8). What is missing of O1 to O6 goes to the
  chain session; O7 and O8 are built here (S08) when TOF2 left them open.
- **Today a paying company is moved to the price in use when it changes its seats**: `checkPlanChange` (`billing/change.ts`) takes `priceObjectOf(plan)`, and finds the plan only among `plans_public()`; `billing.plans` (`procedures/billing.ts`) shows the same price.
- `platform.trial_offers` allows one active offer of scope `plan` per plan (`trial_offers_plan_active_key`), status `active` or `ended`; `signup_set_offer` and `signup_mark_trial` accept only `active`, and hold the abuse rules (one card-less trial per address, three per network address and day).
- From TAB3: `armFor`, `registerPlatformApply`, the gate, the list. From TAB2: `measureRevenue`, goals `revenue_60d`, `signed_up`, `paid`.

## Rules every step of this track follows

Quoted from `CLAUDE.md`, `autobuild/COORDINATION.md` and `docs/HOWTO.md`, so that you need not search:

- Tenant data only through `getTenantDb(tenantId)`; writes only through `commitChange` (audit row and outbox entry in one
  transaction); ids from `newId()`; times in UTC; money in minor units with a currency code; conditions are JSON, never code; no
  `eval`. No SQL names a platform table and a tenant table together: they may be in different databases.
- A migration is additive, named `NNNN_words.sql`, in the numbers of this track, never edited after it was applied. A tenant table
  starts its key with `tenant_id`, calls `tenant_fn.protect`, gets a line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a row
  factory in `packages/db/test/tenant-rows.ts` and its rights in `packages/db/test/client-role.extras.json`. A platform table that names a tenant goes
  into `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`) and into the deletion of a tenant (`procedures/delete.ts`).
- A definer function in `platform_api`: `security definer set search_path = pg_catalog, platform, pg_temp`, every type and table with its
  schema, arguments `p_…`, rights by name; the interface and wrapper in `packages/db/src/{contract,platform-api}.ts`; an entry in
  `packages/server/test/isolation-inputs/platform-api.ts`; the list of `packages/db/test/contract/platform-api.test.ts` (frozen: clause and reason
  to `docs/DECISIONS.md`, `pnpm contract:record`).
- Staff-only code only in `blocks-staff`, `api-contract-admin`, `server-admin`, `apps/admin`. New feature keys start off. Built-in text comes from a
  catalog. No screen is built. A job ends within 20 seconds; longer work is done in slices. Every job has its isolation case.
- Nothing this track adds may stop a hosted app from starting, and no page of the app asks the test engine (signup and the billing page excepted, TAB5).
- Before writing a piece that is not specific to this product, look for an installed or maintained package (MIT, Apache-2.0, BSD, ISC, Unlicense,
  PostgreSQL). Copy nothing from the projects `CLAUDE.md` lists. Fix the code, never weaken a test.
- **Models** (`autobuild/COORDINATION.md` section 13): reading and searching: Sonnet. A step that follows this spec in one package with tests
  named: Sonnet, medium. A step on the database, on concurrency or across packages, or one that failed once: Opus, high. A review: an agent that did not
  see the work, Opus, high. **Review F**: Fable, high, before the merge, only while the account's Fable usage of the week is under 70 %; above that it
  runs on Opus and a line goes to `autobuild/FABLE_OWED.md`.
- Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track.
  Start the database with `pg_ctlcluster 16 main start`. The clock is an argument in every function that decides by time.
## Requirements

**Q43.501 Three kinds.** All: `scope: 'platform'`, `delivery: 'drawn'`, `watchedBy: 'engine'`, `confirmsMissing: true` for `price` and `offer`, `minDays` 14, `maxDays` 180, winner goal `revenue_60d`, shown `signed_up` and `paid`; unit `user:<user id>`.

| Kind | Subject | `ref` | Act |
| --- | --- | --- | --- |
| `plan` | the plan asked for (`standard`) | the plan key given instead | `give_plan` |
| `price` | `<plan>/<currency>/<interval>` | the price's id | `charge` |
| `offer` | the plan (`standard`) | the offer's id, or `none` | `give_offer` |

**Q43.502 Limits of the code.** Price: whole and above 0; plan, currency and interval are those of the subject; amount, currency and interval are equal to the Stripe price of the row, read when the test starts and again with every Checkout; the tax setting is the one of the price in use. Plan: active, never the
features `staff` or `admin.core`, a price in use for the same currency and interval, seat bounds that allow the seats asked for. Offer: inside the bounds of `trials.offers.save`, for the plan of the subject. Codes of the staff: design 5.5 (`price_floor`, `price_cap`, `price_change_most`, `plan_features_never`,
`plan_features_always`, `offer_trial_days_most`, `offer_card_free`).

**Q43.503 What a price really is.** The fact for floor and cap is the lowest and highest amount per seat and month that this signup can be charged: a year divided by 12, rounded down for the floor and up for the cap, **after every discount** of the offer. So plan, price and offer drawn together are checked together. Offers have no discount today, and Checkout takes no promotion code; whoever adds one adds it to this fact.

**Q43.504 At signup.** One function, `packages/server/src/billing/signup-arms.ts`, draws in this order: plan, price of that plan, offer of that plan; each through `armFor` with `fresh: true`. It is the only place that decides them. A plan the person named is the subject, not the answer. A campaign code or an offer for the
address wins: then no offer is drawn, and a price is drawn only when the promise names none (design D15). `none` (a refusal, or the database out of reach): signup answers `VALIDATION` `plan_not_available` and nothing is charged. **With no list, an incomplete one or no test, signup works as today**: a staff limit without a value does not stop the plan, price and offer in use. What was decided is stored on the signup (plan, price, offer) in the transaction that makes it, and **every later step reads the
signup, never draws again**. A signup that is already started keeps its plan, price and offer when the test ends.

**Q43.511 Checked again when it is charged.** Every creation of a Checkout (`createCheckout`, `createTenantCheckout`) checks the stored price for the act `charge_stored` with fresh limits: the limits of the code, `price_floor` and `price_cap` where they have a value; not `price_change_most`. Refused, or the price is gone at Stripe: nothing is
charged; the answer is `CONFLICT` `quote_changed` with the price in use, and the next call with that price goes on. Renewals and changes of seats are not checked: "existing customers keep theirs".

**Q43.512 After signup.** `priceForSale({ planKey, currency, interval })` = `armFor` with `unit: null`, `fresh: true`: the price for everybody who is not in a test, right also while a return is not finished. `billing.plans`, `billing.preview`, `billing.change` and `createTenantCheckout` use it for every plan that is not the company's own. **For the
company's own plan they use the subscription's own price id, or the stored price of a company on a trial**, also when the plan is no longer public; seats change without the price changing (O7, O8). The plans page, the preview and the charge read one function, so they cannot differ. `billing.ts`, `signup.ts` and `billing/*.ts` go on the list of files that may ask the engine
(TAB1, Q43.114).

**Q43.505 `signup.quote`.** New procedure (`app` scope, feature `core`, effect `change`, because it notes the unit): the public plans with the price this person gets, and the trial. `signup.start` uses the same rows, so what was shown is what is charged. `signup.start` takes `quote?: { planKey, priceId, offerId }`: when the guard now answers another one (a version was taken back, the test ended), it answers `CONFLICT` `quote_changed` with the new quote and charges nothing. Today's signup page does not call it.

**Q43.506 From a website.** `visitorToken(id)` and `readVisitorToken(token)`: signed (HMAC, secret and form as in `auth/signin-step.ts`), 90 days. `signup.quote` and `signup.start` take `visitor?: string`; a good token hands the visitor's unit over (`before`), once: the first person who uses it; another person with the same link is drawn anew. A bad one is ignored. It can only choose among versions
that are checked anyway.

**Q43.507 Offers in a test.** `4340_offer_in_test.sql`: status `test` for `trial_offers` (the check is widened; the index for one active plan offer stays), `signups.offer_test` (the test that decided the offer), new bodies with the same signatures for `signup_set_offer` and `signup_mark_trial`. Beside `active` they accept an offer in `test`
**when an open test has it as its version `a`, or as the version this signup's person drew**; `signup_mark_trial` also accepts the offer a signup already stored when its test ended less than 24 hours ago, so that nobody loses the promised trial between the two steps. So the old offer works through the whole of `watching`, for the 10 %, for everybody when the watcher
is silent, and before a return is finished. Every abuse rule stays, word for word. `trial_offer_resolve` never answers an offer in `test`.

**Q43.508 Applying and undoing.** `price`: O2's function. `plan`: the new plan becomes public in the place of the old one (`public`, `sort`); the old one stays active for the companies on it. `offer`: the new one `active`, the old one **`test`**, both in one transaction; `finish` makes the old one `ended` when the test ends as `applied`. `undo` puts back exactly the rows changed, or answers
`changed_since`. **No function of this track touches a subscription**: applying a price never changes what a paying company pays.

**Q43.509 Staff cannot go round it either.** `assertNotBelowLimits` is called by `plans.save`, `plans.setFeature`, `trials.offers.save` and TOF2's function that puts a price into use: a value that breaks the list is `CONFLICT` `limit` with the code. A plan, price or offer in an open test cannot be retired, ended or edited (`CONFLICT` `in_test`). Editing one that a **draft** names raises that draft's `rev` in the same transaction, so that a confirmation of older amounts or days is refused (`changed_since`, TAB3 Q43.304).

**Q43.510 Proposals.** `propose` for the three kinds (type in design 7.3; TAB4 may not be in `main` yet, then nothing calls it): price: one amount in the subject's currency; offer: days and card; plan: features to add or leave out among those the list allows, only with a complete list; without one a plan that staff made. `prepare` makes the price (O6), the offer (status `test`) or the plan
(not public), once.

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| KTB 12 generated companies with up to three open tests: codes, offers, years and months, two currencies; list empty, made incomplete, a new currency; a limit saved between signup and first Checkout; an offer applied and the watcher silent; a return not finished; seats and plan changed during and after a test, on a plan no longer public; tests that end in between; killed processes. Counted: charged another price than stored or than `signup.quote`, `billing.plans` or `billing.preview` showed; below a floor of that moment; a paying company whose price changed; a signup or change of seats that could not go on; a second card-less trial | 0 of 10,000 each; 12 of 12 planted faults found | `node tools/kpi/experiments.mjs --only KTB12 --gate` |
| Signup without an open test: added time and queries | ≤ 5 ms p95; at most 3 queries | `… --only KTB12 --part plain --gate` |
| K5 signup to workspace, KB1 to KB3 billing, K1 | as before | `pnpm kpi:k5 --gate`, `pnpm kpi:billing --gate`, `pnpm kpi:k1 --gate` |

## What changes for people using the app

A company that adds a seat keeps its price also when the plan's price has changed (if TOF2 did not do it already). Else nothing until a test starts. Then a person who signs up may get another plan, price or trial than the next person, and keeps it.

## Frozen clauses changed

Those on `signup_set_offer` and `signup_mark_trial` in `packages/db/test/contract/platform-api.test.ts`, if step 1 finds that they pin their behaviour; the signatures stay.

## Out of scope

Prices, plans and offers themselves (part 42); moving a paying company to another price; discounts that do not exist in the code; the pages.

## Decisions taken by default

Tests of plan, price and offer may run at the same time (design D19). Tenants made by staff, and companies that already pay, are never in a test of this track.

## Screens for later

*Signup with plans and prices*: `signup.quote`. *New test of a price, plan or offer*: `experiments.create` with the lists of plans, prices and offers.

## Step outline

| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAB5S01 | What TOF1 and TOF2 give | docs | real names for O1 to O8, where the first Checkout reads its price, frozen clauses; gaps to the chain session | Sonnet medium | none | all |
| TAB5S02 | Stories first | test | 35 signups with what must be charged, worked out by hand (code and test, yearly price at the floor, trial then purchase, a test that ends in the middle); protected | Opus high | Opus high | Q43.502 to Q43.508 |
| TAB5S03 | The kinds and their limits | build | `packages/server/src/experiments/kinds/{plan,price,offer}.ts` | Opus high | with S11 | Q43.501 to Q43.503 |
| TAB5S04 | Offers in a test | build | 4340; `pnpm test packages/db/test/platform` | Opus high | with S11 | Q43.507 |
| TAB5S05 | At signup | build | `signup-arms.ts`, `signup.ts`, `signup.quote` | Opus high | with S11 | Q43.504, Q43.505 |
| TAB5S06 | From a website | build | `visitor-token.ts` | Sonnet medium | Opus high | Q43.506 |
| TAB5S07 | Applying, undoing, staff changes | build | `server-admin/src/experiments/apply-billing.ts`, `assertNotBelowLimits` | Opus high | with S11 | Q43.508, Q43.509 |
| TAB5S08 | After signup | build | `billing/checkout.ts`, `billing/change.ts`, `procedures/billing.ts`, `priceForSale`; the existing billing tests stay as they are | Opus high | with S11 | Q43.511, Q43.512 |
| TAB5S09 | Proposals | build | `propose` and `prepare` of the kinds | Sonnet medium | Opus high | Q43.510 |
| TAB5S10 | KTB 12 | test | generator, planted faults, plain signup | Opus high | with S11 | KPIs |
| TAB5S11 | Review of the money | review | From the draw to the Stripe call, the change of seats and the undo; the reviewer writes own companies before reading the generator; findings repaired, KTB 12 again | Opus high (repairs) | **Review F** | Q43.501 to Q43.509, Q43.511, Q43.512 |
| TAB5S12 | Acceptance and documents | accept | full `pnpm verify`; `ARCHITECTURE`, `HOWTO` "Test a price", `RUNBOOK` "Stop a price test", `HUMAN_TODO` 43-3, `DECISIONS`, `UI_DEFERRED` | Sonnet medium | none | all |
