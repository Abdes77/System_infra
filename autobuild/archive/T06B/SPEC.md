# Spec of track T06B: plans, trials and billing stages

Work group F16 of `docs/plan/ROADMAP.md` (without billing by usage, which is track T06D), third
track of part 6 of `docs/plan/BUILD_ORDER.md`. The design is `docs/design/part-06.md` (sections
2.13 to 2.16, 3.3, 4.3, 5.3, 6, 8, 10; the parts headed T06B). Where this spec names a table, a
function or a file without its full shape, the shape is in that design. Requirement ids are
`Q6.29` to `Q6.48`; step ids `T06BS01` and so on; migrations `0640` to `0669` (four are used,
all in `packages/db/migrations/platform`: `0640_billing_plans.sql`, `0641_billing_state.sql`,
`0642_billing_offers.sql`, `0643_billing_trial_signup.sql`). No online step.

## Where the track starts

- The track needs T01A, T01C and T02A, all merged. Track T00's tools are there.
- From T01A: `platform_api.billing_stage(p_tenant_id)` returning `stage, restricted_at, shut_at`
  with the stages `ok`, `past_due`, `restricted`, `shut`; `platform.tenant_overrides.shut_days`
  and `shut_until`; `effect` and `TENANT_READ_ONLY`; `packages/server/src/tenant-state.ts`, which
  reads the stage; the stage matrix `packages/server/test/billing-stage/matrix.test.ts`;
  `tenantAdmins(tenantId)`; the platform functions for the sign-in tables; the newest bodies of
  `signup_create` and `provision_tenant` in platform `0105`.
- From T01C: `checkoutParams` (`packages/server/src/billing/checkout.ts`) adds the tax fields,
  and `tools/stripe-mock` keeps them; `STANDARD_PLAN.features` in `tools/seed/platform.mjs`.
- From T02A: `defineJob`, `ctx.commit`, `ctx.idempotencyKey`, the job event, the `jobs` list of
  `packages/server/src/cron.ts` for work across tenants, the K1 rule for jobs.
- One plan exists (`standard`). `platform.plans (key, name, stripe_price_id, limits)`,
  `platform.features`, `platform.plan_features`; a tenant's plan is `platform.tenants.plan_key`.
  Staff change a tenant's plan, features, limits and grace with `overrides.*`
  (`packages/server-admin/src/procedures/overrides.ts`) and list plans with `tenants.plans`.
- Signup always goes through Stripe Checkout (`packages/server/src/procedures/signup.ts`);
  `provision_tenant` needs a signup in `paid`; `signup.status` hands the browser into the new
  tenant. There is no trial.
- The Stripe plugin has one constant plan (`packages/server/src/billing/plugin.ts`, `PLAN_KEY`);
  a price is found by lookup key = plan key. The tenant changes seats only in Stripe's portal
  (`billing.portal`, billing user only). Reminder mails are Stripe's.
- `deleteTenant` (`packages/server-admin/src/procedures/delete.ts`) returns the Stripe ids and
  cancels nothing (`docs/HUMAN_TODO.md` 12.8).
- No Stripe account exists; `tools/stripe-mock/server.mjs` stands in. It has no subscription
  update, cancel, preview or trial.
- If a name of T01A, T01C or T02A differs on the branch, the code on the branch is right.

## Requirements

- **Q6.29 Tables.** Platform `0640` creates `platform.billing_policy` (with the row `default`),
  `platform.trial_offers`, `platform.trial_uses`, and adds the columns of design 3.3 to
  `platform.plans`, `platform.signups` and `platform.tenant_overrides`. `grace_days` and
  `shut_days` of the overrides lose `not null` and their default; a value equal to the old
  default becomes null. Nothing is dropped or renamed.
- **Q6.30 The billing state.** `platform_api.billing_state` gives, for every case of design 3.3
  rules 1 to 5, the state, the stage and the dates, to the second; the policy is the tenant's,
  else its plan's, else `default`; a per-tenant day count wins over the policy; `grace_until`
  and `shut_until` win over both. `platform_api.billing_stage` keeps its name, its columns and
  its four stage names and returns what `billing_state` computes. A failed payment never gives
  `closed`.
- **Q6.31 Existing tenants.** After `0641` every tenant has the stage it had before; the stored
  `state` equals the computed one; no notice exists as unsent for a day that passed before the
  migration.
- **Q6.32 The state in the server.** `packages/server/src/tenant-state.ts` reads
  `billing_state`. In `trialing` the offer's `features_off` are off and its `limits` lie over
  the tenant's. In `restricted`, with a policy whose `readonly_features` is not null, features
  outside it are off. `me.get` and `billing.status` carry `state` and `trialEndsAt`; `stage`,
  `readOnlyAt`, `shutAt` and `locked` mean what they meant. The stage matrix covers the six
  states × `read`, `change`, `spend`, `lockExempt` × billing user, admin, member.
- **Q6.33 Staff manage plans.** `plans.list`, `plans.get`, `plans.save`, `plans.setFeature`,
  `plans.setLimit` as in design 4.3: a key cannot change, a plan with tenants cannot be retired,
  every write has its `staff_audit` row in the same transaction.
- **Q6.34 Staff manage the stage rules.** `billingPolicies.list`, `billingPolicies.save`,
  `overrides.setStage`: a policy per tenant, day counts per tenant, and `graceUntil` or
  `shutUntil` only in the future and only with a reason, stored with who and when.
- **Q6.35 Staff manage trials.** `trials.offers.list`, `trials.offers.save`, `trials.offers.end`
  for the three scopes; `trials.extend` moves the end of a running or just-ended card-less
  trial, with a reason.
- **Q6.36 Signup with an offer.** `signup.start` takes `offer` and finds the trial with
  `trial_offer_resolve` (campaign code, then the prospect's address, then the plan's offer; only
  active, in time and with uses left). Without an offer signup is as today. An offer that needs
  a card sends the browser to Checkout with the trial days; the tenant is then `trialing` until
  Stripe's `trial_end`.
- **Q6.37 A trial without card.** `signup.start` sends a six-digit code and answers `verify:
  true`, no Checkout. `signup.verify` with the right code calls `signup_mark_trial`, and the
  tenant is provisioned with `trial_ends_at = now + days`. A wrong code five times ends the
  signup. `signup_mark_trial` refuses a second card-less trial for an address (prospect offers
  excepted) and a fourth from one network address in 24 hours; a refused signup continues as a
  paid one through Checkout. `provision_tenant` accepts `paid` and `trial` and nothing else.
- **Q6.38 The end of a trial.** A card-less trial that passes its end without a subscription is
  `restricted` for the policy's `trial_readonly_days`, then `billing_advance` closes the tenant.
  `billing.checkout` within that time gives a subscription and the state `active`. A trial with
  card that Stripe cannot charge follows the stages of a failed payment.
- **Q6.39 Stripe calls and the mock.** `packages/server/src/billing/stripe.ts` has
  `updateSubscription`, `previewChange`, `cancelSubscription`, and Checkout takes trial days.
  `tools/stripe-mock/server.mjs` answers `POST /v1/subscriptions/:id`, `DELETE
  /v1/subscriptions/:id`, `POST /v1/invoices/create_preview`, creates a `trialing` subscription
  for a session with trial days, sends `customer.subscription.updated` and `.deleted`, and has
  `POST /mock/subscriptions/:id/trial-end`. The builder checks each call of design section 8
  against Stripe's documentation if it can be reached; otherwise the mock stays as written and
  the line of design section 8 goes into `docs/HUMAN_TODO.md`.
- **Q6.40 Plan and seat changes by the tenant.** `billing.plans`, `billing.preview`,
  `billing.change`, `billing.checkout` as in design 4.3, for the billing user only and never in
  a support session, usable in every stage (`lockExempt`). `change` refuses seats below the
  members in use, seats outside the plan's range, a plan that is not public and active, and a
  tenant without subscription. An increase is invoiced at once; a decrease is credited.
- **Q6.41 The plan follows the subscription.** After `billing.change` and after the webhook
  `customer.subscription.updated`, `platform.tenants.plan_key` is the plan whose key is the
  price's lookup key, and the tenant's features and limits follow within 60 seconds. The Stripe
  plugin's plan list comes from `platform.plans`. A completed Checkout session with `tenantId`
  in its metadata attaches the subscription to that tenant and provisions nothing.
- **Q6.42 Pages.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: The billing page shows, with `billing.self_service`, the public plans, the seat
  field, the preview and a confirm step; without the key it is as today. In `trialing` it shows
  the days left to holders of `manageMembers` and "add payment" to the billing user. The signup
  pages show the offer's terms and the code step. Staff have the routes `plans`,
  `billing-policies` and `trials` and the new fields in the tenant's plan and billing views.
  Built-in text comes from the catalog; staff-only code stays in the four staff packages.
- **Q6.43 The sweep.** `billingAdvanceJob()` runs in the `jobs` list at most every 10 minutes:
  it stores every changed state, closes trial tenants whose time is over, drops the cached
  state of each changed tenant, and claims the notices that are due.
- **Q6.44 Notices.** For each claimed notice the job `billing.notice` sends one mail to the
  billing user, or to the tenant's admins when there is none: on the policy's `reminder_days`
  after a failed payment (default 0, 3, 7, 12), on its `trial_reminder_days` before a trial ends
  (default 7 and 1), and on entering `restricted`, `shut` and `closed`. Each notice is claimed
  once however often the sweep runs; a claim without a send is repeated after an hour, at most
  twice. Texts are in catalog namespace `billing-mail`.
- **Q6.45 Deleting cancels.** `deleteTenant` cancels every Stripe subscription of the tenant
  before it deletes; "already cancelled" and "not found" count as done; any other failure stops
  the deletion and is shown to the staff member. Line 12.8 of `docs/HUMAN_TODO.md` is removed.
- **Q6.46 Keys and plans.** The feature key `billing.self_service` is off and in no plan. The
  track adds no plan and gives no key of another part to a plan. `plans.setFeature` works for
  every key of `packages/config/src/features.ts`.
- **Q6.47 Isolation, sign-in and permissions hold.** Every K1 case and attack case of design
  5.3 exists and passes; the client matrix and the staff matrix have the new procedures; a case
  `tenant job billing.notice: …` exists.
- **Q6.48 Documents.** As listed in step T06BS14.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0; the four procedures, the job and every new platform function covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, client and staff procedures of this track included | `pnpm kpi:k2 --gate` |
| K4 upgrade under load | 0 failed requests while `0640` to `0643` run | `pnpm kpi:k4 --gate` |
| KB1 plan change | the new plan's features act within 60 s of `billing.change` and of the webhook | `pnpm kpi:billing --gate` |
| KB2 states | the stage matrix: 100 % of cases as specified | `pnpm kpi:billing --gate` |
| KB3 reminders | 200 tenants, the sweep run 50 times, the worker killed 5 times: each notice claimed once, 0 for days before the migration | `pnpm kpi:billing --gate` |
| K5 | not worse than at the start (signup gains the offer lookup); a card-less trial signup, code included, is inside K5's target | `pnpm kpi:k5` |
| K3, K6, K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k3`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

`pnpm kpi:billing` is `tools/kpi/billing.mjs`; it writes KB1 to KB3 into `autobuild/kpi.json`
and `docs/KPI_LOG.md` and is suite `kpi:billing` of `tools/accept/suites.json`.

## What changes for people using the app

No existing tenant changes its stage. The person responsible for payment gets the platform's
reminder mails. With `billing.self_service` the billing page offers plans and seats with the
price shown first. A visitor with an offer can start a trial; a trial shows its days left to
admins and, unpaid, becomes read-only for 30 days and is then closed. Staff get pages for plans,
stage rules and trial offers, and deleting a tenant cancels its subscriptions.

## Frozen clauses changed

Design section 6, rows T06B: `docs/contracts/tenancy.md` §3 (the new functions and
`billing_stage` in step T06BS02; `trial_offer_resolve` in T06BS06; `signup_mark_trial` and the
sentence on `provision_tenant` in T06BS07) and `packages/db/test/contract/platform-api.test.ts`
(the function list, the stage, the trial signup). `tenant_runtime` and its `locked` are not
changed. Each change with `pnpm contract:record`, its record line and its review; a later step
that changes the same file writes a new record line.

## Out of scope

Prices and a second plan (open question C10); annual billing; deleting closed tenants by itself
(S5); billing by usage (T06D); the readers of the trial limit `email.external` (parts 7 and 9);
the request limits and quotas themselves (T06C: a trial's `limits` are data until they are read).

## Decisions taken by default

- The state is computed from dates; the stored copy serves lists, closing and mails (design 2.13).
- A card-less trial has no Stripe object (design 2.15).
- Trial limits apply to trials with a card too.
- The `default` policy starts with reminder days 0, 3, 7, 12; the owner switches Stripe's mails
  off (HUMAN_TODO).
- A decrease of plan or seats acts at once and is credited on the next invoice.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T06BS05 | Staff routes `plans`, `billing-policies` and `trials` (list and edit plans, billing policies and trial offers for the three scopes, extend a trial with a reason) and the new fields in the tenant's plan and billing views | admin `plans.list`, `plans.get`, `plans.save`, `plans.setFeature`, `plans.setLimit`, `billingPolicies.list`, `billingPolicies.save`, `trials.offers.list`, `trials.offers.save`, `trials.offers.end`, `trials.extend` |
| old T06BS10 | Client billing page with `billing.self_service`: public plans, seat field, change preview, confirm step; days left of a trial for `manageMembers` holders and "add payment" for the billing user; signup pages showing the offer's terms and the six-digit code step of a card-less trial | `billing.status`, `billing.plans`, `billing.preview`, `billing.change`, `billing.checkout`, `billing.portal`, `signup.start` (`offer`), `signup.verify` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T06BS06 → T06BS05, T06BS07 → T06BS06, T06BS08 → T06BS07, T06BS09 → T06BS08, T06BS11 → T06BS09, T06BS12 → T06BS10, T06BS13 → T06BS11, T06BS14 → T06BS12, T06BS15 → T06BS13, T06BS16 → T06BS14; removed: T06BS05, T06BS10.

## Step outline

Tier and effort are suggestions. Steps are in the order of what they depend on. Fable is used
only for the independent reviews of changes to isolation, sign-in and permissions. No step is a
design step: the forks are decided in the design.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T06BS01 | Tables for plans, policies and offers | build | Platform `0640_billing_plans.sql`, `packages/db/test/platform/billing-plans.test.ts` (columns, checks, the mapping of the day columns). Proven by `pnpm db:migrate`, the test, `pnpm check` | opus, high | opus, high | Q6.29 |
| T06BS02 | The billing state | build | Platform `0641_billing_state.sql`, `PlatformApi` and extras, `packages/db/test/platform/billing-state.test.ts` (every rule and date, existing tenants, notices for the past), `tenancy.md` §3 and `platform-api.test.ts` with their record lines. Proven by the test, `pnpm test:contract` | opus, high | fable, high (permissions: the function that decides what a tenant may do) | Q6.30, Q6.31 |
| T06BS03 | The state in the server | build | `packages/server/src/tenant-state.ts`, `me.get` and `billing.status` fields, `billingStateSchema`, the extended stage matrix. Proven by `pnpm test packages/server/test/billing-stage`, `pnpm test packages/server/test/request-path` | opus, high | fable, high (permissions: the gate of every request) | Q6.32 |
| T06BS04 | Staff procedures | build | `plans.*`, `billingPolicies.*`, `overrides.setStage`, `trials.*` in `packages/api-contract-admin` and `packages/server-admin/src/procedures/` (`plans.ts`, `billing-policies.ts`, `trials.ts`, `overrides.ts`), staff matrix rows, `packages/server-admin/test/` (plans, billing-policies, trials). Proven by the tests and `pnpm kpi:k2 --gate` | opus, high | fable, high (permissions: staff procedures) | Q6.33, Q6.34, Q6.35, Q6.46 |
| T06BS05 | Stripe calls and the mock | build | `updateSubscription`, `previewChange`, `cancelSubscription`, trial days in `checkoutParams`; the mock's endpoints and events; tests against the mock; the documentation check of Q6.39. Proven by `pnpm test packages/server/test/billing` | opus, medium | none | Q6.39 |
| T06BS06 | Signup with an offer; the trial with card | build | Platform `0642_billing_offers.sql`, `signup.start` with `offer`, Checkout with trial days, `trial_offer_id` on the tenant, `packages/server/test/signup/trial.test.ts` (resolution order, card trial), `tenancy.md` §3 with its record line. Proven by the test, `pnpm test:contract` | opus, high | opus, high | Q6.36 |
| T06BS07 | The trial without card | build | Platform `0643_billing_trial_signup.sql`, `signup.verify`, `provision` for a trial signup, the abuse rules, the fall back to a paid signup, tests, `tenancy.md` §3 and `platform-api.test.ts` with their record lines. Proven by `pnpm test packages/server/test/signup`, `pnpm test:contract` | opus, high | fable, high (sign-in: a tenant and a session without payment) | Q6.37 |
| T06BS08 | Plan and seat changes | build | `billing.plans`, `billing.preview`, `billing.change`, `billing.checkout`, feature key `billing.self_service`, the plan list of the plugin, `tenant_set_plan` from `billing.change` and from `events.ts`, the Checkout session of an existing tenant, isolation inputs, matrix rows, tests. Proven by `pnpm test packages/server/test/billing`, `pnpm kpi:k2 --gate` | opus, high | fable, high (permissions: procedures of the billing user) | Q6.40, Q6.41, Q6.46 |
| T06BS09 | The sweep and the notices | build | `packages/server/src/billing/advance-job.ts` in the `jobs` list, `packages/server/src/jobs/billing-notice.ts`, catalog namespace `billing-mail`, tests (states stored, a trial tenant closed, each notice once, repeat after an hour, a tenant without billing user). Proven by `pnpm test packages/server/test/billing` | opus, high | opus, high | Q6.38, Q6.43, Q6.44 |
| T06BS10 | Deleting cancels subscriptions | build | `packages/server-admin/src/procedures/delete.ts`, `packages/server-admin/test/delete.test.ts` (cancelled, already cancelled, a failure stops). Proven by the test | opus, medium | opus, medium | Q6.45 |
| T06BS11 | Isolation and permission hardening | harden | Every case of design 5.3 in `packages/server/test/isolation/` (the platform functions included), the case for `billing.notice`. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k1:selftest`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q6.47 |
| T06BS12 | Measurements | build | `tools/kpi/billing.mjs` (`pnpm kpi:billing`, suite `kpi:billing`). Proven by `pnpm kpi:billing --gate`, `pnpm kpi:k4 --gate` | opus, medium | none | KB1 to KB3 |
| T06BS13 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:billing --strict`, then `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T06BS14 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (billing state, policies, trials), `docs/RUNBOOK.md` (making a plan, an offer, a stage override; extending a trial; what the sweep does), `docs/HOWTO.md` (how to add a notice kind), `docs/HUMAN_TODO.md` (design section 8, rows T06B; line 12.8 removed), `docs/BUILD_REPORT.md` | sonnet, high | none | Q6.48 |

Order and dependencies: T06BS02 needs T06BS01; T06BS03 needs T06BS02; T06BS04 needs T06BS02;
T06BS05 needs nothing and may run beside the first steps. T06BS06 needs
T06BS01 and T06BS05; T06BS07 needs T06BS06 and T06BS03. T06BS08 needs T06BS03 and T06BS05;
T06BS09 needs T06BS03. T06BS10 needs T06BS05. T06BS11 and
T06BS12 come after every build step.

Later tracks: T06D needs this track (design 4.4). Files where another track of part 6 also adds
lines: design 10.7.

## Rule from track T01A (9 December 2026)

Migration `0126` (track T01A) restores `provision_tenant`, `signup_insert` and `domain_request`
with the safe search path (ending in `pg_temp`) after TSEC1's `0090`. A track that changes any of
these three functions re-creates it in a migration numbered after `0126` within its own block,
keeps finding F-02 closed (its test stays green) and keeps the `pg_temp` rule of TSEC1's catalog
check. Do not reuse migration number `1499` (T01A used it inside part 14's block).
