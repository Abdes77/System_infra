# TOF1S08b · The second start offer as a draft, and two offers side by side in the browser

Depends on: TOF1S08a. Requirements Q42.104 (the second offer), Q42.114 (the two offers with an end, and the check).

## Outcome

`pnpm seed:platform --start-values` also brings the small plan and, as a draft, the offer without an end that staff can publish later. A browser test makes two different offers in the admin app and signs up on each by its link. A check keeps the names and numbers of the start values out of the code.

## How this step is worked

- **A command the permission check refuses stays refused.** It is not tried in another form or by another tool; the report names it. Source files are changed with Edit and Write, never by a script that writes source text.
- **The repository is public:** no secret, no person's address, and nowhere (code, tests, comments, report, commit message) an account of how a limit could be passed. Say what the function does and what a customer gains.
- **No offer is special:** no branch, name or number in code comes from the trial or the free version. Tests make their own offers.
- **Only the stand-in for Stripe.** Nothing is bought, no key is asked for.
- **Long commands run detached**, one after another, output in `.tmp/`, and are not looked at every few minutes. Neither the builder nor the reviewer runs a whole `pnpm verify`. The gate runs the tests of the packages this step touches and of those that use them. Your own runs are `pnpm test tools/seed/ tools/checks/ packages/server/test/signup/start-values.test.ts` and `pnpm test:e2e e2e/offers.spec.ts`.
- **They/them** for people. The checks in `autobuild/plan.json` stay as they are; no limit is raised, no test weakened. Where a test of today must change because the behaviour asked for here differs, the report names the test and the sentence of the specification.

## Read

- `docs/design/part-42.md` 4.2, 8 (Q42.104, Q42.114), 10 (points 3 and 4); `autobuild/SPEC.md`, "Browser time"
- `tools/seed/{start-values,platform}.mjs`, `tools/seed/{start-values,platform}.test.ts`; `packages/config/src/trial-defaults.ts`; `docs/HUMAN_TODO.md` item 7.TOF1-1
- `e2e/signup-trial.spec.ts` (S04: how a visitor signs up without a card), `e2e/admin/{helpers.ts,plans-offers.spec.ts}`, `e2e/plan-pages.ts`, `e2e/helpers.ts`, `e2e/README.md`
- `docs/HOWTO.md:345-360`; `tools/checks/no-crm-code.mjs` as an example of a check on names

## Owns

- `tools/seed/{start-values,platform}.mjs` and their tests; `packages/server/test/signup/start-values.test.ts`
- `tools/checks/offer-names.mjs` (new), its fixtures, its line in `tools/checks/index.json`
- `e2e/offers.spec.ts` (new); `docs/HUMAN_TODO.md`: the item `7.TOF1-2` and the text of `7.TOF1-1` where it says what is added; `docs/RUNBOOK.md`: one paragraph in the section of track TOF1; lines at the end of `docs/DECISIONS.md`

## Do not change

- Packages, apps, migrations; what the seed does without `--start-values`; the first start offer.

## Interfaces

- **The plan `limited`:** not public, no price, features `core`, `records.csv`, `records.search`, no limits of its own. Added when there is no plan of that key; one that is there stays as staff made it.
- **The draft:** scope `campaign`, code `start-free`, plan `limited`, no end, no card, no features left out; limits `limits.enforce_quotas` 1, `seats` 2, `records.count` 500, `storage.bytes` 1 GiB, `email.external` 0, `ai.tokens_month` 0, and the present guards (`withTrialGuards`); kinds `contact`, `task`; nothing follows; title and text in the languages of the first offers' texts, English at least; status `draft`. It is there when any offer, in any status, has this code: then nothing is written.
- `seedStartOffers` takes offers of the scope `campaign` with the lock a save of staff takes (`trial_offer_code:<code>`), after `trial_offer_plan:<plan>` where it needs both (the header of `4201_offers.sql`). It prints a line for each: added or kept.
- **`7.TOF1-2` in `docs/HUMAN_TODO.md`**, for when the free version is wanted: publish the draft on `/trials`; save the trial with `limits.enforce_quotas` 1 and the free version as what follows; switch on `billing.offers` in the plan `standard`. What to see afterwards, in plain words. That it can be published from S09a on, and that nothing happens by itself.
- **`offer-names.mjs`** reads `packages/*/src`, `apps/*/src`, `packages/db/migrations/platform/42*` and `5998*`, and fails on `start-free`, `start_free`, on `'limited'` or `"limited"` where it stands for a plan (`plan_key`, `planKey`, a list of plans), and on 14 as a number of days of an offer or trial. The word "limited" in ordinary text is no fault. What it finds today that means something else goes into the check with its reason, not into a list of files let through.
- **`e2e/offers.spec.ts`**, at most 25 s in all, with a plan of its own: staff make an offer for a campaign (7 days, no card, a title) and one with a card for 30 days, both with `unique()` codes; a visitor opens each link and reads its title, days and whether a card is needed; the first is walked to the workspace, the second to the stand-in's payment page; then staff change the first, and a page opened before finishes on what it was shown while a new visitor reads the new version. At the end the offers are ended and the plan retired. No fixed pause; set-up that has a test of its own goes through the API.

## Done when

- the seed's tests: both start offers and the plan are added; twice is once; what staff changed, published or ended stays; without the option nothing is added; without a staff owner nothing is written
- the draft is given to nobody: not by its code, its plan or its id
- `offer-names.mjs` passes, is red for each fixture, and `node tools/checks/selftest.mjs` passes
- `e2e/offers.spec.ts` passes twice in a row and alone; the report has `Browser time: <seconds> s`, at most 25
- it goes red when the older version is not finished on; the report says how you saw it
- `docs/HUMAN_TODO.md` and the runbook say what is there, in words staff understand; nobody has to read a design
- every short command of this step in `autobuild/plan.json` exits 0
- the report `autobuild/reports/TOF1S08b.md` holds `Whole run: GitHub's run on the draft pull request, owed after the review of TOF1S08b`, `Browser time: `, `Floor: ` (browser tests added), `Deploy:` (by hand, once: 7.TOF1-1, which now adds both) and `## Closing block`

## Out of scope

- Publishing the draft, the third offer (no end, 5 users) in the browser (S10), a page or website for an offer.
