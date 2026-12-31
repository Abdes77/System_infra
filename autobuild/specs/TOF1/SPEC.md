# Spec of track TOF1: a signup that says what it gives, and offers of any kind

Part 42, plans, prices and offers (`docs/REQUIREMENTS.md` sections 1, 9, 17; board orders 974, 977, 1264, 1270 to 1272). Design: `docs/design/part-42.md`; **read sections 1, 3.4 to 3.6, 4, 5, 6 and 7 of it.**

Step ids `TOF1S01` and so on. Migrations: platform `4200` to `4219`, and `5998` for S09a only. Branch `claude/final-build-tof1`.
Needs: nothing for S01 to S08; **S09a, S09b and S10 need the first part of TUI26 in `main`** (migrations 5990 to 5995 and the customer's billing page; not its staff page or its deletion). S01 to S05 are needed to go live and go into `main` as a first pull request; the rest follows as a second one. Corrections of the independent review (`docs/design/part-42-review.md`) are in this text.

**The idea:** a trial and a free version are both rows of one table, the offer: plan, length or no end, card or not, what is left out, limits, kinds of record, what follows. The 14-day trial and the free version are the first two to be tested. **No branch in code is named after either, and no number of theirs is in code.**

## Where the track starts

- **The trial without a card is built, server and client. Do not build it again.** `packages/server/src/procedures/signup.ts`: `start` asks `judgeSale`, then `trial_offer_resolve`, `signup_create`, `signup_set_offer`, sends a six-digit code; `verify` checks it, calls `signup_mark_trial` and `provision`; a refused trial goes on to Checkout. `signups.trial_offer_id` holds the offer.
- Several offers beside each other exist: `scope` `campaign` with a code (`/signup?offer=<code>`), `prospect`, and one `plan` offer per plan. An offer can open a plan that is not public (`plan_by_offer`, 5986).
- `apps/client/src/views/signup/`: `signup.tsx`, `account-form.tsx`, `offer-terms.tsx` ("no price, no plan name": S02 changes this), `trial-code.tsx`, `done.tsx`, `asked.ts`, `rules.ts`.
- `platform_api.billing_state` reads the offer's row: features and limits only in the state `trialing`. TUI26 replaces it in `5990`, and that body is final. `applyTrial` (`middleware/allowance.ts`) lays them over the plan's.
- `trials.offers.save` (`packages/server-admin/src/procedures/trials.ts`) updates the row in place, also for those who have it. Page: `apps/admin/src/routes/trials/{page,offer-form,queries}`.
- `trial_offer_resolve` and `signup_set_offer` are defined in 0642 only, `signup_mark_trial` in 0643 only. `trial_offers.code` is unique over all rows; `created_by` is `not null`.
- `limits/quota.ts`, `limits/mode.ts`: limits other than users refuse only with `limits.enforce` 1 or `LIMITS_ENFORCE=1`, and then the request rates and the cap on database work refuse too (`limits/rate.ts`, `front-door.ts`). **No start value and no offer of this track sets `limits.enforce`.** `auth/seats.ts` always refuses.
- `plan_by_offer` and `signup_plan_by_offer` (5986) read `status`, `valid_until`, `uses` and `max_uses` of one offer row. They run after `4200` on a new database, so `4200` cannot replace them.
- `loadAccess` and `loadPortalAccess` are in `packages/config/src/server/{loader,portal}.ts` and keep resolved configurations under a key (`resolvedKey`) of tenant, version, reader, features and roles. `inbox/records.ts` and `schedule/records.ts` build their store with `systemPolicy()`.
- `provision_tenant` (3111; a branch has 4502) needs an offer without a card for the status `trial`; with `days` null it writes no end. **Do not replace it; pin this with a test.**

## Rules that hold for every step

- Values are rows. Start values stand only in the seed.
- Platform tables are reached by the client only through `platform_api.*`: `security definer`, `set search_path = pg_catalog, platform, pg_temp`, revoked from public, granted by name; each has its row in `packages/server/test/isolation-inputs/platform-api.ts`, `packages/db/test/client-role.extras.json` and `packages/db/src/{platform-api,contract}.ts`.
- **`42xx` runs before `59xx` on a new database**: no 42xx file uses a table of 59xx or replaces a function that 59xx also replaces.
- No CRM word outside `templates/crm`: an offer's record types are data. No new block, no new settings table, no new table.
- Money in minor units with a currency. Nothing calls Stripe: the stand-in only.
- Texts from the catalog (an offer's title and text are language maps on its row), `start` and `end`, 360 px, keyboard and screen reader, loading, empty and error states.
- The new feature key starts off. Every procedure has its row in the assistant's rules and in K2.
- Gates: `autobuild/COORDINATION.md` section 7. Fix the code, never weaken a test.
- The repository is public: no secret, no address of a person, no description of how a limit could be passed, in code, tests, reports or commit messages.

## Requirements

- **Q42.101 Terms.** `signup.terms({ planKey?, offer?, seats? })`, feature `core`, scope `app`, `effect: 'read'`, signed in: `offer` (version id, title, description, days or null, cardRequired, featuresOff by name, limits on users and records, kinds) or none, `plan`, `seller`, `price` (`amount`, `currency`, `interval`, `tax`) or null, `total`, `after`: `charged`, `read_only`, or the next offer's title. Members that need `4200` or `4220` are optional until then. The price comes from `salePriceOf(planKey)` in the new `packages/server/src/billing/sale-price.ts`, which calls `priceObjectOf` with `fresh` until TOF2S06 changes its inside. The page shows all of it before any button that confirms.
- **Q42.102 Seen.** `signup.start` takes `seen?: { offerId, days, amount, currency, interval }` and answers `VALIDATION` `terms_changed` at `seen` before the first write when it does not hold. It is compared and never used. Without `seen`: as today.
- **Q42.103 Nothing is learned.** `terms` counts in the buckets `signup.offer:<user>` and `signup.address:<hash>` of `start`, has its own limit of 60 a minute per user, and gives one answer for an unknown, retired or non-public plan and for a code that is wrong, over, used up or a draft.
- **Q42.104 Start values**, design 4.2: `pnpm seed:platform --start-values` adds the trial (S03) and the plan `limited` with the draft `start-free` (S08). `docs/HUMAN_TODO.md` gets what staff do when they publish the free version (design 4.2). `created_by` is the first staff member with the role `owner`; without one it says so and writes nothing. Twice is once; what staff changed stays.
- **Q42.105 In the browser.** `e2e/signup-trial.spec.ts`: terms, code, workspace, days left on `/billing`; no Stripe object in the stand-in.
- **Q42.106 The trial's size.** The start values of the trial hold `seats` 10, `records.count` 10,000 and the present guards, and no `limits.enforce`. The 11th user is refused without `LIMITS_ENFORCE`. The amounts refuse from S07 on, for an offer that holds `limits.enforce_quotas` 1.
- **Q42.113 Versions** (`4200_offers.sql`, design 3.4): columns, trigger, indexes on `active` and `offered` rows, uses counted over the family. A save with other content is a new version in one transaction with the old one's `offered`. A signup that holds the older version finishes on it. `draft` is never resolved, by code or otherwise. `uses` and `max_uses` are the same on every row of a family, written in one statement under a lock on the family's first row. **`trials.offers.save` refuses to save or publish `recordTypes` (`not_yet`) until S07 and `days: null` until S09a**; each of those steps removes its refusal and has the test that it is gone. The seed's draft of the free version is written as a draft before that and is given to nobody.
- **Q42.107 Without an end:** the same way through `start` and `verify`; `signup_mark_trial` counts open workspaces against `per_person` instead of "once for ever"; the funnel event stays `trial_started`, with the version's id where it is read. `signup.start` answers `trial.days` null; the contract and the pages take it.
- **Q42.108 Limits on the server**, for the member API, API keys, imports, workflows, the portal, links, inbound mail and bookings:
  - `limitWrites(policy, types)` in `@erp/permissions` (pure; `types` are keys, found through the schema): for every type outside the list, and for `all`, `create` and `update` are not allowed and of the named actions only `export` stays; `read`, `delete`, `hidden`, `readonly` as they are.
  - The kinds are an **input** of `loadAccess` and `loadPortalAccess`, beside `features`, given by the server at each request, and a part of `resolvedKey`: a configuration kept for one list of kinds is never answered for another. `portal/link.ts`, `roleAccess`, `inbox/records.ts` and `schedule/records.ts` apply `limitWrites` to their policy too; what the last two do with a refused write stays theirs. A test lists every caller of `createRecordStore` in `packages/server/src` and fails on one that neither narrows nor only reads; staff's own store (`server-admin`) is not narrowed.
  - `limits/offer-kinds.ts`: `tenant_offer_kinds`, 30 seconds per company and process. **Not** in `middleware/runtime.ts` (TUI26 changes it). A failed read keeps the last answer, else throws: it never opens a type. After a payment event the next read is the new one within those 30 seconds.
  - **`limits.enforce_quotas`** (new key of `packages/config/src/fair-use.ts`, default null): with 1, `reached()` of `limits/quota.ts` refuses for this company whatever the mode; `limitsMode`, the rates and the cap on database work do not read it. Its name for staff: `apps/admin/src/routes/plans/limit-names.ts`.
  - `quotaRefusal('records.count', add)`: where the limit refuses and is at most 5,000, live records are counted now, at most limit + 1, through `count?: () => Promise<number>` of `QuotaContext`, which `@erp/records` provides. Every site that asks for `records.count` passes it (the gate, `procedures/csv.ts`, `imports/start.ts`, `import-schedules/fire.ts`, `workflows/steps/createRecord.ts`, `portal/data.ts`, `ai/actions.ts`), the two system stores ask before a create, and a check fails on a site without it. Exact to within the requests in flight; KOF2 states the bound.
  - The test of the free version's values also walks the first use (the second user invited, a contact, a task, a comment, a saved view) and the payment: every kind can be added at the next request after the event.
- **Q42.112 State** (S09a; `5998_offer_state.sql`, design 3.5): the body of `5990`, with `stable`, `rows 1` and the grants said again, changed in its last block only: the offer's features and limits are also answered when `v_state = 'active'`, `not v_ever_subscribed`, `v_trial_ends is null` and the offer's `days` is null. Every answer compared with the old body over every combination of its inputs: state, stage and dates never differ. `workspace_end` is not touched. `applyTrial` applies what is given in `active` too; look at `shell/locks.ts`, which asks for `trialing`.
- **Q42.109 The next offer** (S09b). `billing.takeOffer({ offerId })`, feature `billing.offers`, scope `tenant`, `lockExempt`, `effect: 'change'`, billing user only; design 4.3. Only for a company that never had a subscription (`has_subscription` otherwise): **an offer after a cancelled plan is TOF3's**. Members and open invitations are counted under the lock of `auth/seats.ts`, held until the platform transaction is done: `SEAT_LIMIT` with both numbers. `offer_changed` when the version is not the offered one. `tenant_take_offer` sets plan, offer and `offer_taken_at`, clears the end, counts the use and writes the row of `trial_uses`. Then the audit `billing.offer` through `commitChange`, as `billing.change` writes its own; a call that finds the offer taken writes a missing audit row and answers as done. `billing.status` gets the optional `nextOffer`. `members.remove` becomes `lockExempt` (a change of permissions: its own line in `docs/DECISIONS.md`); tests in a read-only, a shut and a closed workspace: only with `manageMembers`, never oneself or the last admin, with its audit row. The mails before the end name the next offer.
- **Q42.110, 111** Paying, cancelling later, and who may not: design section 8.
- **Q42.114 Any offer, no code.** The staff page makes it: no end, kinds, what follows, title and text, draft, publish, earlier versions, copy the link. An offer without an end is refused when its plan lacks `records.csv`. A check finds `limited`, `start-free` or 14 days outside the seed and tests.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KOF1: p95 of `records.list` with and without the offer's kinds; the read at 5,000 companies | at most 1 ms more; at most 2 ms | `node tools/kpi/plans.mjs --only KOF1 --gate` |
| KOF2: p95 of the exact count at 5,000 records; 50 creates at once at 499 of 500 | at most 5 ms; the bound the test states | `node tools/kpi/plans.mjs --only KOF2 --gate` |

## What changes for people using the app

Whoever signs up sees the terms before they go on. Paying customers notice nothing.

## Frozen clauses changed

The list of `platform_api` functions grows, `trial_offer_resolve` and `signup.start` may answer null days, `loadAccess` and `loadPortalAccess` take the kinds, `members.remove` becomes `lockExempt`. Each has its line in `docs/DECISIONS.md` and an independent review.

## Browser time

At most 60 seconds: `e2e/signup-trial.spec.ts` 25 s, `e2e/offers.spec.ts` 25 s, `e2e/admin/plans-offers.spec.ts` 10 s more. All other states by component tests.

## Owns, and shared files

Owns `billing/sale-price.ts` (its form), `limits/offer-kinds.ts`, `limitWrites`, `procedures/trials.ts`, `apps/admin/src/routes/trials/**`. Shared: `procedures/signup.ts` (S01, then TOF2S06, then S09a), `procedures/billing.ts` and `views/billing/**` (S09b after TOF2S09), `tools/seed/platform.mjs`.

## Out of scope

Price lines (TOF2), an offer's own price, running trials and figures (TOF3), pages and websites for an offer (TIP5, TWS15), tests (TAB5), going on with the next offer by itself, an offer after a cancelled plan (TOF3, with `workspace_end`).

## Step outline

Titles, files, needs, tests and what runs at the same time: design section 9. Every review is done by an agent that did not see the work.

| Step | Kind | Build | Review | Covers |
| --- | --- | --- | --- | --- |
| TOF1S01 Terms and `seen` on the server | build | Opus, high | Opus, high | 101 102 103 |
| TOF1S02 Terms on the signup pages | ui | Sonnet, medium | Opus, high | 101 102 |
| TOF1S03 Start values, the trial | build | Sonnet, medium | Opus, high | 104 106 |
| TOF1S04 A trial in the browser | test | Sonnet, medium | Opus, high | 105 |
| TOF1S05 Acceptance, first pull request | accept | Sonnet, medium | Fable, high | 101 to 106 |
| TOF1S06 `4200`, versions, functions | build | Opus, high | Opus, high | 113 |
| TOF1S07 Kinds of record, `limits.enforce_quotas`, exact count | build | Opus, high | Fable, high | 108 |
| TOF1S08 The staff's offer page, second start offer; 114 with the two offers that have an end | ui | Sonnet, medium | Opus, high | 104 114 |
| TOF1S09a `5998`, `applyTrial`, signup without an end (after TUI26's first part) | build | Opus, high | Fable, high | 107 110 112 |
| TOF1S09b `billing.takeOffer`, `/billing`, `members.remove`, the mails (after TUI26's first part and TOF2S09) | build | Opus, high | Fable, high | 109 111 |
| TOF1S10 Acceptance, documents, KPIs; 114 with its third offer in the browser | accept | Sonnet, medium | Opus, high | all |
