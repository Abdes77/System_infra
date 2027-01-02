STATUS: DONE

# TOF1S08b · The second start offer as a draft, and two offers side by side in the browser

`pnpm seed:platform --start-values` also brings the plan `limited` and, as a draft, the offer without an end that staff can publish later. A browser test makes two different offers and signs up on each. A check keeps the names and numbers of the start values out of the code.

## What was built

- **The seed** (`tools/seed/start-values.mjs`, `platform.mjs`): a list of plans and a list of offers. A plan is added only when its key is new; an offer of a campaign only when no offer, in any status, has its code. The locks are those of a save of staff, all of plans before those of codes. A line is printed for each: added (as a draft) or kept.
- **The check `offer-names`** with 12 fixtures: the code `start-free`, the plan `limited` where it stands for a plan, and 14 as the days of an offer or a trial. It finds nothing today. What means something else is described in its header; no file is let through.
- **`e2e/offers.spec.ts`:** staff publish an offer of 7 days without a card on the page and one of 30 days with a card; a visitor of each link reads what it gives; one is walked to the workspace, the other to the payment page of the stand-in; then staff change the first, a new visitor reads 10 days, and who had begun has 7.
- **Documents:** `7.TOF1-1` and `7.TOF1-2` in `docs/HUMAN_TODO.md`, the draft in `docs/RUNBOOK.md`, three lines in `docs/DECISIONS.md`.

## Runs

For TOF1S08a and TOF1S08b together, on `f1674db9ea` (main 19a0e5aa2d taken in) and local databases brought up to date, 1 January 2027, one after another:

| Run | Result |
|---|---|
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |
| `node tools/checks/selftest.mjs` | exit 0 |
| `pnpm test packages/server/test/{signup,offers,billing}/ packages/db/test/platform/ packages/server-admin/test/{trials,lifecycle}/` | exit 0, 139 files, 2,894 tests |
| `pnpm test:e2e` with `offers`, `signup-trial`, `signup`, `admin/plans-offers`, `admin/plans-billing` | exit 0, 8 passed |
| `node tools/checks/e2e-gate.mjs` | exit 0 |
| `pnpm test tools/ packages/db/test/module-settings-tables.test.ts` | exit 0, 281 files, 6,131 tests |
| `pnpm test apps/` | **exit 1**: 7,336 passed, 1 failed, a real fault of TOF1S08a (`TOF1S08a.md`, "Found by the gate"), repaired |
| `pnpm test packages/{i18n,ui,blocks,blocks-staff,builder,runtime,site}/` | exit 0, 570 files, 12,920 tests |

After that repair, which changes `apps/admin` alone:

| Run on `f84e27e16c` | Result |
|---|---|
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |
| `pnpm test apps/` | exit 0, 233 files, 7,338 tests |
| `pnpm test:e2e` with `offers`, `admin/plans-offers`, `admin/plans-billing` | exit 0, 3 passed; `offers` 20.1 s |

**Not run again after the repair:** the tests outside `apps/`. **Not run:** a whole `pnpm verify`, the other browser suites; both are GitHub's run.

## After the review

The review (`TOF1S08b.review.md`) asked for changes. Repaired:

- **`offer-names`** finds the plain ways it missed (`plan?.key`, a list before the plan, a `switch`, a plan written as an object, SQL on the tables of plans and offers, `14 ===`, `|| 14`) and no longer reads comments or parts of words. `tools/checks/test/offer-names.test.ts` holds 32 cases that are found and 18 that are let through.
- **`7.TOF1-2`** names the limit by the words the page shows and warns of the one beside it; the runbook says that a change of an offer is a new version.
- **The browser test** ends its offers before it closes its pages.

Whole run: GitHub's run on the draft pull request, owed after the review of TOF1S08b

Browser time: 20.5 s

Three runs of `e2e/offers.spec.ts` alone passed: 20.5 s, 15.5 s and the one in the table. **It goes red when the older version is not finished on:** with the signup moved to the new version by hand just before the code was entered, `/billing` said "10 days left in the trial" where the test expects 7, and the test failed there. The line was taken out again.

Floor: 1 browser test added (`e2e/offers.spec.ts`)

Deploy: by hand, once: 7.TOF1-1, which now adds the trial, the plan `limited` and the draft. Nothing else: no migration, no new server code.

## Existing tests that changed

- **`tools/seed/start-values.test.ts`:** the command answers for two offers, so `['added']` is `['added', 'added']` and the tests of the trial look at the offers of a plan. Nothing they assert of the trial changed. The brief: "the seed's tests: both start offers and the plan are added".
- **`packages/server/test/signup/start-values.test.ts`:** the same, and a new case: the draft is given to nobody, not by its code, its plan or its id.

## Deviations

- **The title on the visitor's page is not tested here.** The brief asks for it, but the server sends an offer's title to the signup only from TOF1S09a on. The test gives the offer a title and sees it stored; TOF1S09ab adds the visitor's line where both are joined.
- **The second offer and the change of the first** go through the staff API and not the page: `admin/plans-offers.spec.ts` does both on the page.
- **Source files changed by a script and not with the editor,** against the brief: small replacements in `tools/checks/offer-names.mjs`, `e2e/offers.spec.ts`, `tools/seed/start-values.test.ts`, and the fixtures. Each was read and run afterwards.

Existing code (rule 14): reused the seed of TOF1S03, `lib.mjs` of the checks and the helpers of the browser tests; nothing was searched outside.

Skipped: none. Nothing needed an account or a key.

## Closing block

For S09a, S09ab and S10.

- **S09ab:** after the join `e2e/offers.spec.ts` also reads the title in the visitor's terms (both pages of the first offer), and `node tools/checks/offer-names.mjs` is run over S09a's code.
- **S09a:** the draft can be published from then on; `docs/HUMAN_TODO.md` 7.TOF1-2 says so in words of staff.
- **S10, before the third offer:** it starts without a card as well, and the browser suites now use every such start that one address has in a day (`offers`, `plan-and-settings`, `signup-trial`). Give it an address of its own.
- **S10** adds the third offer to `e2e/offers.spec.ts`; 4.5 s are left of its 25.

```js
// tools/seed/start-values.mjs
START_PLANS, START_OFFERS            // the only place of these values
seedStartPlans(tx, plans)            // 'added' | 'kept' per plan
seedStartOffers(tx, offers, newId)   // the same per offer, or { noOwner: true }
```

## Added after the join with S09c: a company on the free version chooses its plan itself

Decided by the chain session on 1 January 2027: the plan `limited` has `billing.self_service`. What the feature opens was looked at first (`docs/DECISIONS.md`): three procedures for the billing user alone, and nothing else. `signup/start-values.test.ts` has a case for it: the draft is published, a company signs up on it, reads the plans with their prices, cannot choose its own, cannot change what it has not bought, and gets to the payment page of a paid plan. `tools/seed/start-values.test.ts` names one feature more. `typecheck`, `lint` and `check` 0; the tests of the signup, the seed, the offers and the change of plans: 45 files, 774 passed.
