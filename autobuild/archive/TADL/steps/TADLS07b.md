# TADLS07b · Bids, create campaign and create ad group

## Outcome

The wire builds the two requests that decide what a customer's money can do at LinkedIn: a campaign group that
cannot spend, and a LinkedIn campaign that always has a daily budget, an end, a true political statement, and
exactly the targeting and bid of the plan.

## Read

- autobuild/steps/TADL-contract.md
- autobuild/SPEC.md: Q41.1016 and Q41.1017 (lines 237 to 265), Q41.1022 (310 to 314), "Decisions taken by default" 3
  and 6 (437 to 467)
- docs/research/advertising-wire-linkedin.md: `createCampaign`, `createAdGroup`, `## Settled questions`
- packages/ads-wire-linkedin/src: `request.ts`, `errors.ts`, `ids.ts`, `amounts.ts`, `names.ts`, `days.ts`, `targeting.ts`,
  `objects.ts`; `wire.ts` lines 88 to 194; test/fixtures/createCampaign/ and test/fixtures/createAdGroup/
- packages/stock/test/generate.ts lines 1 to 35 (`mulberry32`)

## Owns

- packages/ads-wire-linkedin/src/create.ts, src/bids.ts; additions to `adapter.ts`, `notes.ts`
- packages/ads-wire-linkedin/test/create.test.ts, test/create-generated.test.ts

## Do not change

- `src/wire.ts` (the contract; a mistake in it is a BLOCKED report), files of earlier steps beyond adding
  lines or a small additive change you name in the report, and everything outside contract section 2.
- `test/conformance.test.ts`, `test/fixtures.ts` and `test/operations.ts`: the harness that judges this step.
- The fixtures of TADLS03b, unless the vendor's page proves one wrong (`Fixtures changed:`).

## Interfaces

This step is money or secret safety. Its review is by an agent that did not see the work, on `opus` at
`high` where a Fable review would stand (`autobuild/CHAIN.md`, "Fable reviews wait for the owner").
Your report has the line `Fable owed: TADLS07b: second look at createCampaign, createAdGroup and the bids (money: budget, end, bid)`; the
track session copies it to `autobuild/FABLE_OWED.md`.

Review: open the vendor's pages of LinkedIn campaigns and of bid combinations named in the fixtures and compare the
request the code builds, field by field; list the pages opened under `Pages opened:`.

- `createCampaign`: `POST /rest/adAccounts/{a}/adCampaignGroups` with `account`, `name`, `runSchedule.start` and
  `status: 'DRAFT'`, never `ACTIVE`. `kind` other than `feed`, `dailyMinor` not null or `localServices` true: `TypeError`.
  `runSchedule.end` and `objectiveType` are not sent. Answer: 201, the id from `x-restli-id`, a bare number or a URN; the
  page names neither, so `WIRE_NOTES.createCampaign` has `confirmed: false`.
- `createAdGroup`: `POST /rest/adAccounts/{a}/adCampaigns`, always with `account`, `campaignGroup`,
  `associatedEntity` (`urn:li:organization:<ctx.identityId>`; null throws), `type: 'SPONSORED_UPDATES'`,
  `format: 'STANDARD_UPDATE'`, `name`, `locale`, `status`, `objectiveType`,
  `dailyBudget` (zero, less or null throws), `runSchedule` with `start` and `end`, `offsiteDeliveryEnabled`,
  `audienceExpansionEnabled` and `connectedTelevisionOnly` false, `creativeSelection: 'OPTIMIZED'`,
  `politicalIntent` (`POLITICAL` when `categories` holds `political`, else `NOT_POLITICAL`), the bid and the
  targeting. `campaignKind` other than `feed` throws.
- **`status` of `createAdGroup`** (question 17; the spec's decision 3 left it open): `paused` is sent as **`DRAFT`**,
  never `PAUSED` and never `ACTIVE`; `active` as `ACTIVE`. LinkedIn takes only drafts in a draft campaign group (400
  `ONLY_DRAFT_CAMPAIGNS_ALLOWED_IN_DRAFT_CAMPAIGN_GROUPS`), and `createCampaign` always makes a draft. `DRAFT` cannot
  spend, is read back as `paused` and is accepted in a draft and in an active group. `WIRE_NOTES` of `createCampaign`
  and `createAdGroup` name the order to start: `setStatus` `active` for the campaign, then its ad groups, then the
  ads.
- `locale` (`{ country, language }`) is the entry of the **first** language in `src/vendor/locales.json`, `en_US` when
  there is none; a test has a case with two languages (`interfaceLocales` holds both).
- End: 00:00 UTC of the day after `endDay`. Start: the later of `startDay` 00:00 UTC and `ctx.now`. An end not
  after the start throws. In `createCampaign` the start is computed the same way.
- Goal `leads` is `LEAD_GENERATION`; `visits`, `calls`, `sales` are `WEBSITE_VISIT`.
- `src/bids.ts` returns `optimizationTargetType`, `costType` and `unitCost` together, by the table of Q41.1017, given
  the column (`leads` or other): `max_clicks` without a click limit `MAX_LEAD`/`MAX_CLICK`, `CPM`, 0; with
  `maxClickMinor` `NONE`, `CPC`, the limit; `max_conversions` `MAX_LEAD`/`MAX_CLICK`, `CPM`, 0; `target_cost`
  `CAP_COST_AND_MAXIMIZE_LEADS`, `CPM`, the target, or `TARGET_COST_PER_CLICK`, `CPC`, the target. `target_cost`
  without `targetMinor` throws; a limit or target of zero or less throws. TADLS09 uses the same function.
  `CAP_COST_AND_MAXIMIZE_LEADS` stays as in the spec, unconfirmed for `LEAD_GENERATION` (question 9):
  `WIRE_NOTES.createAdGroup` has `confirmed: false` and says that a refusal is a 400 that creates nothing. A
  `maxClickMinor` with any strategy but `max_clicks`, and a `targetMinor` with any but `target_cost`, throws: a limit
  that LinkedIn would not honour is never dropped silently.
- `test/create-generated.test.ts`: a seeded generator (`mulberry32`, as in packages/stock/test/generate.ts)
  builds 2,000 inputs, right and wrong. Each either throws a `TypeError` or gives a request with an end after
  the start, a daily budget above zero in `ctx.currency`, `politicalIntent`, a place, and a name that ends
  with its marker; `accountOf` gives the account. No campaign request is ever `ACTIVE`;
  no ad group request ever holds `PAUSED`, and one from a `paused` input is always `DRAFT`.
  The generator also makes bids with a limit or target that does not belong to the strategy: they throw.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures createCampaign createAdGroup` and
  `notes createCampaign createAdGroup` pass
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts create.test.ts create-generated.test.ts` passes
- `node autobuild/steps/tadl-checks.mjs scope` and `contract` pass; the report has `Fable owed:`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- **builder only**, last: `node autobuild/steps/tadl-checks.mjs save TADLS07b` (the full `pnpm verify`) ends with exit 0
  and your report has its line `Verify: exit 0 in <s> s` (contract, section 1). A reviewer does not run it, also after
  a change: it runs the step's own checks and the three `--only` phases, and names what it changed under
  `Changed after the full run:`

## Out of scope

- A group's total budget (TADL2); refusing political advertising (TADK, TADW); LinkedIn's conversion objective.
