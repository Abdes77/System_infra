# TADT2S02 · The button and the budget in the wire

- Mark: after TADM. It must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). The merged code wins over this
  brief for names; the report says where they differ.
- Requirements: Q41.1572, Q41.1576. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1572 Q41.1576`.

## Outcome

The wire can ask TikTok for button words, make a portfolio of them and create an ad with it, it says the most a budget that raises itself can become,
and it can say of one campaign whether its budget is fixed. Nothing the wire already sends changes by a byte.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5.1 5.2 5.4 5.20 6 7` (the contract file: short names, gate, rules, what the plan settled)
- `packages/ads-wire-tiktok/src/{create-ad,objects,operation,request,answer,refuse,amount,same,notes,index}.ts`,
  `packages/ads-wire-tiktok/src/transactions.ts` (TADM's, the pattern of operations beside the wire)
- `packages/ads-wire-tiktok/test/support.ts` (head comment: the form of a fixture),
  `packages/ads-wire-tiktok/test/{members,imports,conformance,objects,create-ad}.test.ts`, one fixture folder of TADM's extras
- TikTok's pages 1739362202742785, 1739091950439426, 1843317390059522, 1847302878676994 (contract section 4 says how to read them); for the budgets
  1843312818332930, 1843312852800706
- `packages/server/test/advertising/platforms/tiktok/{speaker,speaker-types,speaker-request,speaker-change,fixture-check}.ts` (TADT2S03a, S03b) and
  `Provides:` in their reports

## Owns

- `packages/ads-wire-tiktok/src/call-to-action.ts`; `packages/ads-wire-tiktok/src/{create-ad,objects,amount,results,index,notes}.ts`; `packages/ads-wire-tiktok/src/vendor/our-digits.json`
- `packages/ads-wire-tiktok/test/{amount,results}.test.ts` (added cases);
  `packages/server/test/advertising/platforms/tiktok/currency-digits.test.ts`
- `packages/ads-wire-tiktok/test/call-to-action.test.ts`, `packages/ads-wire-tiktok/test/{members,imports,conformance,objects}.test.ts`,
  `packages/ads-wire-tiktok/test/fixtures/tiktokAds.*/`, `packages/ads-wire-tiktok/test/fixtures/{getObject,listObjects}/`
- `packages/server/test/advertising/platforms/tiktok/speaker-button.ts`, `packages/server/test/advertising/platforms/tiktok/speaker-button.test.ts`,
  one line in `packages/server/test/advertising/platforms/tiktok/speaker.ts` (in `newParts()`; `PARTS` is made from it)

## Do not change

- `packages/ads-wire-tiktok/src/wire.ts`, every fixture that is there, but for the one value named below,
  `packages/ads-wire-tiktok/src/transactions.ts` and TADM's lines in `index.ts` and `notes.ts`
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- `call-to-action.ts` exports the frozen `tiktokAds`, re-exported by `index.ts`:
  ```ts
  export interface CallToAction { assetIds: string[]; text: string }
  export const tiktokAds: {
    recommendCallToAction: WireOperation<{ goal: WireGoal; language: string }, CallToAction[]>;
    createCallToAction: WireOperation<{ entries: CallToAction[] }, { id: string }>;
    createAdWithCallToAction: WireOperation<CreateAdInput & { callToActionId: string }, { id: string }>;
    /** Whether the budget of one campaign of ours is fixed (contract 5.4). */
    readFixedBudget: WireOperation<{ id: string }, { dailyMinor: number } | null>;
  };
  ```
- **Recommend** (`read`): `GET /creative/cta/recommend/` with `advertiser_id`, `new_version` `true`, `objective_type`, `promotion_type`, `language`.
  `leads`: `LEAD_GENERATION` twice; `visits`, `sales`: `WEB_CONVERSIONS`, `WEBSITE`; `calls`: refused, `not_supported`. `language` is `^[a-z]{2}$`,
  else refused, and always sent. Read `data.recommend_assets[]`: `asset_ids` (texts of digits, at least one), `asset_content` (1 to 100 characters);
  at most the first 20; none, or one that cannot be read: `answer_incomplete`.
- **Create the portfolio** (`change`): `POST /creative/portfolio/create/` with `advertiser_id`, `creative_portfolio_type` `'CTA'`, `portfolio_content:
  [{ asset_content, asset_ids }]`, ids as text; reads `data.creative_portfolio_id` (digits). 1 to 20 entries, else `too_many` or `text_not_supported`.
- **The ad** shares `bodyOf` and the reading of `create-ad.ts`; both take the button as an argument, once: `{ list: word }` or `{ portfolio: id }`.
  With a portfolio: `ad_configuration.call_to_action_id` and **no** `call_to_action_list`; `CUSTOMIZED_USER` refused, `identity_shape`; an answer that
  states another `call_to_action_id`: `answer_differs`. `callToAction` of the input is checked and not sent. The plain `createAd` keeps its behaviour:
  all its fixtures pass unchanged, and a test compares its requests as text.
- **`readFixedBudget`** (`read`): the request of `getObject` for a campaign, built and read by the code of `objects.ts`, not written again. `{
  dailyMinor }` only when the one row is that id, `budget_auto_adjust_strategy` is stated as `UNSET`, no `current_budget`, no `scale_budget_setting`
  and no `scheduled_budget` other than 0 stands beside it, and the mode is a daily one; every other readable answer, no row among them, is null. An
  unreadable answer is an error, never null.
- `accountOf` answers the advertiser for all four. The tests that swap ids and damage answers in `conformance.test.ts` run for them too. Notes under
  `tiktokAds.<name>`, `confirmed: false`.
- **The ordinary path** (contract 5.1): `readRow` gives a budget only for `campaign_automation_type` `MANUAL`, for campaigns and ad groups;
  `SMART_PLUS`, a new word, none: `dailyMinor` and `lifetimeMinor` null. The row is still listed. One value that is there today is wrong by this and
  is corrected, with its reason in the report: `packages/ads-wire-tiktok/test/fixtures/listObjects/answer-campaigns-manual.json`, "Older Smart+", 3000
  becomes null. Rows made by `objects.test.ts` without a type get `MANUAL` where they mean a campaign made by hand.
- **The bound** in `budgetOf` of `objects.ts` (contract 5.1 and 5.2, which win over the words of the spec). In `BigInt`, never in floating point:
  `AUTO_BUDGET_INCREASE`: `budget` in minor units × 61918 / 10000 (1.2^10 = 6.19173…), rounded up, or `current_budget` when that is higher; an
  unreadable `current_budget` that is there: null; `SCALE_BUDGET`: `budget` + `increase_budget`, both rounded up; a missing or negative amount: null.
  A sum that is no safe integer: null. `setBudget` stays as it is: it never confirms a budget that raises itself.
- **A wrong pair of currency and digits is refused, and an unknown currency too** (contract 5.25). The pattern is `checkDigits` of
  `packages/ads-wire-meta/src/money.ts`, but stricter: there an unknown currency passes, here it is refused. New data file `vendor/our-digits.json`: a copy of `CURRENCY_CODES` with `DIGITS_NOT_TWO` of
  `packages/money/src/currencies.ts`, every code, **not plain ISO 4217** (contract 5.25), with the commit it was copied from. `toAmount`, `fromAmount` and the value of a result ask it. Building refuses by `refuse`
  (`amount_invalid`, `currencyDigits`: a `TypeError`, as everywhere in this wire); reading is an error of class `invalid`, not null and never an
  amount, so that it is not mistaken for a budget TikTok leaves out. **No import of `@erp/money`**, and no change in `.dependency-cruiser.cjs` or
  `package.json`. TADM's transfers use the same functions: they refuse too.
- **The speaker's part**: `buttonParts`: hears and says the three of the button; `readFixedBudget` is a twin of `getObject`; keeps which portfolio
  belongs to which account; an ad with a portfolio of another account is refused with TikTok's code for a wrong parameter, and an ad under a linked
  account with the plain list too (a trait `takesPlainList`, default off).

## Done when

- fixtures first: `build`, `answer`, `error` for each of the four, and for `getObject` and `listObjects`: `AUTO_BUDGET_INCREASE` with a lower and a
  higher `current_budget`, `SCALE_BUDGET`, one amount missing, a wrong mode, `scheduled_budget`, `current_budget` beside `UNSET`; for the ordinary
  path a row of each type; each with `source` and `confirmed: false`
- `call-to-action.test.ts`: every rule above; 40118 read as `permission`, `not_applied`; `objects.test.ts`: 49.99 USD gives 30953 (rounded up, never
  30952); a currency without decimals; on the ordinary path `MANUAL` as before, `SMART_PLUS`, `NEW` and none without a budget; `readFixedBudget`:
  100.00 with `UNSET`, null for each raising strategy, for none stated, for no row
- `amount.test.ts`: USD with 0, 1, 3 digits, JPY with 2, KWD with 2, a code in small letters: refused, by every operation of the wire that carries or
  reads money, transfers included, and no request text exists; an unknown currency too; every currency of `vendor/currency.json` with
  our digits works both ways, ALL, COP, PKR and HUF with 0 among them; ISO's 2 for them is refused
- `currency-digits.test.ts` (server): the wire's table and that of `@erp/money` have the same codes and the same digits, both ways; it fails for a planted
  difference and for a missing code
- `members.test.ts` expects the new exports beside TADM's; no assertion is removed or made weaker; the requests of `createAd` are the same text as at
  `origin/main`
- `speaker-button.test.ts`: the check of TADT2S03a over the part; the real wire makes a portfolio and an ad with it; a portfolio of another account is
  refused
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tadm`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests packages/ads-wire-tiktok
  packages/server/test/advertising/platforms/tiktok/speaker-button.test.ts packages/server/test/advertising/platforms/tiktok/speaker.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S02` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S02` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Provides:`, `Not confirmed:`, `Plan changes needed:`

## Out of scope

- Choosing, keeping and forgetting a portfolio (TADT2S07, TADT2S09); the plain list as a way for the binding (never).

## Review

By an agent that did not see the work, on Opus at high effort. Recompute three bounds by hand. Look for a readable answer in which `readFixedBudget`
says an amount although TikTok may raise it. Compare the request texts of `createAd` with `origin/main`. Read the four pages against the fixtures. Try
to make a budget that TikTok raises read lower than it can become. A reviewer does not run the full `pnpm verify` (contract section 1).
