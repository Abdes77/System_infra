# TADLS03b: review

No changes needed.

Pages opened: (all with `?view=li-lms-2026-11`, 22 December 2026, each answered 200)

- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing-type-combinations?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ads-targeting?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/targeting-criteria-facet-urns?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/targeting-criteria?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11
- Searched for single words only: `recent-changes` (legacy geo, `politicalIntent`), `language-codes` (`es_ES`), `supported-currencies` (JPY), `campaign-objectives` (`WEBSITE_VISIT`)

## Checked

- **All ten fixtures against the pages**: method, address, field names, enum words, success status.
  - Create of a group: `ACTIVE` or `DRAFT` only, `runSchedule.start` required, `end` not. The page names no success status and no header, so `confirmed: false` on `createCampaign/answer.json` is right.
  - Create of a LinkedIn campaign: 201 with "the ID in the x-restli-id response header"; every field the table requires is sent. `WEBSITE_VISIT` is in this page's own carousel sample.
  - Bids: `NONE` with `LEAD_GENERATION`, `TARGET_COST_PER_CLICK` and `MAX_CLICK` with `WEBSITE_VISIT` are allowed combinations; `CPC` for the target cost and `CPM` with 0 for automatic bidding are the page's.
  - Targeting: `include.and` with one `or` each, `exclude.or`, the facet names and the URN forms, also `urn:li:function` and the ranges with brackets. The page's own sample has `locations` in both `include` and `exclude`. Places are only `urn:li:geo:<id>`.
  - Errors: status, code and sentence of all four. `error-invalid.json` follows the page's example ("cannot be lower than"), not its template ("can't"). The error page shows no `/CampaignGroup/...` path, so `confirmed: false` on `createCampaign/error.json` is right.
- **Against the spec and the briefs** (Q41.1007, Q41.1008, Q41.1016 to Q41.1018, Q41.1022, question 17): every case the brief lists is there; `paused` is `DRAFT`, `active` is `ACTIVE`; `politicalIntent`, both ends, `dailyBudget`, the three bid fields, `locale` and the three false switches stand in every ad group request. Error classes, `field` and `outcome` follow the table. Nothing contradicts the brief of TADLS07b.
- **Numbers**: the times are 2027-01-01, 2027-02-01 (the day after `endDay`) and 2026-12-21T10:00Z (`ctx.now`); amounts have two decimals for USD and none for JPY; ages 25 to 54 are exactly two of LinkedIn's ranges.
- No token, no person, nothing copied (no row in `THIRD_PARTY.md` needed). No frozen contract file changed. The fixture hashes in the builder's report match the files.

## Known limits, not changed

- `build` and `parse` are not compared with these fixtures until TADLS07b adds the code; until then the harness checks form and request rules only.
- `createAdGroup/error.json`, `error-draft-group.json` and `error-invalid.json` are `confirmed: true` although the page shows no whole body for exactly these cases. Each note says what is the page's and what is ours, so I left them.
- I agree with the builder's warning: a start equal to `ctx.now` may be refused as `DATE_TOO_EARLY`, since the request arrives a moment later. The spec asks for it and a refusal creates nothing. The live check must try a campaign that starts today.

## Commands run

- `node autobuild/steps/tadl-checks.mjs fixtures createCampaign createAdGroup`: ok
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts`: `KAD14 0 of 28`, 126 tests passed
- `node autobuild/steps/tadl-checks.mjs scope`, `contract`, `verified TADLS03b`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- Not run: the full `pnpm verify`, as section 1 of the contract tells a reviewer. No file of the package changed, so the builder's full run still covers the code.
