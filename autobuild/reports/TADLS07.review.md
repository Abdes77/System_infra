# TADLS07 · Targeting and `findTargets`: review

No changes needed.

Changed after the full run: nothing. No frozen contract file changed in the step, and no file was copied from elsewhere.

Pages opened (22 December 2026, all with `?view=li-lms-2026-11`):

- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ads-targeting?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/error-handling?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/targeting-criteria-facet-urns?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/targeting-criteria?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/references/reference-tables/language-codes?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/recent-changes?view=li-lms-2026-11

## What was checked

- Fixtures against the pages: method, address, `q` words, `queryVersion`, the encoded facet, `locale`, the members `urn`, `facetUrn`, `name`, the
  sample rows and the 429 text. The table of finders says what the brief says: none but `adTargetingFacet` for job functions, seniorities and firm
  sizes, `typeahead` only for places, "N/A" for audiences. The page names no success status; 200 is the research document's. The 7 fixtures still have the
  checksums of `Fixtures first:`.
- The table of facets: every name and URN form against the facet page. Places take only `urn:li:geo:<n>`; the recent changes confirm the 400 for the
  older forms since 31 August 2026. Targets, places and excluded places all go through the same check.
- `targetingCriteria`: one `or` group per facet, `exclude` left out when empty, places required, a radius refused in both lists, ages by overlap with
  the four ranges, reversed and out-of-range limits refused, an unknown gender refused instead of reaching all, age and gender refused for the three
  protected categories.
- `locales.json`: LinkedIn's 25 locales, none missing and none extra, with the special cases of question 11.
- `findTargets`: the filter runs before the cut to 100; an unreadable row makes the answer class `unknown`; what was typed goes into the address only
  percent-encoded and cannot add a parameter or be read as an account by `accountOf`; no part of an answer is quoted in an `unreadable` error.
- Tests: six faults put into `targeting.ts` one at a time (excluded places unchecked, ages by first year only, no cut to 100, `credit` not protected,
  `query` sent for every facet, no default language) each made tests fail. The file was put back; `git diff` shows no change in the package.
- The harness, `wire.ts` and the fixtures of earlier steps are unchanged. `WIRE_NOTES.findTargets` says what is not confirmed.
- `TADLS07.verify.json` agrees with the log of the full run (exit 0, 1545 s).

## For later steps (no fault of this step)

- A firm size that is none of LinkedIn's nine, such as `(3,7)`, passes the brief's pattern. That LinkedIn refuses it is expected, not documented.
- `en-GB`, `pt-PT` and other regions throw. Whoever fills `WireTargeting.languages` must send the language alone, or handle the `TypeError`.
- Age limits are widened to LinkedIn's ranges (20 to 30 reaches 18 to 34), as the brief asks. TADLS07b should say so in `WIRE_NOTES.createAdGroup`.
- Still owed, from the builder's report: `Fable owed: TADLS07: second look at targeting (who is reached with a customer's money)`.

## Commands

- `tadl-checks.mjs` `fixtures findTargets`, `notes findTargets`, `scope`, `contract`: ok.
- `tadl-checks.mjs tests conformance.test.ts targeting.test.ts`: 632 passed, `KAD14 7 of 28`.
- `node tools/checks/no-crm-code.mjs`: ok, 1363 files.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the track's contract says for reviewers.
