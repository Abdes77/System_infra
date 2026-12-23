# TADT2S02 · The button and the budget in the wire

- Mark: after TADM. It must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). The merged code wins over this
  brief for names; the report says where they differ.
- Requirements: Q41.1572, Q41.1576. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1572 Q41.1576`.

## Outcome

The wire can ask TikTok for button words, make a portfolio of them and create an ad with it, and it says the most a budget that raises itself can
become. Nothing the wire already sends changes by a byte.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5.1 5.2 6 7` (the contract file: short names, gate, rules, what the plan settled)
- `packages/ads-wire-tiktok/src/{create-ad,objects,operation,request,answer,refuse,amount,same,notes,index}.ts`,
  `packages/ads-wire-tiktok/src/transactions.ts` (TADM's, the pattern of operations beside the wire)
- `packages/ads-wire-tiktok/test/support.ts` (head comment: the form of a fixture),
  `packages/ads-wire-tiktok/test/{members,imports,conformance,objects,create-ad}.test.ts`, one fixture folder of TADM's extras
- TikTok's pages 1739362202742785, 1739091950439426, 1843317390059522, 1847302878676994 (contract section 4 says how to read them); for the budgets
  1843312818332930, 1843312852800706
- `packages/server/test/advertising/platforms/tiktok/{speaker,speaker-types,speaker-hear,speaker-say,fixture-check}.ts` (TADT2S03)

## Owns

- `packages/ads-wire-tiktok/src/call-to-action.ts`; `packages/ads-wire-tiktok/src/{create-ad,objects,index,notes}.ts`
- `packages/ads-wire-tiktok/test/call-to-action.test.ts`, `packages/ads-wire-tiktok/test/{members,imports,conformance,objects}.test.ts`,
  `packages/ads-wire-tiktok/test/fixtures/tiktokAds.*/`, `packages/ads-wire-tiktok/test/fixtures/{getObject,listObjects}/` (new files)
- `packages/server/test/advertising/platforms/tiktok/speaker-button.ts`, `packages/server/test/advertising/platforms/tiktok/speaker-button.test.ts`,
  added lines in `packages/server/test/advertising/platforms/tiktok/{speaker.ts,unheard.json,fixture-check.ts}`

## Do not change

- `packages/ads-wire-tiktok/src/wire.ts`, every fixture that is there (none is changed or removed), `packages/ads-wire-tiktok/src/transactions.ts` and
  TADM's lines in `index.ts` and `notes.ts`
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
- `accountOf` answers the advertiser for all three. The tests that swap ids and damage answers in `conformance.test.ts` run for them too. Notes under
  `tiktokAds.<name>`, `confirmed: false`.
- **The bound** in `budgetOf` of `objects.ts` (contract 5.1 and 5.2, which win over the words of the spec). In `BigInt`, never in floating point:
  `AUTO_BUDGET_INCREASE`: `budget` in minor units × 61918 / 10000 (1.2^10 = 6.19173…), rounded up, or `current_budget` when that is higher; an
  unreadable `current_budget` that is there: null; `SCALE_BUDGET`: `budget` + `increase_budget`, both rounded up; a missing or negative amount: null.
  A sum that is no safe integer: null. `setBudget` stays as it is: it never confirms a budget that raises itself.
- **The speaker's part**: `buttonParts`: hears and says the three; keeps which portfolio belongs to which account; an ad with a portfolio of another
  account is refused with TikTok's code for a wrong parameter, and an ad under a linked account with the plain list too (a trait `takesPlainList`,
  default off).

## Done when

- fixtures first: `build`, `answer`, `error` for each of the three, and for `getObject` and `listObjects`: `AUTO_BUDGET_INCREASE` with a lower and a
  higher `current_budget`, `SCALE_BUDGET`, one amount missing, a wrong mode, `scheduled_budget`, `current_budget` beside `UNSET`; each with `source`
  and `confirmed: false`
- `call-to-action.test.ts`: every rule above; 40118 read as `permission`, `not_applied`; `objects.test.ts`: 49.99 USD gives 30953 (rounded up, never
  30952); a currency without decimals; the ordinary path as before
- `members.test.ts` expects the new exports beside TADM's; no assertion is removed or made weaker; the requests of `createAd` are the same text as at
  `origin/main`
- `speaker-button.test.ts`: the check of TADT2S03 for the three; the real wire makes a portfolio and an ad with it; a portfolio of another account is
  refused
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tadm`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests packages/ads-wire-tiktok
  packages/server/test/advertising/platforms/tiktok/speaker-button.test.ts packages/server/test/advertising/platforms/tiktok/speaker.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S02` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S02` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Provides:`, `Not confirmed:`

## Out of scope

- Choosing, keeping and forgetting a portfolio (TADT2S07, TADT2S09); the plain list as a way for the binding (never).

## Review

By an agent that did not see the work, on Opus at high effort. Recompute three bounds by hand. Compare the request texts of `createAd` with
`origin/main`. Read the four pages against the fixtures. Try to make a budget that TikTok raises read lower than it can become. A reviewer does not
run the full `pnpm verify` (contract section 1).
