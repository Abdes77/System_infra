# TOF1S09a · An offer without an end

**Waits for `main`: the first part of TUI26** (its migrations 5990 to 5996 and what reads them). The track session merges `main` first. If `packages/db/migrations/platform/5990_workspace_end.sql` or `platform_api.workspace_end` is not in this branch, change nothing and report `STATUS: BLOCKED: TUI26's first part is not here`. Files are named, not lines, where TUI26 changes them: this brief was written from its commit `75f01f5a0f` and **is checked again against the merged code before the step starts**.

Depends on: TOF1S06b, TOF1S07b, TOF1S08a. Requirements Q42.107, Q42.110, Q42.112; Q42.108 for such an offer.

## Outcome

Somebody signs up on an offer without an end and has a workspace that goes on, with the offer's features, amounts and kinds, without a card and without anything at the payment service. When they buy a plan, the plan holds and the offer is over for good. For every other company nothing changes: state, stage and dates are to the letter what they were.

## How this step is worked

- **A command the permission check refuses stays refused.** It is not tried in another form or by another tool; the report names it. Source files are changed with Edit and Write, never by a script that writes source text.
- **The repository is public:** no secret, no person's address, and nowhere (code, tests, comments, report, commit message) an account of how a limit could be passed. Say what the function does and what a customer gains.
- **No offer is special:** no branch, name or number in code comes from the trial or the free version. Tests make their own offers.
- **Only the stand-in for Stripe.** Nothing is bought, no key is asked for.
- **Long commands run detached**, one after another, output in `.tmp/`, and are not looked at every few minutes. Neither the builder nor the reviewer runs a whole `pnpm verify`. The gate runs all tests of `packages/{server,server-admin,api-contract,db}` in six parts (`autobuild/steps/tof1-gate.mjs`), about 65 minutes, so you do not run them all. Your own runs are `pnpm test packages/db/test/platform/ packages/server/test/billing-stage/ packages/server/test/billing/ packages/server/test/signup/ packages/server/test/shell/ packages/server/test/offers/ packages/server/test/auth/seats-in-force.test.ts packages/jobs/test/account.test.ts packages/server-admin/test/trials/ apps/client/`.
- **They/them** for people. The checks in `autobuild/plan.json` stay as they are; no limit is raised, no test weakened. Where a test of today must change because the behaviour asked for here differs, the report names the test and the sentence of the specification.

## Read

- `docs/design/part-42.md` 3.5, 3.6, 4.3, 7; `docs/design/part-42-review.md` M1; the closing blocks of S06aa and S07b
- `packages/db/migrations/platform/5990_workspace_end.sql` (`billing_state`, whole, with its header), the newest file that replaces `workspace_end` (5996 at `75f01f5a0f`), and `git grep -n "function platform_api.billing_state" packages/db/migrations`: the newest body is the one to start from
- `packages/db/migrations/platform/0670_billing_meter.sql` (`platform.meter_note` with its header, and the triggers; no other file replaces it at `75f01f5a0f` or on `main`: look again with `git grep -n "function platform.meter_note"`), `packages/db/test/platform/billing-meter.test.ts`
- `apps/client/src/views/shell.tsx` (`useConfigFollows`), `packages/server/src/procedures/me.ts`, `packages/api-contract/test/contract.test.ts` ("answers me.get with every member the table lists")
- `packages/server/src/middleware/allowance.ts` (whole); `packages/jobs/src/account.ts:60-80`; `packages/server/src/shell/locks.ts:40-60`; `packages/server/src/billing/index.ts` (`seatsInForce`, `tenantLimits`)
- `packages/server/src/procedures/signup.ts` (`terms`, `start`, `verify`, `storeOffer`, `stillHolds`, `offerTerms`, `checkoutOf`); `packages/api-contract/src/contract/signup.ts`; `tools/checks/contract.mjs:1-24`
- `apps/client/src/views/signup/{offer-terms,terms-section,signup,trial-code}.tsx`; `packages/i18n/locales/en.json` (`billing.signup.*`)
- `packages/db/test/platform/billing-state.test.ts`, `billing-state-mapping.slow.test.ts`; `packages/server/test/billing-stage/{states,state-rules,matrix}.test.ts`

## Owns

- `packages/db/migrations/platform/5998_offer_state.sql` (new); `packages/db/test/platform/offer-state.test.ts` (new); `packages/db/src/contract.ts` (the comment of `billing_state`)
- `packages/server/src/middleware/allowance.ts`, `packages/jobs/src/account.ts`, `packages/server/src/shell/locks.ts` and their tests
- `packages/server/src/procedures/signup.ts`, `packages/api-contract/src/contract/signup.ts`, `packages/server/test/signup/no-end.test.ts` (new), `packages/server/test/offers/no-end.test.ts` (new)
- `apps/client/src/views/signup/**`, `packages/i18n/locales/en.json`, `apps/client/test/signup-terms.test.tsx`
- `packages/api-contract/src/contract/me.ts`, `packages/server/src/procedures/me.ts`, `apps/client/src/views/shell.tsx` and a case in `apps/client/test/shell-personal.test.tsx` or a new file beside it: one value; `docs/ARCHITECTURE.md`: the row `me` of section 10, which the contract test reads
- the refusal `not_yet` of `days` in `packages/server-admin/src/procedures/trials.ts`, its test, and its text on the staff page
- `docs/contracts/tenancy.md` (the rows of `billing_state` and `meter_open`), `tools/contract-frozen.json` by `pnpm contract:record`; lines at the end of `docs/DECISIONS.md`

## Do not change

- `workspace_end`, `billing_advance`, the notices, every other function of 59xx; of the token meter everything but the one condition named below; `procedures/billing.ts` and `views/billing/**` (S09b, S09c); what a trial with an end does. If the price of a signup is stored in this branch already (TOF2S06), its lines in `signup.ts` stay as they are.

## Interfaces

- **`5998_offer_state.sql`** replaces `platform_api.billing_state(uuid)` from the newest body, with `stable`, `rows 1`, `security definer`, its search path, the revoke and both grants said again, and changes **the last block only**. The offer's features and limits are answered when the state is `trialing`, as today, **or** when the state is `active`, the company never had a subscription (the variable the body already has for it), it has no end of a trial, and its offer has no days. No other line differs: the report shows the diff of the two bodies.
- **The token meter, in 5998 too:** `platform.meter_note` is replaced from its newest body, with one more case in what it calls a trial: a company on an offer without an end (no card, no days, no end of a trial, no clock of a debt) that never had a subscription, by the same rule as above. What is used then is free for good, as in a trial, also when a plan is bought later in the same month. It is decided from the rows; `billing_state` is not asked for every company at each pass. Its triggers stay: buying writes the subscription, and that notes the use directly before by the old rule. Nothing changes for any other company, and the report shows this diff as well.
- **Who applies them:** `applyTrial`, `jobFeatures` in `packages/jobs/src/account.ts` and the reason `trial` in `shell/locks.ts` ask for `trialing` today. All three now go by whether the state brings features or limits of an offer, by one small function they share, so that no third place can differ. `trialing` with an offer is as before.
- **`tenant_offer_kinds`** (4201) answers the kinds of such an offer without a change; a test says so. If it does not, it is put right in 5998 and the report says why.
- **Signup.** `terms`: `offer.days` null, `kinds`, `title`, `description` as declared; `after` is null when nothing follows an offer without an end, `{ kind: 'next_offer', title }` when an offer with days names a published one. `start` and `verify` go the way of an offer without a card; `signup_mark_trial` decides about `per_person`. `trial` in the answer of `start` keeps `cardRequired`, and its `days` becomes **optional: absent means no end** (the contract check takes an optional field and refuses a type that also says null). The funnel event stays `trial_started`. No customer, subscription or Checkout is made at the stand-in.
- **Pages that are open follow the kinds.** `me.get` carries one more optional value, `kindsKey`: a short text that is the same as long as the kinds are the same, absent when all are allowed. `useConfigFollows` reads the configuration anew when it changes, once for several changes in one answer, as for the stage. A server without it changes nothing. `permissionsVersion` stays as it is: shared pages and files are kept by it.
- An older client page that reads `trial.days` is in use for minutes at a release: say in the report what it shows, and that it breaks nothing.
- **The pages:** "No end. No card." in place of the days, no line about a charge, and "When this offer ends you can go on with <title>." for `next_offer`. The step with the code says no number of days either.
- **Paying from such an offer** is `billing.checkout`, unchanged. After the event the plan's features, limits and kinds hold at the next request that reads anew. Cancelled later, `billing_state` and `workspace_end` answer what they answer for any cancelled company: it does not fall back to the offer.
- **`trials.offers.save`** takes `days` null; `no_export` stays.

## Done when

- `offer-state.test.ts` keeps the body of before beside the new one and compares every answer over all combinations of its inputs (overrides, subscriptions of each status, ends in the past and future, dates by staff, policies, offers with and without days): equal in every column for whoever is not on an offer without an end; for whoever is, only features and limits differ
- the state for such a company is `active`, the stage `ok`, no date, today and after a year on the test's clock; no job, notice or sweep picks it up
- `signup/no-end.test.ts`: terms, start, code, workspace; no end in the row; nothing at the stand-in; a second one of the same address is refused in plain words; an offer changed on the way is finished as shown
- `offers/no-end.test.ts`, with the values of S07b's small plan: the same refusals and the same first use hold; the features left out are off for the member, for the menu and for jobs; `seatsInForce` gives the offer's number for inviting and joining
- **use before the first subscription is never charged:** on a plan with `ai.overage` 1 and an amount, tokens are used beyond it on an offer without an end, then a plan is bought in the same month: nothing is owed for the time before, what is used afterwards counts as for anybody; every case of `billing-meter.test.ts` passes unchanged
- paid: at the next request that reads anew the plan holds, with every kind; cancelled and over: as any cancelled company, compared field by field with one that never had an offer
- a test saves, publishes and reads an offer without an end; the refusal and its text are gone; the signup pages in component tests at 360 px and in both directions, unchanged without an offer and with a trial
- a page of a colleague that is open reads the configuration anew when the kinds change after a payment, once, and not when nothing changed
- the frozen record, the DECISIONS lines and every short command of this step in `autobuild/plan.json` (exit 0); the report `autobuild/reports/TOF1S09a.md` holds `Whole run: owed until TOF1S09c`, `Deploy:` (one migration, before the new code, with two functions; whether the code of before still works with it) and `## Closing block`

## For the reviewer

You did not see the work. Read the diffs of the two functions line by line, `billing_state` and `meter_note`; then ask of every column of `billing_state` who reads it, and whether one of them now meets a case it did not know: a job, the staff page, the notices, the meter of tokens. Can a company that pays, or ever paid, get an offer's limits or lose its plan's? Can use before a subscription ever be charged, or use after it be free? Can one on such an offer be closed or deleted by a rule for trials? This is reviewed a last time before the merge as a change of money.

## Out of scope

- Going on with the next offer (S09b), what `/billing` says (S09c), an offer after a cancelled plan (TOF3).
