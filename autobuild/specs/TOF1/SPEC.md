# Spec of track TOF1: a signup that says what it gives, and offers of any kind

Part 42, plans, prices and offers (`docs/REQUIREMENTS.md` sections 1, 9, 17; board orders 974, 977, 1264, 1270 to 1272). Design: `docs/design/part-42.md`; **read sections 1, 3.4 to 3.6, 4, 5, 6 and 7 of it.**

Step ids `TOF1S01` and so on. Migrations: platform `4200` to `4219`, and `5998` for S09 only. Branch `claude/final-build-tof1`.
Needs: nothing for S01 to S08; **S09 and S10 need TUI26 in `main`**. S01 to S05 are before the first paying customer and go into `main` as a first pull request; the rest follows as a second one.

**The idea:** a trial and a free version are both rows of one table, the offer: plan, length or no end, card or not, what is left out, limits, kinds of record, what follows. The 14-day trial and the free version are the first two to be tested. **No branch in code is named after either, and no number of theirs is in code.**

## Where the track starts

- **The trial without a card is built, server and client. Do not build it again.** `packages/server/src/procedures/signup.ts`: `start` asks `judgeSale`, then `trial_offer_resolve`, `signup_create`, `signup_set_offer`, sends a six-digit code; `verify` checks it, calls `signup_mark_trial` and `provision`; a refused trial goes on to Checkout. `signups.trial_offer_id` holds the offer.
- Several offers beside each other exist: `scope` `campaign` with a code (`/signup?offer=<code>`), `prospect`, and one `plan` offer per plan. An offer can open a plan that is not public (`plan_by_offer`, 5986).
- `apps/client/src/views/signup/`: `signup.tsx`, `account-form.tsx`, `offer-terms.tsx` ("no price, no plan name": S02 changes this), `trial-code.tsx`, `done.tsx`, `asked.ts`, `rules.ts`.
- `platform_api.billing_state` reads the offer's row: features and limits only in the state `trialing`. TUI26 replaces it in `5990`. `applyTrial` (`middleware/allowance.ts`) lays them over the plan's.
- `trials.offers.save` (`packages/server-admin/src/procedures/trials.ts`) updates the row in place, also for those who have it. Page: `apps/admin/src/routes/trials/{page,offer-form,queries}`.
- `trial_offer_resolve` and `signup_set_offer` are defined in 0642 only, `signup_mark_trial` in 0643 only. `trial_offers.code` is unique over all rows; `created_by` is `not null`.
- `limits/quota.ts`, `limits/mode.ts`: limits other than users refuse only with `limits.enforce` 1 or `LIMITS_ENFORCE=1`. `auth/seats.ts` always does.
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
- The repository is public: no secret, no address of a person, no description of how a limit could be passed.

## Requirements

- **Q42.101 Terms.** `signup.terms({ planKey?, offer?, seats? })`, feature `core`, scope `app`, `effect: 'read'`, signed in: `offer` (version id, title, description, days or null, cardRequired, featuresOff by name, limits on users and records, kinds) or none, `plan`, `seller`, `price` (`amount`, `currency`, `interval`, `tax`) or null, `total`, `after`: `charged`, `read_only`, or the next offer's title. Members that need `4200` or `4220` are optional until then. The price comes from `salePriceOf(planKey)` in the new `packages/server/src/billing/sale-price.ts`, which calls `priceObjectOf` with `fresh` until TOF2S06 changes its inside. The page shows all of it before any button that confirms.
- **Q42.102 Seen.** `signup.start` takes `seen?: { offerId, days, amount, currency, interval }` and answers `VALIDATION` `terms_changed` at `seen` before the first write when it does not hold. It is compared and never used. Without `seen`: as today.
- **Q42.103 Nothing is learned.** `terms` counts in the buckets `signup.offer:<user>` and `signup.address:<hash>` of `start`, has its own limit of 60 a minute per user, and gives one answer for an unknown, retired or non-public plan and for a code that is wrong, over, used up or a draft.
- **Q42.104 Start values**, design 4.2: `pnpm seed:platform --start-values` adds the trial (S03) and the plan `limited` with the draft `start-free` (S08). `created_by` is the first staff member with the role `owner`; without one it says so and writes nothing. Twice is once; what staff changed stays.
- **Q42.105 In the browser.** `e2e/signup-trial.spec.ts`: terms, code, workspace, days left on `/billing`; no Stripe object in the stand-in.
- **Q42.106 An offer's limits act** without `LIMITS_ENFORCE`, because the start values carry `limits.enforce` 1.
- **Q42.113 Versions** (`4200_offers.sql`, design 3.4): columns, trigger, indexes on `active` and `offered` rows, uses counted over the family. A save with other content is a new version in one transaction with the old one's `offered`. A signup that holds the older version finishes on it. `draft` is never resolved, by code or otherwise.
- **Q42.107 Without an end:** the same way through `start` and `verify`; `signup_mark_trial` counts open workspaces against `per_person` instead of "once for ever"; the funnel event stays `trial_started`, with the version's id where it is read.
- **Q42.108 Limits on the server**, for the member API, API keys, imports, workflows, the portal and links:
  - `limitWrites(policy, types)` in `@erp/permissions` (pure): for every type outside the list, and for `all`, `create` and `update` are not allowed and of the named actions only `export` stays; `read`, `delete`, `hidden`, `readonly` as they are. Applied in `loadAccess`, `loadPortalAccess`, `portal/link.ts` and `roleAccess`, so that the resolved configuration shows no "New". A test lists every caller of `createRecordStore` and says where its policy comes from.
  - `limits/offer-kinds.ts`: `tenant_offer_kinds`, 30 seconds per company and process. **Not** in `middleware/runtime.ts` (TUI26 changes it). A failed read keeps the last answer, else throws: it never opens a type.
  - `quotaRefusal('records.count', add)`: with `enforce` and a limit of at most 5,000, live records are counted now, at most limit + 1, through a counter `@erp/records` gives. No lock: requests of the same moment may each pass.
- **Q42.112 State** (`5998_offer_state.sql`, design 3.5): one added case; every other answer compared with the old body over every combination of its inputs. `applyTrial` applies what is given in `active` too; look at `shell/locks.ts`, which asks for `trialing`.
- **Q42.109 The next offer.** `billing.takeOffer({ offerId })`, feature `billing.offers`, scope `tenant`, `lockExempt`, `effect: 'change'`, billing user only; design 4.3. `SEAT_LIMIT` with both numbers; `offer_changed` when the version is not the offered one. Audit `billing.offer` through `commitChange`. Twice is once. `billing.status` gets the optional `nextOffer`. `members.remove` becomes `lockExempt`. The mails before the end name the next offer.
- **Q42.110, 111** Paying, cancelling later, and who may not: design section 8.
- **Q42.114 Any offer, no code.** The staff page makes it: no end, kinds, what follows, title and text, draft, publish, earlier versions, copy the link. An offer without an end is refused when its plan lacks `records.csv`, and cannot be published until `5998` is there. A check finds `limited`, `start-free` or 14 days outside the seed and tests.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KOF1: p95 of `records.list` with and without the offer's kinds; the read at 5,000 companies | at most 1 ms more; at most 2 ms | `node tools/kpi/plans.mjs --only KOF1 --gate` |
| KOF2: p95 of the exact count at 5,000 records; 50 creates at once at 499 of 500 | at most 5 ms; no more than were asked at the same moment | `node tools/kpi/plans.mjs --only KOF2 --gate` |

## What changes for people using the app

Whoever signs up sees the terms before they go on. Paying customers notice nothing.

## Frozen clauses changed

The list of `platform_api` functions grows, `trial_offer_resolve` may answer null days, `members.remove` becomes `lockExempt`. Each has its line in `docs/DECISIONS.md` and an independent review.

## Browser time

At most 60 seconds: `e2e/signup-trial.spec.ts` 25 s, `e2e/offers.spec.ts` 25 s, `e2e/admin/plans-offers.spec.ts` 10 s more. All other states by component tests.

## Owns, and shared files

Owns `billing/sale-price.ts` (its form), `limits/offer-kinds.ts`, `limitWrites`, `procedures/trials.ts`, `apps/admin/src/routes/trials/**`. Shared: `procedures/signup.ts` (S01, then TOF2S06, then S09), `procedures/billing.ts` and `views/billing/**` (S09 after TOF2S09), `tools/seed/platform.mjs`.

## Out of scope

Price lines (TOF2), an offer's own price, running trials and figures (TOF3), pages and websites for an offer (TIP5, TWS15), tests (TAB5), going on with the next offer by itself.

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
| TOF1S07 Kinds of record, exact count | build | Opus, high | Fable, high | 108 |
| TOF1S08 The staff's offer page, second start offer | ui | Sonnet, medium | Opus, high | 104 114 |
| TOF1S09 `5998`, without an end, `billing.takeOffer` (after TUI26) | build | Opus, high | Fable, high | 107 109 to 112 |
| TOF1S10 Acceptance, documents, KPIs (after TUI26) | accept | Sonnet, medium | Opus, high | all |
