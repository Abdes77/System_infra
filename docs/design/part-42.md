# Part 42: plans, prices and offers (trials, the free version)

Design of 31 December 2026 (chain F), short on purpose: the product goes live soon and customers sign up by themselves. What the owner wants is `docs/REQUIREMENTS.md` (sections 1, 9 and 17) and the board's orders 974 to 979, 1264 and 1270 to 1272; they win over this page. Facts about code are of `main` at `833fdb67bb` and of `claude/final-build-tui26-f` at `a73bc6e856`. Tracks: `autobuild/tracks/part-42.json`. Specs: `autobuild/archive/TOF1/SPEC.md`, `autobuild/archive/TOF2/SPEC.md`. Requirement ids `Q42.<n>`, KPI ids `KOF<n>`, migrations 4200 to 4299 and platform `5998`. Independent review: `docs/design/part-42-review.md`; its corrections are in this text.

## Summary in plain language

- **Most of it is there.** Plans, trial offers, the trial without a card (address proven by a code, reminders, end), Checkout, seat and plan changes and the staff pages for plans and offers are built. This part adds what is missing and rebuilds nothing.
- **There is one kind of thing: the offer.** An offer names a plan and says how long it runs or that it has no end, whether a card is needed, what it leaves out, its limits, and what comes after it. The 14-day trial and the free version are two such offers, the first two to be tested (orders 1270, 1271). Code knows neither of them; staff make a third one without a programmer.
- **Several offers run beside each other, each with its own link**, which a page or a website of its own can use. The signup keeps the id of the offer it was shown, so a test can compare them.
- **An offer never changes under somebody.** A change makes a new version; who signed up on the old one keeps what they were promised.
- **Before anybody pays or confirms, the signup page says what they get:** plan, price per user, how long, what is left out, what happens after it. If something changed in between, the page shows the new terms and asks again.
- **A price becomes a line in our own list** and never changes. Who signed up at the old one keeps it, also when they add a user.
- **Above a limit nothing is deleted.** A company can read, export and delete everything it has and go on working with what its offer includes, but not add more.
- Two tracks of 11 and 10 steps, then one of 8. **Needed to go live:** the first five steps of TOF1 and the first of TOF2. The rest of TOF2 is needed before a price is changed for the first time.

Words: an **offer** is one row of `platform.trial_offers`; an offer **with an end** is a trial, one **without an end** goes on until the company buys a plan; a **version** is the content of an offer that never changes. A **price** is one line of our list; the price **in use** is the one a new customer gets; the price a company **holds** is the one it pays or was shown when it signed up.

## 1. What exists today

| Need | Met with | State |
| --- | --- | --- |
| Plans as rows: features, limits, seat bounds, public, retired | `platform.plans`, `plan_features` (0002, 0640); `packages/server-admin/src/procedures/plans.ts`; `/plans`, `/plans/$planKey` (`apps/admin/src/routes/plans/`) | `main` (TUI08) |
| Offers: for a plan, a campaign code (each with its own link `/signup?offer=<code>`) or one address; 1 to 90 days, with or without a card, features left out, limits | `platform.trial_offers`, `trial_uses` (0640, 0642); `procedures/trials.ts`; `/trials`; "Extend the trial" on a customer | `main` |
| **The trial without a card, complete**: start, code by mail, workspace, reminders 7 days and 1 day before the end, read-only for 30 days, then closed | `packages/server/src/procedures/signup.ts`; `signup_mark_trial` (0643); `billing_state` rule 3; `apps/client/src/views/signup/` | `main` |
| Against repeated trials | one trial per address for ever, three per network address in 24 hours (0643); rate limits in `signup.start` | `main` |
| What may be sold | `judgeSale` (`billing/sale.ts`): a public active plan, one an offer opened, or the company's own; seats within bounds | `main` |
| Checkout, one payable page per signup or company, late and double events | `billing/{checkout,open-checkout,events}.ts` (5980 to 5983) | `main`; TUI26 changes them |
| Changing seats and plan, with a preview | `billing/change.ts`, `billing.plans`, `preview`, `change` (feature `billing.self_service`) | `main` |
| Cancelling: open until the last paid day, data kept 90 days | TUI26 (5990 to 5995) | branch; its first part (the database, the customer's page) comes into `main` first, deletion and the staff page later |
| Limits on seats | `limitsWithSeats` (`billing/`), `auth/seats.ts`: always enforced, exact under a lock | `main` |
| Limits on records, storage, AI | `limits/quota.ts`: measured every 15 minutes; refuse only in the mode `enforce` (the plan's limit `limits.enforce`, else `LIMITS_ENFORCE`), otherwise they count. That mode also makes the request rates and the cap on database work refuse | `main` |
| **The price** | The Stripe price whose `lookup_key` is the plan's key (`priceObjectOf`). `plans.stripe_price_id` is unused. No amount is stored with us | `main` |

Two older notes are out of date: that seats on a plan which is not public cannot be changed (`autobuild/FINDINGS.md`, 22 December, second half; built by TUI08, migration 5988), and that TOF1 must build the card-less signup (built by T06B, T06C and TUI08).

**What an offer cannot do today:** run without an end; limit the kinds of record; say what comes after it; have a title and a text of its own; be changed without changing it for those who already have it (`trials.offers.save` updates the row, and `billing_state` reads the row).

## 2. What is missing

### Before the first paying customer (1 to 4 and 6), and before the first change of a price (5, 7, 8)

| # | Missing | Why it cannot wait | Track |
| --- | --- | --- | --- |
| 1 | The signup shows no plan name and no price; the first amount a visitor sees is on Stripe's page. After a trial without a card nobody was told a price at all | "The price shown is always the price charged" needs a price that is shown | TOF1 |
| 2 | No offer exists on a new installation, and nothing says which start values it gets | Without it the live signup asks for a card at once | TOF1 |
| 3 | The size of the first trial (users, records) is written down nowhere | A free trial must have an end in size, not only in time | TOF1 |
| 4 | No browser test walks through a trial without a card | It is the way every new customer comes in | TOF1 |
| 5 | A price is not a line of its own: once a second one exists, nobody can say who holds which | C15: existing customers keep their price | TOF2 |
| 6 | A change of seats takes the plan's price of now, not the one the company holds | It would break C15 the first time a price changes | TOF2 |
| 7 | The signup does not store the price it showed | The company pays 14 days later | TOF2 |
| 8 | Staff can neither see nor set a price in the admin app | C10: customizable in the admin app | TOF2 |

### After it

Offers without an end and with kinds of record, versions of an offer, what comes after an offer (TOF1, second half: with it the free version can be offered). Running trials, figures per offer, an offer with a price of its own, moving one company to another price, an offer after a cancelled plan (TOF3).

### Not in this part

Tests of plans, prices and offers (TAB5), pages and websites for an offer (TWS15, TWS6), signup links with a pack (TIP5), lead prices (order 981), the share of sales (order 979), websites per plan (order 975), discounts and vouchers, prices that fall with the number of users, the rule which of two selling companies sells (orders 991, 1270; the seller is a value from the start, 3.1).

## 3. Data model

All tables are in the platform schema; this part has no tenant table and writes no record. Client code reaches them only through `platform_api.*` functions with `security definer`, granted by name. A price names no company and no person.

### 3.1 `4220_plan_prices.sql` (TOF2)

`platform.sellers`: `key`, `name`, `country`, `active`. One row at the start: `us`, Vanyre Group LLC. A second company is a second row (order 1270); its Stripe account and the rule by country come with it.

`platform.plan_prices`:

| Column | Meaning |
| --- | --- |
| `id uuid` primary key | from `newId()` |
| `plan_key` references `plans` | |
| `seller` references `sellers`, default `us` | who sells at this price; the signup's terms name it from here |
| `livemode boolean` | true: a price of Stripe's live mode |
| `currency text` | three capital letters |
| `amount_minor bigint` | per user and interval, above 0, in the minor units of `@erp/money` |
| `interval text` | `month` or `year` |
| `tax text` | `exclusive` (default: tax, where it applies, is added at payment) or `inclusive`; Stripe's `tax_behavior` of the price |
| `stripe_price_id text` unique, null while it is being made | |
| `in_use boolean` default false | |
| `created_by uuid`, `created_at`, `used_from`, `used_until` | null `created_by`: taken over from Stripe |

- A trigger refuses every change of plan, seller, mode, currency, amount, interval, tax and of a `stripe_price_id` that is set, and every delete. So "the amount of a row never changes" is a rule of the database.
- A unique index on `(plan_key, seller, livemode, currency, interval) where in_use`: at most one in use.
- A check: `in_use` needs a `stripe_price_id`.

Added columns, all nullable or with a default: `plans.sale_currency text` (which currency a visitor is shown when a plan has several; it stays while a line of it is in use in this mode, else it becomes that of the line in use put in use first), `signups.price_id uuid`, `tenant_billing.price_id uuid` (a copy for staff's lists, never what decides a charge).

Functions (none replaces an existing one):

| Function | For | Does |
| --- | --- | --- |
| `plan_price_add(...)` | staff | Writes the line. The same id and content again: the same line; other content: `PRICE_EXISTS` |
| `plan_price_ready(id, stripe_price_id)` | staff | Sets the Stripe id once |
| `plan_price_use(id)` | staff | In the caller's transaction, under a lock on the plan: takes the old one out of use, puts this one in. Null for "none": `plan_price_stop(id)`; a line that was never used stays ready |
| `plan_price_hold_started(id)` | staff | Gives a line in use to every signup of its plan that has no price and whose company never subscribed. Called when a price is taken over, in the same transaction |
| `plan_prices_in_use(plan, livemode)` | client | The plan's prices in use, and whether any of its lines was ever in use in this mode. Whether the plan may be sold at all stays with `judgeSale` |
| `plan_price_get(id)`, `plan_price_by_stripe(stripe_price_id)` | client | One line |
| `signup_set_price(signup, price)` | client | Only while the signup is `started` and has no price, and only a price of its plan that is in use |
| `tenant_held_price(tenant, livemode)` | client | The price of the signup the company came from, while it never had a subscription and that price is of its present plan; else null. TOF3 puts a price staff gave before it |
| `tenant_price_note(tenant, price)` | client | Keeps the copy for staff after a subscription was saved |

### 3.2 Which price a company holds

One function, `priceFor(tenant, plan)` in `packages/server/src/billing/prices.ts`; everything that shows or charges a price asks it. The first line that fits:

1. The company has a current subscription and the plan is its own (the plan of our line of that price, or of its lookup key; when neither names it, `tenant_own_plan` decides, never the absence of a key): **the price on that subscription**, read from Stripe.
2. The plan is its own and `tenant_held_price` answers: that price, also when it is no longer in use.
3. Otherwise: the price in use for the plan, in `sale_currency`, by the month before by the year.

For a signup: the stored price of the signup, always. A company that chooses **another** plan gets that plan's price in use. A company that goes back to a plan it left gets the price of now.

### 3.3 Stripe

- **Mode.** `billingMode()` reads the key, as `tenant-payments/config.ts` does (`_test_` in the key: test; no key on a developer's machine or in CI: the stand-in, which counts as test). Every read of a price names the mode; a line of the other mode is never shown, sold or changed. A signup that stored a test price cannot be paid in live mode: `no_price`. So the change of the key at go-live needs no clean-up of prices.
- **Making one** (`makePrice`, called from the staff server only). The line first, with its id; then the Stripe product (the product of the plan's newest line, else one with the fixed id `erp_plan_<key>`, else made); then the Stripe price with the idempotency key `price:<id>` and the line's id in its metadata; then the answer is compared with the line; then the Stripe id is stored. Stripe forgets idempotency keys after a day, so a second try first looks for one that carries the line's id, on the plan's own product and on those of all its lines in this mode. Stopped anywhere, "Finish" on the page does the rest; twice makes one. Amounts go through `adapters/stripe-decimals.ts`.
- **No lookup key is moved, and none is set on a new price.** Existing subscriptions are recognised by theirs; a moved key would cut them from their plan. Our line leads as soon as one was in use; a line that was only made stops no sale.
- **Taking over** (`adopt`): the price found today by lookup key becomes the plan's first line, in use, after staff saw its amount; only while no line of the plan was ever in use in this mode, and not a price whose `tax_behavior` is unspecified (staff set it at Stripe first). Signups and trials that began at that price get the line in the same transaction. While a plan is sold by lookup key, no other price can be put in use before this (`take_over_first`). Until then the plan is sold as today. A plan of which a line was once in use and none is now is not sold (`no_price`); it never falls back to the lookup key.
- **Checking.** Before a Checkout is made, the Stripe price of the line is read fresh. If it is archived or differs in amount, currency, interval or tax, nothing is sold, and staff get the alert `billing_price_differs`. The page of a plan shows the same check.
- **A subscription's plan** is found by our line of its Stripe price, then by lookup key, then as today (`events.ts`). A signup's payment without a stored price is compared the same way. This step comes before anybody can put a second price in use.
- The build uses the stand-in only (`tools/stripe-mock`). No step calls Stripe, in either mode, and none buys anything. The commands for test mode and live mode go into `docs/HUMAN_TODO.md` 5.3, item 2.

### 3.4 `4200_offers.sql` (TOF1): the offer, completed

No new table. `platform.trial_offers` keeps its name; a row is now one **version** of an offer.

| Change | Meaning |
| --- | --- |
| `days` may be null | no end. Checks: null only without a card; otherwise 1 to 90 as today |
| `record_types text[]`, null: all | the **keys** of the record types the company may add to and change. The start value `contact, task` is data; no CRM word is in code |
| `family uuid` (at first the row's own id) | the versions of one offer |
| `offered boolean` default true | the version a new visitor gets. An older version stays `active` with `offered` false: a signup that was shown it can finish on it |
| `next_family uuid`, null: none | the offer a company may go on with when this one ends. None: read-only, then closed, as today |
| `per_person smallint` default 1 | only without an end: how many open workspaces one address may have on it |
| `title jsonb`, `description jsonb` | language maps for the signup page and for a page of its own |
| status `draft` | made and shown to staff, given to nobody |
| `trial_uses.no_end boolean` default false | the two rules against repetition count apart |
| `tenant_billing.offer_taken_at timestamptz` | when a company went on with another offer (for staff's lists; no rule reads it) |

- **A trigger refuses every change of what a version gives** (days, card, features, limits, record types, what follows, title, text) and of scope and plan. What may change on the row: status, `offered`, until when it is valid, how often it may be used and the count. Another plan is another offer.
- The unique code and "one per plan" hold among the versions that are `active` and `offered`. Uses are counted over the family: `uses` and `max_uses` are written to every row of it in one statement, because `plan_by_offer` and `signup_plan_by_offer` (5986, which run after 4200 on a new database and cannot be replaced here) read them from one row.
- `trials.offers.save` with other content writes a new version and takes `offered` from the old one, in one transaction; `end` ends the whole family.
- Functions replaced (only 0642 and 0643 define them, looked up on every branch): `trial_offer_resolve` (only `offered`, answers a null `days`), `signup_set_offer`, `signup_mark_trial`. New: `tenant_offer_kinds(tenant)` (the record types of the offer in force: the one whose limits `billing_state` answers; none otherwise), `offer_get(id)` (what a visitor may see of a version), `tenant_take_offer(tenant, version)`, which also counts the use and writes the row of `trial_uses`.
- `signup_mark_trial` with an end: as today, one trial per address for ever. Without an end: fewer open workspaces than `per_person`. Both: three a day per network address.
- Until the step that enforces it is in `main`, `trials.offers.save` refuses what nothing enforces yet: kinds of record (until TOF1S07) and "no end" (until TOF1S09a). Two lines in the procedure, each removed by its step.
- **`provision_tenant` stays as it is.** For an offer without days it writes the offer and no end, which is what is wanted; a test pins it, also against the body of 4502 on another branch.

### 3.5 `5998_offer_state.sql`: the offer that has no end

`billing_state` gives an offer's features and limits only in the state `trialing`. Replaced from the body in TUI26's `5990_workspace_end.sql` (final since its first step; `stable`, `rows 1` and the grants are said again), it changes in one place, the last block: the offer's `trial_features_off` and `trial_limits` are also answered when the state is `active`, the company **never had a subscription** (the same test as rule 3), has no end of a trial, and its offer has no days. No state, stage or date changes for anybody. `applyTrial` then applies them whenever they are given, not only in `trialing`.

A company that buys a plan never meets this case again: when it cancels, it ends as TUI26 decided. **An offer after a cancelled plan is not in this part's first two tracks.** `workspace_end` would go on calling such a company ended, with a day on which its data is deleted; that rule belongs to TUI26 and its deletion is not in `main` yet. TOF3 designs it together with `workspace_end`.

### 3.6 Numbers of migrations

Looked up on 31 December 2026 on `main` and on every branch of the remote, platform and tenant: no `42xx` and no number above `5994` in the platform schema.

| Track | Numbers |
| --- | --- |
| TOF1 | `4200` to `4219`; `5998` for 3.5 |
| TOF2 | `4220` to `4239` |
| TOF3 | `4240` to `4259` |

**4200 to 4299 run before 5980 to 5995 on a new database.** So nothing in them may need a table of 59xx, and none may replace a function that 59xx also replaces: the older body would win. That is why `billing_state` has a number of its own above TUI26's. TUI26 owns 5990 to 5999 and uses them up to 5995; its session leaves 5998 free. On a database that exists, a 42xx file runs after the 59xx that are applied there: it adds columns and replaces only the three functions of 0642 and 0643.

## 4. Signup and offers

### 4.1 What the signup says and stores

`signup.terms` (new, signed in, `scope: app`) takes the plan, the offer code and the seats of the address, and answers: the version's id, title and text; name and description of the plan; the seller; price per user, currency, interval, tax (`exclusive`, `inclusive`, or `unspecified` for a Stripe price that does not say), and the total for the seats (null when the plan has no price); the days (null: no end) and whether a card is needed; the names of what is left out and the limits on users, records and kinds; and what follows (`charged`, `read_only`, or the title of the next offer). It counts in the same limits as `signup.start` (a try with a code is a try with a code) and gives one answer for an unknown, retired or non-public plan, as `start` does. Unless the tax is `inclusive`, the page says under the total that tax, where it applies, is added and that the payment page shows the final amount; it names no tax and no rate.

`signup.start` takes `seen` (the version's id, days, amount, currency, interval). If they are not what holds now, nothing is written and the answer is `terms_changed`; the page shows the new terms. The amount in `seen` is only compared, never used. An older client that sends none goes on as today.

The signup stores the version (`signups.trial_offer_id`, there today) and, with TOF2, the price. Checkout is made from the stored price. **This is all a test needs:** which version and which price a signup was shown, both unchangeable.

### 4.2 The start values: two offers to test

`pnpm seed:platform --start-values` adds what is missing and changes nothing that is there; it is run once at go-live. Without the option the seed is as today, so no test installation gets an offer it did not ask for.

| | Trial | Free version |
| --- | --- | --- |
| Offer | for whoever names no code, plan `standard` | code `start-free`, plan `limited`, **draft** until staff publish it |
| Length, card | 14 days, none | no end, none |
| Features | the plan's without `domains.custom` | the plan's: `core`, `billing.self_service` (whoever pays chooses a paid plan by themselves), `records.csv`, `records.search` (so no AI) |
| Limits | `seats` 10, `records.count` 10,000 and the present guards | `limits.enforce_quotas` 1, `seats` 2, `records.count` 500, `storage.bytes` 1 GiB, `email.external` 0, `ai.tokens_month` 0 |
| Kinds of record | all | `contact`, `task` |
| After it | the free version, once it is published; else read-only | nothing: it goes on |

**No start value sets `limits.enforce`.** It would put every new customer in the mode in which the request rates and the cap on database work refuse too, and no customer has worked in that mode. The users' limit always acts. For the amounts TOF1S07 adds the limit `limits.enforce_quotas` (1: the amounts and ceilings of `limits/quota.ts` refuse for this company; rates and the cap stay in the deployment's mode). The draft of the free version carries it. What staff do when they publish the free version is one entry of `docs/HUMAN_TODO.md` (S08): a new version of the trial with `limits.enforce_quotas` 1 and the free version as what follows, and `billing.offers` switched on in `standard`. The seed changes neither.

A narrow offer gets a narrow plan and not a long list of what is off: a feature added to `standard` later must not appear in it. The plan `limited` is not public and has no price; the offer opens it, as offers do today (`plan_by_offer`).

From then on staff change them on `/plans` and `/trials`, and make others: 30 days with a card, 7 days for one campaign, no end with 5 users.

### 4.3 Beside each other, and the end

- **A link each.** `/signup?offer=<code>` shows title, text and terms of that offer. That is its page in the first cut. Pages and websites of their own link to it: `/start/<code>` (TIP5), a site in a few steps (TWS15, order 1272). The staff page of an offer copies the link.
- **At the end** of an offer with days: as today. Reminders 7 days and 1 day before, read-only for 30 days, then closed. The billing user can pay at any time at the price that was shown. Staff can extend.
- **Going on with the next offer** is a choice of the billing user: `billing.takeOffer({ offerId })`, from a running offer and in the read-only time after its end, for a company that never had a subscription; and, since TOF3S10 (Q42.306), once a plan has ended, with the offer staff named for that plan. Under the lock of the seats (`auth/seats.ts`) and in one transaction with the company's row locked: never a subscription, the version is the offered one of the family that `next_family` of the company's offer names, members and open invitations fit its `seats`; then plan, offer and `offer_taken_at` are set and the end is cleared. The mails before the end and the read-only page name it when there is one.
- **Never by itself.** A company that does nothing is closed as decided.
- **To a paid plan:** `billing.checkout`, unchanged. Plan and limits follow the payment. `billing.status` (feature `core`) carries the price the company would pay, so the amount stands beside the button also where `billing.self_service` is off (TOF2S08).

### 4.4 Where each limit is enforced

| Limit | Enforced on the server at | New work |
| --- | --- | --- |
| Users | `auth/seats.ts`, where a seat is taken, under a lock; every way in passes it | none: without a subscription the offer's or plan's `seats` holds |
| Records | `quotaRefusal('records.count')` in the gate, imports, workflows, portal, assistant | The measured count is not of the moment. **Where the limit refuses and is at most 5,000 the live records are counted at the moment of asking**, never further than the limit plus one; every site that asks for `records.count` passes the counter, and a check finds one that does not. An import asks with its number of rows. The two stores built with the system policy (`inbox/records.ts`, `schedule/records.ts`) ask too before they create. A credit note and the tax rows of a document are not asked for: a full company can still credit an invoice and post its tax |
| Kinds of record | The access policy: for a record type outside the list, `create` and `update` are off and every named action but export; reading, exporting and deleting stay | `limitWrites(policy, types)` in `@erp/permissions`. The kinds are an input of `loadAccess` and `loadPortalAccess` (`packages/config/src/server/`), beside the features, and part of the key under which a resolved configuration is kept; `portal/link`, `roleAccess` and the two stores with the system policy apply it too. A test lists every place in `packages/server/src` that gives a policy to `createRecordStore` and fails on one that neither narrows nor only reads |
| No AI | The AI's feature keys are not in the plan (`NOT_FOUND`), and `ai.tokens_month` 0 | none |
| Files | `storage.bytes` at the upload | none; may be 15 minutes late |

Because `create` is off in the policy, the page has no "New" button for such a type: the screens already follow it.

The offer's kinds are kept per company for 30 seconds in a cache of their own (`limits/offer-kinds.ts`), beside the runtime cache and not in it, because TUI26 changes that file. A company without an offer in force has none, which leaves the policy as it is.

### 4.5 A company above a limit

| Case | What happens |
| --- | --- |
| More users than the next offer allows | `takeOffer` answers `SEAT_LIMIT` with both numbers; the page links to the members. Whoever may manage members removes people first; `members.remove` becomes `lockExempt` for that, as ending sessions and revoking keys are: it then answers in a read-only, a shut and a closed workspace, with its grant, its refusals (oneself, the last admin) and its audit row unchanged |
| More records than allowed | All stay. Reading, search, changing, export and deleting work; adding does not |
| Records of kinds outside the offer | They stay: read, export, delete. With a plan that has them they can be changed again |
| The company's own pages, roles and fields | They stay in the configuration; what needs a missing feature is not shown |
| Staff change an offer | A new version. Whoever is on the old one keeps it. While an offer is in force its limits and the features it switches off win over an override of staff, as in every trial; a company that is to have other amounts gets an offer of its own before it signs up, or a paid plan. An override that wins over the offer is a later step (`autobuild/FINDINGS.md`, TOF1-F3) |
| Export | Always: an offer without an end is refused when its plan lacks `records.csv` or the offer switches it off |

## 5. Screens

| Screen | Made of (existing) | Track |
| --- | --- | --- |
| Signup: the offer's title and text, terms, price | `offer-terms.tsx`, `@erp/ui`, `formatMoney` | TOF1 |
| `/billing`: "Go on with <title of the next offer>", what it holds | `billing-page.tsx`, `ConfirmDialog`, `meter` | TOF1 |
| `/billing`: the price the company holds; the price of now beside other plans | `plan-cards.tsx`, `change-plan.tsx` | TOF2 |
| Admin `/plans/$planKey`, section "Prices": amount, currency, interval, mode, in use since, companies on it, Stripe's check | `StaffPage`, `TableBox`, `Table`, `Badge`, `FormDrawer`, `Field`, `ChoiceRow`, `ConfirmDialog` | TOF2 |
| Admin `/trials`, an offer: "No end", kinds of record, what follows, title and text, draft and publish, earlier versions, copy the link | `trials/{page,offer-form}.tsx`, `ChoiceRow`, `Field`, `Badge` | TOF1 |
| Admin `/plans/$planKey`: "After a cancellation" | `plan-form.tsx`, `ChoiceRow` | TOF3 |
| Admin `/trials`: running trials, figures per offer, an offer's price | `trials/page.tsx`, the same parts | TOF3 |
| Admin, a customer: the price it holds, "Give another price" | `views/tenants/billing-facts.tsx`, `FormDrawer` | TOF3 |

No new block. `NOT FROM BLOCKS: signup, /billing, admin: they exist as hand-coded pages because they must work without a workspace, in a closed one, or for staff over all of them; this part adds sections, not pages.`

**Settings registry:** nothing of this part fits. The registry holds what one workspace chooses (default, preset, tenant). Prices, days and limits belong to a plan or an offer and have their rows already.

## 6. Keys, rights, assistant, audit

- **Feature key** `billing.offers` (new, off): `billing.takeOffer` and its part of `/billing`. In a plan only when staff put it there; it must be in the plan the company leaves (`standard` for the trial). `signup.terms` and `signup.start` have no workspace and name `core`, as today; what they offer is decided by the rows.
- Staff procedures name `admin.core`, as all do: `plans.prices` and `plans.priceAdopt` (`tenants.read` to read, `plans.write` to take over), `plans.priceMake`, `plans.priceUse`, `plans.priceStop` (`plans.write`); offers keep `trials.offers.*`. No new permission. The role `support` reads only.
- **Billing user only**, signed in by themselves: `billing.takeOffer`, as `billing.checkout`.
- **Assistant** (`assistant/rules/`): `signup.terms` `never` (outside a workspace); `billing.takeOffer` `never`, page `/billing`; `billing.plans` stays `read`.
- **Audit:** staff's log gets `plan.price.make`, `plan.price.use`, `plan.price.stop`, `plan.price.adopt` on `plan:<key>` with amount, currency, interval, mode, and before and after; `plans.save` and `trials.offers.save` already write, the second now with the version before. The company's own log gets `billing.offer` with plan and version before and after (through `commitChange`).
- New functions get their grant by name, their rows in the isolation inputs and in `client-role.extras.json`, and an entry in the platform API contract with a line in `docs/DECISIONS.md`.

## 7. What can go wrong

| Case | Answer |
| --- | --- |
| Somebody sends another amount or a foreign price id | No procedure takes an amount to charge. `seen` is compared only. A price id is not an input of the client at all; plan and interval are |
| A price changes between the page and "Go on" | `terms_changed`; nothing was written |
| A price changes between the signup and the payment, or while Stripe's page is open | The signup's stored price is charged: the one that was shown |
| Two staff members put two prices in use at once | A lock on the plan and the unique index; the second one wins and both are in the log. The page sends the plan's version, so the second is told first (`stale`) |
| An offer is changed while somebody signs up on it | The version they were shown stays `active` and is finished. Its limits hold for that company afterwards too |
| Somebody sends the id of a draft, of an older version or of an offer for another address | The client sends a code, never decides by an id. The id in `seen` is compared; in `takeOffer` it must be the offered version of the one family the company may take |
| Making a price is cut short, or pressed twice | One line, one Stripe price (3.3) |
| Stripe says a payment twice, late or in another order | Built (5981, 5983, 0647). New here: the plan found by price line, tested with the same event twice and with the older event last |
| Seats changed on an old price | Rule 1 of 3.2: `checkPlanChange` keeps the item's price when the plan stays the same; the preview shows the same |
| An old price's line is no longer in use at the next bill | Nothing reads "in use" for a subscription. The Stripe price is never archived by us |
| Test prices in live mode | The mode is in every read and in the index |
| Many trials with new addresses | As today: a code to each address, one trial per address for ever, three a day per network address. A trial's own limits act from the first day. What a further address gains is a new empty workspace with trial limits |
| Many workspaces on an offer without an end | `per_person`, three a day per network address |
| A trial filled up, then an offer without an end | The data stays, adding stops, the users must fit first, and the kinds outside the offer cannot be changed. Reading what one has put in is not a loophole |
| Moving between plans to start a monthly limit anew | The use of a month is counted per company, not per plan |
| A company that pays or has paid calls `takeOffer` | Refused: only a company that never had a subscription can take an offer (3.5). Since TOF3S10 also one whose plan is over and that owes nothing, and only the offer that plan names |
| A payment page is open while the company takes the next offer | Both can happen. A later payment attaches the subscription and the paid plan follows: what was paid holds, and the offer's limits end with it |
| `takeOffer` twice, or together with a payment | The company's row is locked; the second finds the offer taken and answers as if done; with a subscription it is refused |
| A company that paid after a narrowed offer still sees it narrowed | The kinds are part of the key of the kept configuration (4.4), and are read again within 30 seconds |
| A plan is retired or made non-public | Built: nobody new; who has it keeps it |

### Scale and switching off (`COORDINATION.md`, section 15)

| Question | Answer | KPI |
| --- | --- | --- |
| 5,000 companies: what a normal request costs | One small read per company and process every 30 seconds, beside those that happen already; nothing per request | **KOF1**: p95 of `records.list` with and without it differs by at most 1 ms; the read at most 2 ms at 5,000 companies |
| Counting exactly near a small limit | At most 5,001 index entries; only where the limit is small | **KOF2**: p95 of the count at most 5 ms; 50 creates at once at 499 of 500: the test states the most that may remain and holds it |
| Price changes during signups | | **KOF3**: 200 signups while the price changes 20 times: every Checkout has the amount its signup was shown, 200 of 200 |
| A job killed half-way or run twice | This part adds no job. Making a price can be continued; everything else is one transaction | Q42.204 |
| Off for one company | Take away `billing.offers`; for a company on no offer also an override of `limits.enforce_quotas` or of a limit (4.5) | |
| Off for all, without a deployment | The offer ended or its earlier version offered again; the earlier price put back in use | |

## 8. Acceptance

**TOF1**

- **Q42.101** With a plan, seats or a code in the address, the signup shows plan, price per user, currency, interval, tax, total, days, and what the offer leaves out, before any button that confirms.
- **Q42.102** `signup.start` with other terms than hold now writes nothing and answers `terms_changed`; the page shows the new ones.
- **Q42.103** `terms` tells nothing about a plan or code that `start` would not tell, and shares its limits.
- **Q42.104** `seed:platform --start-values` twice gives the two offers of 4.2 and the plan `limited`; what staff changed stays; without the option nothing is added.
- **Q42.105** In a browser: signup, code, workspace, `/billing` with the days left; no card and no Stripe object.
- **Q42.106** The trial of the start offer refuses the 11th user and does not depend on `LIMITS_ENFORCE`; no start value holds `limits.enforce`.
- **Q42.107** Signup on an offer without an end makes a workspace without an end and without a Stripe object; a second one of the same address is refused.
- **Q42.108** With the free version's values the third user, the 501st record (one by one, by import, workflow, API key and portal), a deal, and every AI procedure are refused; contacts and tasks work, and so does the first use: inviting the second user, a comment, a saved view. The rates and the cap on database work are in the deployment's mode. After the payment event every kind can be added at the next request.
- **Q42.109** `takeOffer` from a running offer and from an ended one: every record is still readable and can be exported and deleted, those of other kinds too; with more users than allowed, with an invitation sent at the same moment, or for a company that ever had a subscription, it is refused and changes nothing. `members.remove` in a read-only, shut and closed workspace: only with its grant, never oneself or the last admin, with its audit row.
- **Q42.110** From an offer without an end to a paid plan by `billing.checkout`: the plan's features and limits hold at the next request after the payment event. Cancelled later, the company does not fall back to the offer, and `workspace_end` answers for it what it answers for any cancelled company.
- **Q42.111** Somebody of another company, a portal user, a member who is not the billing user, an API key, and staff signed in for support cannot call `takeOffer`.
- **Q42.112** Every answer of `billing_state` for a company that is not on an offer without an end is the one before, compared over all its cases; for one that is, state, stage and dates are the ones before, and only features and limits are added.
- **Q42.113** An offer is changed between terms, start, code and workspace: each signup ends on the version it was shown, and that version's limits hold in its workspace; no statement changes what a version gives.
- **Q42.114** Three offers made in the admin app only (7 days for a campaign; 30 days with a card; no end with 5 users) work beside each other, each by its link, without a line of code. No file outside the seed and tests names `limited`, `start-free` or 14 days (a check looks for them).

**TOF2**

- **Q42.201** No statement changes the amount, currency, interval, tax, mode or plan of a price, nor deletes it, whoever runs it.
- **Q42.202** Never two in use for one plan, mode, currency and interval, with 20 changes at once.
- **Q42.203** `priceUse` works inside a transaction it is given and is undone with it.
- **Q42.204** `makePrice`, stopped after each of its parts and run again, and run twice at once, gives one line and one Stripe price.
- **Q42.205** The amount Stripe answers differs from the line: not usable, and said.
- **Q42.206** A signup stores its price; after a change of the price its Checkout has the old amount, for a trial without a card also 14 days later, and also when the trial began before the plan's price was taken over.
- **Q42.207** A paying company adds a user after a price change: preview, charge and the page show the price it holds, also when that price has no lookup key. On another plan it gets the price in use. A company without a subscription sees the amount it would pay beside the button, with `billing.self_service` off.
- **Q42.208** A subscription on a price without lookup key gets the right plan by `created`, `updated` and a late event, each delivered twice.
- **Q42.209** A payment for another price than the signup's is not taken for it (`billing_unmatched_open`).
- **Q42.210** Lines of test mode are neither shown nor sold with a live key, and the other way round (with made-up keys and the stand-in; nothing is called).
- **Q42.211** While no line of a plan was ever in use, it is sold as before this part, drafts or not. Once one was in use, lines alone decide: none in use is not sold.
- **Q42.212** Staff see, make, take over, use and stop prices in the browser, at 360 px and by keyboard; `support` sees only; each change is in the log.
- **Q42.213** O1 to O8 of `docs/design/part-43.md` 10.2 each have a test that names them.

**TOF3**

- **Q42.301** Running trials with their last day, sorted by it, 5,000 of them in pages.
- **Q42.302** Per offer: signups, workspaces, paying; the same numbers as the rows they come from.
- **Q42.303** An offer's version names a price of its plan (`price_id`, `4240`); whoever comes by it is shown, stores and pays that one.
- **Q42.304** Staff give one company another price of its plan from the next period on; the customer is told by mail before; the log has who and why.

## 9. The cut

Models by `COORDINATION.md` section 13 (Opus high, Sonnet medium, Fable high). A step marked **T26** touches a file of TUI26 and starts when TUI26's **first part** is in `main` (its S01 to S04a and S05: migrations 5990 to 5995, the customer's billing page), expected a day after this review; none waits for its staff page or its deletion. All others can start at once, from `main`. Should the first part be late: TOF1S09a and TOF2S07 can be built on a branch that has TUI26's branch merged in (`billing_state` is final there, `events.ts` is changed there); the other T26 steps wait for its S05, which changes the billing page and buying again.

### TOF1: the signup says the truth; offers of any kind

| Step | Title and files | Needs | Tests | Build | Review |
| --- | --- | --- | --- | --- | --- |
| S01 | `signup.terms`, `seen`, `terms_changed`: `procedures/signup.ts`, contract `signup.ts`, new `billing/sale-price.ts`, rules `signup.ts` | - | Q42.101 to 103 on the server | Opus, high | Opus, high |
| S02 | The terms on the signup pages: `views/signup/**`, catalog | S01 | component tests; 360 px; both directions | Sonnet, medium | Opus, high |
| S03 | Start values, the trial: `tools/seed/platform.mjs`, `docs/HUMAN_TODO.md` | - | Q42.104 (trial), 106 | Sonnet, medium | Opus, high |
| S04 | A trial without a card in the browser: `e2e/signup-trial.spec.ts` | S02, S03 | Q42.105 | Sonnet, medium | Opus, high |
| S05 | Acceptance of the first half; **first pull request** | S04 | `pnpm verify`, `pnpm test:e2e` | Sonnet, medium | Fable, high (sign-up) |
| S06 | `4200`: offers completed, versions, functions, contracts, isolation inputs; `server-admin/src/procedures/trials.ts`, which refuses kinds and "no end" for now | - | Q42.113; definer rules; 20 at once | Opus, high | Opus, high |
| S07 | Kinds of record, `limits.enforce_quotas` and the exact count: `@erp/permissions`, `packages/config/src/server/{loader,portal,portal-link}.ts`, `packages/config/src/fair-use.ts`, `role-access.ts`, `portal/link.ts`, `inbox/records.ts`, `schedule/records.ts`, `limits/{quota,offer-kinds}.ts` and the sites that ask for `records.count` | S06 | Q42.108, KOF1, KOF2 | Opus, high | Fable, high (permissions) |
| S08 | The staff's offer page: `apps/admin/src/routes/trials/**`, the second start offer (a draft; publishing it is refused until S09a) | S06 | component tests; Q42.114 in the browser with the two offers that have an end | Sonnet, medium | Opus, high |
| S09a | `5998`, `applyTrial`, `shell/locks.ts`, signup without an end: `middleware/allowance.ts`, `procedures/signup.ts`, `views/signup/**`, `procedures/trials.ts` ("no end" allowed). **T26** (the database only) | S06, S07 | Q42.107, 110, 112 | Opus, high | Fable, high (money) |
| S09b | `billing.takeOffer`, `/billing`, `members.remove`, the mails: `procedures/billing.ts`, `views/billing/**`, contract `members.ts`. **T26** | S09a, TOF2S09 | Q42.109, 111 | Opus, high | Fable, high (money, permissions) |
| S10 | Acceptance, documents, KPIs; Q42.114 with its third offer (no end, kinds) in the browser. **T26** | S08, S09b | all | Sonnet, medium | Opus, high |

At the same time: S01, S03 and S06; then S02, S07 and S08; then S04. **Staff cannot save or publish an offer with kinds before S07, nor one without an end before S09a:** `trials.offers.save` refuses them until those steps remove the refusal.

### TOF2: prices

| Step | Title and files | Needs | Tests | Build | Review |
| --- | --- | --- | --- | --- | --- |
| S01 | A change of seats keeps the price: `billing/change.ts`; the rule for Stripe until S02 to S10 are in `main`: `docs/HUMAN_TODO.md` | - | Q42.207 with today's prices and with a price without lookup key | Opus, high | Fable, high (money) |
| S02 | `4220`, functions, contracts, isolation inputs | - | Q42.201 to 203 | Opus, high | Opus, high |
| S03 | `billing/prices.ts` (mode, `priceFor`, check), `makePrice` and `adopt` in `server-admin/src/prices/`, the stand-in's products and prices in a file of its own | S02 | Q42.204, 205, 210, 211 | Opus, high | Fable, high (money) |
| S04 | Staff procedures: `server-admin/src/procedures/plans.ts`, admin contract | S03 | rights, `stale`, audit | Opus, high | Opus, high |
| S05 | Section "Prices": `apps/admin/src/routes/plans/prices.tsx` | S04 | Q42.212 | Sonnet, medium | Opus, high |
| S06 | The signup stores the price, Checkout is made from it: `procedures/signup.ts`, `sale-price.ts`, `checkout.ts`, `open-checkout.ts`. **T26** | S03, TOF1S01 | Q42.206, KOF3 | Opus, high | Fable, high (money) |
| S07 | Events: plan by price line, the purchase compared with the stored price: `events.ts`, `plugin.ts`, and `runsOn` in `change.ts`. **T26** | S03 | Q42.208, 209 | Opus, high | Fable, high (money) |
| S08 | `billing.plans`, `preview`, `checkout` show and use the held price, `billing.status` the amount to pay: `procedures/billing.ts`. **T26** | S01, S06 | Q42.207 | Opus, high | Opus, high |
| S09 | `/billing` shows it: `views/billing/**`; `e2e/plan-prices.spec.ts`: staff change a price, an old customer adds a user, a new one signs up. **T26** | S05, S08 | the whole way in a browser | Sonnet, medium | Opus, high |
| S10 | Acceptance, documents, O1 to O8, KPIs. **T26** | all | Q42.213 | Sonnet, medium | Fable, high (money) |

At the same time: S01 and S02; then S03; then S04, S06 and S07; then S05 and S08. **S01 is needed to go live. S02 to S10 are needed before a price is changed for the first time**, and follow at once: until they are in `main` there is one price per plan, the one with the lookup key, and nobody changes it or moves a lookup key at Stripe (`docs/HUMAN_TODO.md` 5.3 gets the line with S01). **Nobody puts a second price in use before S07 is in `main`:** the track is merged as a whole, or S04 waits for S07.

**Files both tracks change:** `procedures/signup.ts` (TOF1S01 first, TOF2S06 after it, TOF1S09a last); `sale-price.ts` (made by TOF1S01 with today's `priceObjectOf`; TOF2S06 replaces its inside, not its form); `procedures/billing.ts` and `views/billing/**` (TOF2S08 and S09 first, TOF1S09b after them).

### TOF3: after both

8 steps: running trials (procedure and page), figures per offer, an offer's price (`4240`: `price_id` on the version; `signup.terms` and `signup_set_price` then take it before the price in use), moving one company to another price (Fable reviews), its mail, the customer's page for staff, an offer after a cancelled plan (`plans.next_family`; `workspace_end` must then stop calling such a company ended, so it waits for TUI26's deletion), acceptance. Needs TOF1 and TOF2. Its spec is written when they are in `main`.

### What the tests of part 43 find ready

O1 to O8 (TOF2, Q42.213). For an offer: a version is the id of a row, as TAB5 expects (its 10.2); it cannot change while a test runs; the signup carries it. A draft is what "show staff first" needs: the AI or a test may prepare one, staff publish. TAB5 adds its status `test` in its own migration, and must count "no end" (`days` null) as longer than any number in its limit `offer_trial_days_most`. A code is a promise and is not counted in a draw at signup (part 43, D15); offers that are compared by their pages are compared by the test of those pages (TWS6), with the version from the signup.

## 10. Open points, with what is taken

Staff can change each value without a deployment; the others are cheap to change later.

| # | Point | Taken |
| --- | --- | --- |
| 1 | The price of `standard` | None in code. Staff enter it, or take over the one at Stripe. Without one nobody can buy, and a trial works |
| 2 | Users and records in the first trial | 10 and 10,000 |
| 3 | Do companies belong to "contacts and tasks"? | No, as the owner said it. A contact can be added without one. Staff add `company` to the list with one word |
| 4 | Is the free version offered at go-live? | It is a draft; staff publish it with one press |
| 5 | After an offer: the next one by itself? | No, by choice. A third value "goes on by itself" can be added to the version later |
| 5a | After a cancelled plan: an offer? | Not yet (3.5): TOF3, with `workspace_end` |
| 6 | Workspaces without an end that nobody uses | They stay. No rule until there are enough to cost something |
| 7 | VAT and US sales tax | Added to the price (`exclusive`), worked out by Stripe at payment; the page says that tax is added where it applies and names none |
| 8 | Several currencies, and by the year | The table can hold them; the signup shows `sale_currency` by the month. A choice comes when staff have two in use |
| 9 | The second selling company (orders 991, 1270) | Not built. Ready: the seller on every price line and in its uniqueness. To come with it: its key at Stripe, its own webhook, the rule by the customer's country, and that a company stays with the seller of the price it holds |
| 10 | How long a stored price holds for a company that never paid | As long as its workspace is open. After a subscription that ended it buys at the price of now |
| 11 | A customer on an old price wants the new, lower one | Staff, from TOF3 on; until then by changing plans or at Stripe |
| 12 | Going back to an earlier offer | Its earlier version is offered again; nothing is written anew |
