# TOF1S04 · A trial without a card, in the browser

Depends on: TOF1S02, TOF1S03, TOF1S03b. Requirement Q42.105 of `autobuild/SPEC.md`.

## Outcome

One browser test shows the way of the first customers: the terms, the emailed code, the workspace, the days left on `/billing`, and that the payment service was given nothing.

## How this step is worked

- **If a permission check refuses something, leave it.** The same change by another tool, command or detour is not allowed either; the report says what was refused. Test files are written with Edit and Write, not by a script that writes source.
- **The repository is open to all:** no secret, no address of a person (use `unique()` names at `signup.test`), no words on how a limit could be passed, in the test, the report and the commit message.
- **The values come from the seed.** `START_OFFERS` of `tools/seed/start-values.mjs` is read; 14, 10 and 10,000 are not typed into the test. They are the values of a first offer that staff may change.
- **The stand-in only**, never Stripe; nothing is bought; no key is asked for.
- **Browser runs are long:** start them detached, output in `.tmp/`, and wait for the end without looking every few minutes. Nothing heavy runs beside them. No whole `pnpm verify` in this step, neither by you nor by the reviewer.
- **They/them** for people in names of tests, comments and the report.
- The checks of this step, `playwright.config.ts` and `tools/accept/suites.json` stay as they are.

## Read

- `e2e/README.md:1-45`; `e2e/plan-and-settings.spec.ts:1-140` (a trial by a campaign code: the nearest example, with its plan of its own and its price); `e2e/plan-pages.ts` (`part`, `expectSeen`), `e2e/helpers.ts`, `e2e/ui.ts` (`emailedCode`, `messagesTo`)
- `tools/seed/start-values.mjs`; the closing block of `autobuild/reports/TOF1S02.md`
- `tools/stripe-mock/server.mjs:1-60, 2355-2400, 2655-2670`, one short file of `tools/stripe-mock/test/`
- `packages/server/test/signup/trial-cardless.test.ts:195-280` (what "no Stripe object" is compared with on the server)

## Owns

- `e2e/signup-trial.spec.ts` (new)
- `tools/stripe-mock/server.mjs`: one route more, `GET /mock/counts`, that answers how many customers, Checkout sessions, subscriptions and invoices it holds, with its line in the header comment and a case in `tools/stripe-mock/test/`. Additive: no existing route changes.
- A line in `e2e/README.md` only if a new rule is needed. Lines at the end of `docs/DECISIONS.md`

## Do not change

- Any product code, the seed, any other browser test. If the walk shows a fault, report `STATUS: BLOCKED` with what was seen and where it comes from; do not walk around it.

## Interfaces

- **An own public plan** with the features of `standard`, made with `psql` as `makePlan` does, a price for it in the stand-in, and the start offer's values stored on it as a plan offer, taken field by field from `START_OFFERS[0]` with only the plan key replaced. **Never an offer on `standard`** in this database: four other files sign up there and pay.
- It ends its plan and offer in `finally`, so any other file can run after it.
- **The walk**, in the parts of `part()`:
  1. `/signup?plan=<plan>` without a code; sign in with the emailed code; name and subdomain.
  2. The terms stand on the page before the button is pressed: plan name, days, no card, own domain left out, users and records, price, total, the sentence on tax, what follows. Then the button.
  3. The six-digit code from the mail; the workspace opens on its own host.
  4. `/billing`: a free trial, and the days left as the offer says.
  5. Nothing at the payment service: the counts of `GET /mock/counts` before the button and after the workspace are the same, the browser never opened a page of the stand-in, `stripe_customer_id` of the workspace's row in `auth.organization` (its id is the workspace's id) is null, and `auth.subscription` has no row whose `reference_id` is the workspace.
- One file, one test, no accessibility scan here (the page is scanned in `e2e/a11y/client.spec.ts`), no pause of a fixed length, no retry.
- **Browser time: at most 25 seconds** by Playwright's own time of this test, run alone. If it is over, shorten the walk; no limit is raised.
- **The floor** (`minPassed` of `test:e2e`): this step adds one test and does not touch the number, because the floor is raised only from a recorded run of the whole suite. Write `Floor: unchanged, +1 test` into the report; S05 deals with it.

## Done when

- `pnpm test:e2e e2e/signup-trial.spec.ts` passes alone on a fresh database, three times in a row
- it passes before and after `e2e/signup.spec.ts` and `e2e/plan-and-settings.spec.ts` in one run, and those pass unchanged
- the test is red when the terms are missing and when a customer is made in the stand-in: tried by hand, taken back, and written into the report
- `node tools/checks/e2e-gate.mjs` passes
- every short command of this step in `autobuild/plan.json` exits 0; the gate runs the long ones; no server is left running
- the report `autobuild/reports/TOF1S04.md` holds the lines `Browser time: <seconds> s`, `Floor: ...` and `## Closing block`

## For the reviewer

- The first question: does the file go red when the terms are missing from the page, and when a customer is made at the stand-in? Try both, take both back, and write what you saw.
- Then: does it read its values from the seed, and does it leave nothing that another file could meet?

## Out of scope

- Paying, seats, the end of a trial, an offer by a code (other files have them), pictures.
