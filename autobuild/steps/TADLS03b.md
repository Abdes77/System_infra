# TADLS03b · Fixtures of the two creates

## Outcome

What a campaign group and a LinkedIn campaign must look like when we create them is written down from LinkedIn's
pages, by an agent that will not write the code: the budget, the end, the bid, the political statement and the
targeting, field by field. TADLS07 and TADLS07b build against these files.

## Read

- autobuild/steps/TADL-contract.md (sections 2 and 5)
- autobuild/SPEC.md: Q41.1016 to Q41.1018 (lines 237 to 275), Q41.1007 (136 to 149), Q41.1022 (310 to 314)
- docs/research/advertising-wire-linkedin.md: `createCampaign`, `createAdGroup`, `## Settled questions` (the table of
  facet URNs above all)
- the vendor's pages, each with `?view=li-lms-2026-11`, saved and read by heading:
  `https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/` with
  `create-and-manage-campaign-groups` and `create-and-manage-campaigns`;
  `https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing-type-combinations`;
  `https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ads-targeting`;
  `https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/targeting-criteria-facet-urns`
- packages/ads-wire-linkedin/test/fixtures.ts, one fixture folder of TADLS03, `src/wire.ts` lines 132 to 194

## Owns

- packages/ads-wire-linkedin/test/fixtures/createCampaign/ and test/fixtures/createAdGroup/

## Do not change

- `src/**`, every test file, the other fixtures, everything outside the package.

## Interfaces

Review: open the vendor page named in each fixture and compare method, address, field names, enum words and success
status; list the pages opened in the review report under `Pages opened:`.

- `createCampaign`: `build.json` with `status: 'DRAFT'` and `runSchedule.start` only; `answer.json` 201 with `x-restli-id`;
  `error.json` 400 that names a field.
- `createAdGroup`: `build-leads.json` (goal `leads`, `max_clicks` with a limit per click), `build-visits.json` (goal
  `visits`, `target_cost`, ages 25 to 54, one gender, two languages, a target facet with a URN that holds signs such as
  `urn:li:staffCountRange:(2,10)`, an excluded place), `build-yen.json` (a currency without decimals); `answer.json`;
  `error.json` 403, `error-invalid.json` 422 or 400 with a field.
- Every `createAdGroup` request holds `dailyBudget`, both ends of `runSchedule` (the end is 00:00 UTC of the day after
  `endDay`), `politicalIntent`, the three bid fields, `locale` of the first language, and the three switches that are false.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures createCampaign createAdGroup` passes
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts` passes (the rules for every request hold for them)
- `node autobuild/steps/tadl-checks.mjs scope` and `contract` pass; the report has `Not confirmed:`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- **builder only**, last: `node autobuild/steps/tadl-checks.mjs save TADLS03b` (the full `pnpm verify`) ends with exit 0
  and your report has its line `Verify: exit 0 in <s> s` (contract, section 1). A reviewer does not run it, also after
  a change: it runs the step's own checks and the three `--only` phases, and names what it changed under
  `Changed after the full run:`

## Out of scope

- Any code; `findTargets` (TADLS07); changes to what exists (TADLS09).
