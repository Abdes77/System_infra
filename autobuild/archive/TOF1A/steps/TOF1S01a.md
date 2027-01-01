# TOF1S01a · The terms of a signup on the server, and what the visitor has seen

Depends on: nothing. Requirements Q42.101, Q42.102, Q42.103 of `autobuild/SPEC.md` (server side). It takes the place of TOF1S01, whose work was built and whose gate could not end in its time.

## Start here: the work exists, do not build it again

1. If the four new files of point 2 are in the working copy already, this is a later attempt: the patch is in, go to point 2. Otherwise `git apply --check autobuild/failed/TOF1S01.patch`, then `git apply autobuild/failed/TOF1S01.patch`. This is the one place where a command, not Edit or Write, puts source files in. If it does not apply, or the file is missing, change nothing and report `STATUS: BLOCKED` with git's words.
2. Check that it is complete: `git apply --numstat` of the patch against `git status --porcelain -uall`. New files: `packages/db/migrations/platform/4200_offer_get.sql`, `packages/db/test/platform/offer-get.test.ts`, `packages/server/src/billing/sale-price.ts`, `packages/server/test/signup/terms.test.ts`. Changed: `docs/{ARCHITECTURE,THREAT_MODEL}.md`, `packages/api-contract/src/contract/signup.ts`, `packages/db/src/{contract,platform-api}.ts`, `packages/db/test/client-role.extras.json`, `packages/server/src/{assistant/rules/signup,billing/index,procedures/billing,procedures/shell,procedures/signup}.ts`, and under `packages/server/test/` `billing-stage/matrix.test.ts`, `isolation-inputs/{platform-api,signup}.ts`, `isolation/{client-functions,platform-api}.test.ts`, `tenant-domain/deploy-mode.test.ts`. The patch may hold more; it must not hold less.
3. **The patch never holds `docs/DECISIONS.md` or reports:** the lines `TOF1S01 (31 December 2026)` are in the working copy already. Do not write them twice; add one that is missing. `TOF1S01` in comments and documents stays as it is.
4. `autobuild/reports/TOF1S01.md`, if it is there, is history: read it, do not change it. Your report is a new one.
5. New in this step: the field `tax` of `seen` (below) with its tests, and one more line at the end of `docs/DECISIONS.md`, in these words: "TOF1S01a (31 December 2026): the gate of the steps of this track that touch what uses `@erp/db` runs, after the build, typecheck, lint, check and all tests of `packages/{server,server-admin,api-contract,db}` in six parts, and after the review what the review's changes can touch; the other users of `@erp/db` are covered by one run of GitHub on the draft pull request over TOF1S01a, TOF1S03 and TOF1S03b (board orders 1263, 1031 and 1214; the chain session's answer of 31 December). The first form, the whole suite in four parts of 1,200 s, could not end: a part takes up to 1,268 s here. No limit was raised and no test left out."
6. Then hold the whole against the rest of this brief as a reader would, and repair what is missing.

## Outcome

A signed-in visitor can ask what a signup gives before anything is confirmed: offer, plan, price, total and what follows. `signup.start` refuses to go on when what the visitor saw no longer holds. Asking teaches nobody which plans or codes exist.

## How this step is worked

- **A refused command stays refused.** When a permission check says no, stop that action. Do not reach the same change with another tool, another command or in pieces. Write in the report what was refused. Source files are changed with the Edit and Write tools, not by a script that writes source text (the patch above is the exception).
- **The repository is public.** No secret, no person's address, and no description of how a limit could be passed: not in code, tests, reports or commit messages. Test addresses end in `.test`.
- **The 14-day trial and the free version are first offers to test**, values staff set. No branch in code is named after them; no number of theirs stands in code outside the seed.
- **Only the stand-in** (`tools/stripe-mock`) is ever called, never Stripe. Nothing is bought, no key is asked for.
- **Long commands** (over five minutes) run detached with their output in `.tmp/`; wait for their end, do not look every few minutes. The whole `pnpm verify` is not run in this step. Its reviewer never runs it either, whatever the prompt says. After the build the gate runs all tests of `packages/server`, `packages/server-admin`, `packages/api-contract` and `packages/db` in six parts (`autobuild/steps/tof1-gate.mjs`; its header says what runs after a review), so you do not run them all. Your own runs are `pnpm test packages/server/test/signup/ packages/server/test/billing/ packages/server/test/isolation/{client-functions,platform-api,billing}.test.ts packages/server/test/billing-stage/matrix.test.ts packages/server/test/assistant/` and `pnpm test packages/db/test/platform/ packages/db/test/security/ packages/db/test/contract/`.
- **People** are "they" in texts and reports; nobody's pronoun is guessed.
- The checks of this step are `autobuild/plan.json`; you change neither them nor a check they use. No test is weakened.

## Read

- `autobuild/SPEC.md`: "Where the track starts", "Rules that hold for every step", Q42.101 to 103; `docs/design/part-42.md` 4.1
- `packages/server/src/procedures/signup.ts` (whole), `packages/api-contract/src/contract/signup.ts` (this is the contract; there is none under `packages/server/src`)
- `packages/server/src/billing/checkout.ts:118-150` (`priceObjectOf`), `billing/sale.ts:1-50`, `billing/index.ts` (`limitsWithSeats`, line 150); `middleware/allowance.ts:44-75` (`applyTrial`); `packages/db/src/stored-map.ts`; `procedures/billing.ts:1-90` (`priceView`), `procedures/shell.ts:1-30`
- `packages/server/src/assistant/rules/signup.ts`; `packages/server/test/isolation-inputs/signup.ts`; `packages/server/test/billing-stage/matrix.test.ts:138-160, 318-345`
- `packages/server/test/signup/support.ts`, `sale.test.ts` (helpers `plan`, `offer`, `start`, `refusedWith`; the bucket test near line 540)
- For the function: `packages/db/migrations/platform/{0640_billing_plans,0642_billing_offers,5986_billing_plan_by_offer}.sql`; `docs/HOWTO.md` "How to add a definer function"; `packages/db/test/platform/billing-plan-by-offer.test.ts` (the example for the test); `packages/db/src/contract.ts:270-290, 337-349, 575-590`, `packages/db/src/platform-api.ts:545-560, 725-745`

## Owns

- `packages/server/src/billing/sale-price.ts` (new), its export in `billing/index.ts`; `procedures/signup.ts`; `packages/api-contract/src/contract/signup.ts`; `assistant/rules/signup.ts`
- `procedures/billing.ts` and `procedures/shell.ts`: only the move of `priceView`, as few lines as possible (another branch changes `billing.ts`)
- `packages/db/migrations/platform/4200_offer_get.sql` (new); additively `packages/db/src/{contract,platform-api}.ts`, `packages/db/test/client-role.extras.json`, `packages/server/test/isolation-inputs/{signup,platform-api}.ts`, `packages/server/test/isolation/{client-functions,platform-api}.test.ts`, `billing-stage/matrix.test.ts`, one row in `docs/THREAT_MODEL.md` (beside `plan_by_offer`, CF-7)
- `docs/ARCHITECTURE.md` only as the patch changes it; `packages/server/test/tenant-domain/deploy-mode.test.ts` likewise
- Tests: `packages/server/test/signup/terms.test.ts`, `packages/db/test/platform/offer-get.test.ts` (new). Lines at the end of `docs/DECISIONS.md`

## Do not change

- `0640` to `0644`, `5980` to `5989`, `signup_create`, `provision_tenant`, `trial_offer_resolve`; `docs/contracts/**` and every `test/contract/**`: like `plan_by_offer`, the new function is recorded in `client-role.extras.json`, not in a frozen file.

## Interfaces

**`salePriceOf` (form kept by TOF2S06, which replaces only its inside)**

```ts
export type SaleTax = 'exclusive' | 'inclusive' | 'unspecified';
export interface SalePrice { amount: number; currency: string; interval: 'month' | 'year'; tax: SaleTax }
/** Per user, minor units; null when the plan has no price that can be said. Always read fresh; an error of the payment service is thrown. */
export function salePriceOf(planKey: string): Promise<SalePrice | null>;
```

- It calls `priceObjectOf(stripeClient(), planKey, { fresh: true })` and reads the price through `priceView`, which moves here from `procedures/billing.ts` (one reading of a Stripe price, not two). `tax` comes from `tax_behavior`; absent means `unspecified`. No Stripe type, price id or lookup key appears in the signature. `currency` is lower case as in `billing.plans`.

**`platform_api.offer_get(p_offer_id uuid) returns jsonb`** (`4200_offer_get.sql`): what a visitor may see of an offer. Today nothing the client role may call says what an offer leaves out, its limits, or the name of a plan that is not public.
- Only an offer that is `active`; otherwise null. Keys: `plan` (`name`, `description`, `limits`), `featuresOff` (those of `features_off` the plan really has, sorted), `limits`. Both `limits` hold only the stored keys `seats` and `records.count`, each only when it is there: the plan's own beside the offer's own, so the server can tell which one holds. A stored value that is no map gives no limits, never an error.
- `platformApi().offer_get` reads `description` through `storedMap`, as `plans_public` does.
- No code, address, uses, creator or date in the answer. Security definer rules of the HOWTO; granted to `erp_client`, `erp_admin`. It reads tables of 06xx only.
- `4200` is the first number of the track's block, so the migration of S06 becomes `4201_offers.sql` (the design calls it `4200_offers.sql`) and may replace this function under the same signature. One `docs/DECISIONS.md` line says this and why the function is here: Q42.101 needs what is left out and the limits, and the client role cannot read them otherwise.

**`signup.terms`**: `procedure({ feature: 'core', scope: 'app', effect: 'read' })`
- Input `{ planKey?, offer?, seats? }`, each as in `start` (a fraction is refused there already, by the contract's whole number).
- Output: `plan` `{ key, name, description }`; `offer` null or `{ id, days (whole number or null), cardRequired, featuresOff: string[] (keys; the page names them), limits: { seats, records } (each or null), title?, description?, kinds? }`; `seller?`; `price` null or `SalePrice`; `seats`; `total` (amount times seats, or null); `priceUnknown?` (only ever `true`, see below); `after` null or `{ kind: string, title? }`, `kind` `charged` when a card is needed and `read_only` when not. `after` is null without an offer.
- **Limits in force:** `limits.seats` comes from the stored key `seats`, `limits.records` from `records.count`; null when neither says a number. The plan's limits, for an offer with a card with the seats bought (`limitsWithSeats`: the smaller of the two), then the offer's own over them, as `applyTrial` does. Both functions are used, not copied.
- **The price cannot be read now** (an error of the payment service, not "no price"), for an offer without a card only: `price` and `total` null and `priceUnknown: true`. With a card, or without an offer, the error stays an error; it is never answered as "no price".
- `title`, `description`, `kinds`, `seller` and `after.title` stay out until their tables exist; declare them optional now. `kind` is a plain string on purpose: `pnpm check` refuses an output list that grows later. Comment what each means.
- Order in the handler: signed in; `deployMode()` as `start`; limits; the number of seats (the seats part of `signupIssues` moves into a function both call: `{ path: 'seats', code: 'out_of_range' }`); `judgeSale` with `plan_by_offer`; `trial_offer_resolve`; `offer_get`; `salePriceOf`. Take the shared parts out of `start` into functions both call; do not write them twice.
- Limits: `signup.terms:<user>` 60 a minute; with a code also `signup.offer:<user>` and `signup.address:<hash>`, the same buckets and numbers as `start`, so a try is a try wherever it is made. The comment above `STARTS_PER_MINUTE` counts one try for each signup; correct it: a signup now asks a few times.
- One answer: every plan that is unknown, retired or not public gives the issue `start` gives; a wrong, ended, late or used-up code gives the same bytes as each other and as an unknown one. It writes nothing, no funnel event, and no log line tells why.

**`seen` of `signup.start`**: optional `{ offerId, days, amount, currency, interval, tax? }`, each nullable (null: there was no offer, or no price).
- `tax` is `'exclusive' | 'inclusive' | 'unspecified'`, null or absent; TOF2 needs it. It is compared like the amount, with the `tax` of `salePriceOf`, and never used for anything. Absent: not compared, everything as without it.
- Compared after the plan, the offer and the price are known and before `signup_create`. Any difference: `VALIDATION` with `{ path: 'seen', code: 'terms_changed' }`; nothing written, no mail, no Checkout, no funnel event.
- **It is compared and nothing else.** No amount, day or id of it reaches a database call, Checkout, log or answer.
- With `seen` the price is asked once before the first write, by `salePriceOf`, for the `no_price` check and the comparison together. `createCheckout` asks again as it does today; TOF2S06 closes that. Without `seen` the check stays on `priceObjectOf`.
- When the price cannot be read and the offer needs no card: id and days are compared, the price fields (`amount`, `currency`, `interval`, `tax`) are skipped. If the service is back and `seen` had no amount, that is a difference like any other. With a card, or without an offer, the error stays. One `docs/DECISIONS.md` line for this rule in `terms` and `start`.
- Without `seen` everything is as today, in answers and in calls made.

## Done when

- `terms.test.ts` proves, on own plans and offers: plan offer, prospect offer and campaign code; a private plan opened by a code; card and no card; no offer; no price; tax said and not said; a total of several seats; the limits with 10 users and 10,000 records of the offer, with the plan's own, and with a card where fewer seats are bought than the plan holds; seats 0 and `SEATS_MAX + 1` give `out_of_range`, a fraction is refused
- it proves the limits: a try with a code in `terms` counts for `start` and the other way round, by user and by address; the 61st question in a minute is refused; one signup with a code and three changes of seats stays inside every limit; the refusals of one kind are equal, byte for byte
- it proves `seen`: each of the six fields wrong gives `terms_changed` with no new row in `signups`, no mail and no object in the stand-in; only `tax` different: `terms_changed` at `seen` and nothing written; `tax` absent, the rest right: goes on; all right goes on; `seen` absent goes on; a forged `amount` equal to the real one changes nothing of what is paid
- it proves the payment service being away: without a card `terms` gives `priceUnknown` and `start` goes on, a changed id or day still refuses, a service that is back with an amount refuses; with a card and without an offer the error stays, and nothing is written
- `offer-get.test.ts` proves the function as `erp_client`: every key, null for an unknown id and for an `ended` offer, limits that are no map, and that no other column is in the answer
- the patch was applied and found complete, and the registrations are complete: assistant rule `never` for `terms`, isolation inputs of the procedure and the function, `matrix.test.ts` (reads and app scope), `extras.json`, `client-functions.test.ts`, the threat row
- `node tools/checks/frozen.mjs` passes with no frozen file changed
- every short command of this step in `autobuild/plan.json` exits 0; the gate runs the long ones
- the report `autobuild/reports/TOF1S01a.md` holds the line `Whole run: owed until TOF1S03b`, `Deploy:` (one additive migration, applied before the new code) and `## Closing block` with the final types of the output, the issue codes and every bucket, for S02

## Out of scope

- Any page (S02), the seed (S03), title, kinds, versions and "no end" (second half), our own price lines (TOF2). The type of `trial.days` in the answer of `start` stays.
