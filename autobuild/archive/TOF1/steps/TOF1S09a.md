# TOF1S09a · An offer without an end

**Waits for two things in this branch**; the track session merges them first. If one is missing, change nothing and report `STATUS: BLOCKED: <what is missing>`:

1. **The first part of TUI26**: `packages/db/migrations/platform/5990_workspace_end.sql` to `5997_closing_end_idx.sql` and what reads them.
2. **The first half of this track** (S02, S03b and S04): `apps/client/src/views/signup/terms-section.tsx`, `e2e/signup-trial.spec.ts`, and `seatsInForce` in `packages/server/src/billing/index.ts`.

This brief was checked against TUI26's code in bundle 23 (`8b77e0815d`, which holds `7158ad2158`) and the first half at `2d9da74c08`, each by itself. Files and functions are named, not lines: the two are joined only by the merge.

Depends on: TOF1S06b. Requirements Q42.107, Q42.110, Q42.112.

**What waits for TOF1S09ab**, because it needs S07a, S07b and S08a, which another session builds: `kindsKey` and the open pages that follow it, the amounts and kinds of the small plan on such an offer (Q42.108), "with every kind" after a payment, and the two refusals `not_yet` in `trials.offers.save` with their text. Until then nobody can save or publish an offer without an end, and **S09a, S09ab and S09b go into `main` together**.

## Outcome

On an offer without an end a signup makes a workspace that goes on, with the offer's features and amounts, without a card and without anything at the payment service. When the company buys a plan, the plan holds and the offer is over for good. For every other company nothing changes: state, stage and dates are to the letter what they were. Staff can offer one once S09ab is done; here the tests put theirs into the database.

## How this step is worked

- **A command the permission check refuses stays refused.** It is not tried in another form or by another tool; the report names it. Source files are changed with Edit and Write, never by a script that writes source text.
- **The repository is public:** no secret, no person's address, and nowhere (code, tests, comments, report, commit message) an account of how a limit could be passed. Say what the function does and what a customer gains.
- **No offer is special:** no branch, name or number in code comes from the trial or the free version. Tests make their own offers.
- **Only the stand-in for Stripe.** Nothing is bought, no key is asked for.
- **Long commands run detached**, one after another, output in `.tmp/`, and are not looked at every few minutes. Neither the builder nor the reviewer runs a whole `pnpm verify`. The gate runs all tests of `packages/{server,server-admin,api-contract,db}` in six parts (`autobuild/steps/tof1-gate.mjs`), about 65 minutes, so you do not run them all. Your own runs are `pnpm test packages/db/test/platform/ packages/server/test/billing-stage/ packages/server/test/billing/ packages/server/test/signup/ packages/server/test/shell/ packages/server/test/network/ packages/server/test/offers/ packages/server/test/auth/seats-in-force.test.ts packages/jobs/test/account.test.ts packages/server-admin/test/trials/ packages/runtime/test/nav/ apps/client/`.
- **They/them** for people. The checks in `autobuild/plan.json` stay as they are; no limit is raised, no test weakened. Where a test of today must change because the behaviour asked for here differs, the report names the test and the sentence of the specification. The ones known are under "Tests of today that change".
- **Another session changes other files of this track at the same time.** What "Do not change" names as its ground stays untouched, also for a tidy-up.

## Read

- `docs/design/part-42.md` 3.5, 3.6, 4.3, 7; `docs/design/part-42-review.md` M1; the closing blocks of S06aa and S06b
- `packages/db/migrations/platform/5990_workspace_end.sql` (`billing_state`, whole, with its header), `5996_closed_paid_days.sql` (the newest body of `workspace_end`, to read only), and `git grep -n "function platform_api.billing_state" packages/db/migrations`: 0641 and 5990 at the time of writing. The newest body is the one to start from
- `packages/db/migrations/platform/0670_billing_meter.sql` (`platform.meter_note` with its header, `meter_due`, `meter_limits_changed` and the triggers; look again with `git grep -n "function platform.meter_note"` for a newer body), `packages/db/test/platform/billing-meter.test.ts`
- `packages/server/src/middleware/allowance.ts` (whole); `packages/jobs/src/account.ts` (`jobFeatures`); `packages/server/src/shell/locks.ts` (`lockOf`); `packages/server/src/billing/index.ts` (`seatsInForce`, `tenantLimits`, `tenantLimitsAndEnd`); `packages/db/src/stored-map.ts`
- `packages/server/src/procedures/signup.ts` (`terms`, `start`, `verify`, `soldTo`, `EndingOffer`, `storeOffer`, `stillHolds`, `offerTerms`, `checkoutOf`); `packages/api-contract/src/contract/signup.ts`; `tools/checks/contract.mjs:1-24`
- `packages/db/migrations/platform/4201_offers.sql` (`trial_offer_resolve`, `offer_get`, `tenant_offer_kinds`, `signup_mark_trial`) and the newest `provision_tenant`
- `apps/client/src/views/signup/{terms.ts,offer-terms.tsx,terms-section.tsx,signup.tsx,trial-code.tsx,done.tsx}`; `packages/i18n/locales/en.json` (`billing.signup.*`, `shell.modules.*`); `apps/client/src/views/module.tsx`
- `packages/db/test/platform/billing-state.test.ts`, `billing-state-mapping.slow.test.ts`; `packages/server/test/billing-stage/{states,state-rules,matrix}.test.ts`

## Owns

- `packages/db/migrations/platform/5998_offer_state.sql` (new); `packages/db/test/platform/offer-state.test.ts` (new); `packages/db/src/contract.ts` (the comments of `trialFeaturesOff` and `trialLimits`)
- the shared function: one new file in `packages/db/src` with its export and its test (`@erp/jobs` uses `@erp/db` only, so it cannot stand in the server)
- `packages/server/src/middleware/allowance.ts`, `packages/jobs/src/account.ts`, `packages/server/src/shell/locks.ts` (`lockOf` and one import) and their tests
- `packages/server/src/procedures/signup.ts`, `packages/api-contract/src/contract/signup.ts`, `packages/server/test/signup/no-end.test.ts` (new), `packages/server/test/offers/no-end.test.ts` (new, with its helpers inside: the other session makes `offers/support.ts`)
- `apps/client/src/views/signup/**`, the two texts of `apps/client/src/views/module.tsx`, `packages/i18n/locales/en.json` (and `ar-XB.json` by its command), `apps/client/test/signup-terms.test.tsx`
- `docs/contracts/tenancy.md` (the rows of `billing_state` and `meter_open`), `tools/contract-frozen.json` by `pnpm contract:record`; lines at the end of `docs/DECISIONS.md`

## Do not change

- `workspace_end`, `billing_advance`, the notices, every other function of 59xx; of the token meter everything but the one condition named below and, only if the test asks for it, the two triggers named there; `procedures/billing.ts` and `views/billing/**` (S09b, S09c); what a trial with an end does. If the price of a signup is stored in this branch already (TOF2S06), its lines in `signup.ts` stay as they are.
- **The other session's ground:** `packages/server/src/limits/**`, `packages/records/**`, `packages/permissions/**`, `packages/config/src/**`, `apps/admin/**`, `tools/seed/**`, `packages/server-admin/src/procedures/trials.ts`, and everything in `packages/server/test/offers/` but `no-end.test.ts`.
- **TOF1S09ab's files:** `packages/api-contract/src/contract/me.ts`, `packages/server/src/procedures/me.ts`, `apps/client/src/views/shell.tsx`, the row `me` of `docs/ARCHITECTURE.md`.

## Interfaces

- **`5998_offer_state.sql`**: the number is free and above every file of TUI26 (5990 to 5997; 5997 is taken twice). Look again before you write it; if it is taken, report `BLOCKED`. It replaces `platform_api.billing_state(uuid)` from the newest body, with `stable`, `rows 1`, `security definer`, its search path, the revoke and both grants said again, and changes **the last block only**. The offer's features and limits are answered when the state is `trialing`, as today, **or** when the state is `active`, the company never had a subscription (`v_ever_subscribed`), it has no end of a trial (`v_trial_ends`), and its offer has no days. No other line differs: the report shows the diff of the two bodies.
- **The token meter, in 5998 too:** `platform.meter_note` is replaced from its newest body (0670), with its properties and its revoke said again, and with one more case in what it calls a trial: a company on an offer without an end (no card, no days, no end of a trial, no clock of a debt) that never had a subscription, by the same rule as above. What is used then is free for good, as in a trial, also when a plan is bought later in the same month. It is decided from the rows; `billing_state` is not asked for every company at each pass. Buying writes the subscription, and its trigger notes the use directly before by the old rule. Nothing changes for any other company, and the report shows this diff as well.
  - **Its triggers stay, unless the test below is red without a change.** A new workspace is written first and its offer after it. For a trial with an end the second write ends the month's row at once; without an end it changes neither of the two values that `meter_note_before` and `meter_note_after` on `platform.tenant_billing` watch (`trial_ends_at`, `past_due_since`), so the row may stay open until the hourly pass. Use before the first subscription must be free also when that pass has not been, and also when the month ends before it. Write these two cases first. If one is red, these two triggers are made anew in 5998 and also watch `trial_offer_id`, and the report says so; no other trigger changes.
- **Who applies them:** `applyTrial`, `jobFeatures` and the reason `trial` in `shell/locks.ts` ask for `trialing` today. All three now go by whether the state brings features or limits of an offer, by one small function they share, so that no third place can differ. Either of the two values is enough: a limit without a feature is an offer as well. `trialing` with an offer is as before, and a company without one is never touched.
- **`tenant_offer_kinds`** (4201) answers the kinds of such an offer without a change; a test says so. If it does not, it is put right in 5998 and the report says why.
- **Signup, on the server.** `soldTo` gives an offer without an end like any other; `EndingOffer` goes.
  - `terms`: `offer.days` null, and `title`, `description` and `kinds` as the contract declares them, from `offer_get`.
  - **`after` says what really follows**, never `read_only` for an offer without an end: null when nothing follows it; `{ kind: 'next_offer', title }` when an offer with days names a published one; else `charged` or `read_only` as today.
  - **A code that gives nothing is said:** `terms` gets one optional value, `codeUnused: true`, when the visitor sent a code and is given what they would be given without it, be that the offer for everybody or none. It never says why: the same for a code that is unknown, over, used up or for another plan (Q42.103), and with the same work on the server each time. Absent when no code was sent or when the code gives the offer.
  - `start` and `verify` go the way of an offer without a card; `signup_mark_trial` decides about `per_person`. `trial` in the answer of `start` keeps `cardRequired`, and its `days` becomes **optional: absent means no end** (the contract check takes an optional field and refuses a type that also says null). The funnel event stays `trial_started`. No customer, subscription or Checkout is made at the stand-in.
  - When such an offer is refused after the code, the signup goes on as a paid one, as today. Where its plan has no price, the page says in plain words that it cannot go on, and offers the way back.
- An older client page that reads `trial.days` is in use for minutes at a release: say in the report what it shows, and that it breaks nothing.
- **The pages:** "No end. No card." in place of the days, in the terms (`termsNoEnd` and `cardNotNeeded` are there already), no line about a charge, and "When this offer ends you can go on with <title>." for `next_offer`. The step with the code says no number of days either, and neither its button nor its text speaks of a trial. With `codeUnused` the page says that the code was not applied and shows what applies instead; it replaces the guess that `codeGivesNothing` makes today, which cannot see an offer for everybody.
- **A module that the offer leaves out:** the two texts for it (`modules.notInTrial`, `modules.trialNote`) speak of a trial and of its end. They get words that are true with and without an end: "Not in your present offer" and "This is part of your plan. It opens once the plan is paid."
- **Paying from such an offer** is `billing.checkout`, unchanged. After the event the plan's features and limits hold at the next request that reads anew. Cancelled later, `billing_state` and `workspace_end` answer what they answer for any cancelled company: it does not fall back to the offer.

## Tests of today that change

Each only as far as its sentence asks; every other case in them stays.

- `packages/jobs/test/account.test.ts` ("a running trial loses the features…", its last line) and `packages/server/test/billing-stage/state-rules.test.ts` ("keeps everything … in every other state"): they give an offer's values with a state other than `trialing`. Design 3.5: "`applyTrial` then applies them whenever they are given, not only in `trialing`." The other states stay in the test, with no values of an offer, as `billing_state` answers them; and a case is added that the function itself answers none there.
- `packages/server/test/signup/terms.test.ts` ("an offer without an end is not given yet…"): Q42.107. It becomes the case that it is given.
- `packages/db/test/platform/offer-versions.test.ts` ("is the offer whose limits `billing_state` answers…"): its comment says "later it will". The case stays and its comment goes.
- `apps/client/test/shell-entries.test.tsx` and `packages/runtime/test/nav/menu.test.ts` (the words "Not in the free trial"): the new words, nothing else. Q42.107: on an offer without an end the old ones are not true.

Any other that turns red is a fault until the report shows the sentence that asks for it. `versions.test.ts` keeps its `not_yet` cases: S09ab changes them.

## Done when

- `offer-state.test.ts` keeps the body of before beside the new one and compares every answer over all combinations of its inputs (overrides, subscriptions of each status, ends in the past and future, dates by staff, policies, offers with and without days): equal in every column for whoever is not on an offer without an end; for whoever is, only features and limits differ
- the state for such a company is `active`, the stage `ok`, no date, today and after a year on the test's clock; no job, notice or sweep picks it up
- `signup/no-end.test.ts`: terms, start, code, workspace; no end in the row; nothing at the stand-in; a second one of the same address is refused in plain words; an offer changed on the way is finished as shown; `after` in each of its cases; `codeUnused` the same for each kind of code that gives nothing, beside an offer for everybody and without one, and absent for a code that gives its offer
- `offers/no-end.test.ts`, with an offer of its own: the features left out are off for the member, for the menu and for jobs; the limits of the offer lie over the plan's; `seatsInForce` gives the offer's number for inviting and joining
- **use before the first subscription is never charged:** on a plan with `ai.overage` 1 and an amount, tokens are used beyond it on an offer without an end, then a plan is bought in the same month: nothing is owed for the time before, what is used afterwards counts as for anybody; the same when the hourly pass has not been yet, and when the month ended before it; every case of `billing-meter.test.ts` passes unchanged
- paid: at the next request that reads anew the plan holds; cancelled and over: as any cancelled company, compared field by field with one that never had an offer
- `trials.offers.save` refuses an offer without an end as before, and no file of `packages/server-admin/src` is changed
- the signup pages in component tests at 360 px and in both directions: without an end, with an offer that names the next one, with a code that was not applied; unchanged without an offer and with a trial
- the frozen record, the DECISIONS lines and every short command of this step in `autobuild/plan.json` (exit 0); the report `autobuild/reports/TOF1S09a.md` holds `Whole run: owed until TOF1S09c`, `Deploy:` (one migration, before the new code, with two functions; whether the code of before still works with it), a line `For TOF1S09ab:` with what it finds ready, and `## Closing block`

## For the reviewer

You did not see the work. Read the diffs of the two functions line by line, `billing_state` and `meter_note`; then ask of every column of `billing_state` who reads it, and whether one of them now meets a case it did not know: a job, the staff page, the notices, the meter of tokens. Can a company that pays, or ever paid, get an offer's limits or lose its plan's? Can use before a subscription ever be charged, or use after it be free? Can one on such an offer be closed or deleted by a rule for trials? Does `signup.terms` tell a visitor anything of a code that `start` would not? This is reviewed a last time before the merge as a change of money.

## Out of scope

- What TOF1S09ab does (above), going on with the next offer (S09b), what `/billing` says (S09c), an offer after a cancelled plan (TOF3).
