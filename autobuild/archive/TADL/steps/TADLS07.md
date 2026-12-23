# TADLS07 · Targeting and `findTargets`

## Outcome

A plan's places, people and languages become LinkedIn's targeting, exactly or not at all, and the wire finds the
places and groups LinkedIn knows. TADLS07b puts the targeting into the request that creates a LinkedIn campaign.

## Read

- autobuild/steps/TADL-contract.md
- autobuild/SPEC.md: Q41.1014 (lines 218 to 224), Q41.1018 (266 to 275)
- docs/research/advertising-wire-linkedin.md: `findTargets`, `createAdGroup`, `## Settled questions` (the table of facet
  URNs, the locales), `## What this package reuses`
- packages/ads-wire-linkedin/src: `restli.ts`, `request.ts`, `errors.ts`, `ids.ts`, `accounts.ts` (the pattern);
  `wire.ts` lines 132 to 150; test/fixtures/createAdGroup/

## Owns

- packages/ads-wire-linkedin/src/targeting.ts, src/vendor/locales.json; additions to `adapter.ts`, `notes.ts`
- packages/ads-wire-linkedin/test/fixtures/findTargets/, test/targeting.test.ts

## Do not change

- `src/wire.ts` (the contract; a mistake in it is a BLOCKED report), files of earlier steps beyond adding
  lines or a small additive change you name in the report, and everything outside contract section 2.
- `test/conformance.test.ts`, `test/fixtures.ts` and `test/operations.ts`: the harness that judges this step.
- The fixtures of TADLS03 and TADLS03b, unless the vendor's page proves one wrong (`Fixtures changed:`).

## Interfaces

Fixtures first for `findTargets` (contract, section 5): `build-typeahead.json`, `build-facet.json`,
`build-facet-query.json` (seniority with a query), an answer, `answer-filtered.json` (the same input, three names, one kept),
an error.

Review: open the vendor page named in each fixture and compare method, address, field names, enum words and success
status; list the pages opened in the review report under `Pages opened:`.

This step is money or secret safety. Its review is by an agent that did not see the work, on `opus` at
`high` where a Fable review would stand (`autobuild/CHAIN.md`, "Fable reviews wait for the owner").
Your report has the line `Fable owed: TADLS07: second look at targeting (who is reached with a customer's money)`; the
track session copies it to `autobuild/FABLE_OWED.md`.

Rule 14: no new search. Use the row for languages and locales of the table `## What this package reuses` in the
research document, and name it under `Rule 14:` in your report.

- `src/targeting.ts` exports one function from `WireTargeting` and `WireCategory[]` to the value of
  `targetingCriteria`, and `localeOf(language)` for the field `locale` (TADLS07b).
- Targeting (Q41.1018): `include.and` has one `or` group per facet (`locations`; `interfaceLocales`, always,
  `en_US` when no language is given; `ageRanges`; `genders`; one per target facet); `exclude.or` holds the
  excluded places, and is left out when there are none. No place, or a place of kind `radius` (also among the
  excluded), throws. A target id that is not a URN of its own facet throws. Ages become the smallest set of
  18 to 24, 25 to 34, 35 to 54, 55 and over that covers the limits; both null sends none; limits that cover no
  range (above the input's own maximum, minimum above maximum) throw. With `housing`, `employment` or `credit`
  an age or gender limit throws. A language that is not in `src/vendor/locales.json` throws.
- **One table of facets** (name, URN pattern) from the research document checks targets, places **and** excluded
  places, for example `urn:li:function:<n>` for job functions and `urn:li:staffCountRange:(<n>,<n>)` for firm size
  (question 4). A place is **only** `urn:li:geo:<n>`: LinkedIn's facet page still lists `countryGroup`, `country`,
  `state` and `region`, but creating with them is a 400 since 31 August 2026, so each of them is a `TypeError`. Ages
  have no blank after the comma, the last range is `urn:li:ageRange:(55,2147483647)`. A URN of another facet, a bare
  number or a text throws.
- **Locales**: `src/vendor/locales.json` maps BCP 47 to LinkedIn's 25 locales by question 11, with its special cases
  (`id` is `in_ID`; `no`, `nb`, `nn` are `no_NO`; `fil`, `tl` are `tl_PH`; `ar` is `ar_AE`; `zh-Hant` is `zh_TW`). A
  facet value is `urn:li:locale:en_US`; the field `locale` is `{ country, language }`.
- `findTargets`: `GET /rest/adTargetingEntities`, `queryVersion=QUERY_USES_URNS`, the encoded facet URN,
  `locale=(language:en,country:US)`. Departs from Q41.1014 (question 18): `jobFunctions`, `seniorities` and
  `staffCountRanges` have no typeahead at LinkedIn, so they **always** use `q=adTargetingFacet` without `query`, and
  `parse` keeps the names that hold the trimmed query, without regard to case, **before** it cuts to 100 rows. The
  others: `q=typeahead` with `query` when the trimmed query is not empty, else `q=adTargetingFacet`. Facets:
  `locations`, `interests`, `industries`, `jobFunctions`, `seniorities`, `staffCountRanges`,
  `audienceMatchingSegments`. The id is the URN as given; at most 100 rows. `country` is not sent; `WIRE_NOTES` says
  so. No finder is documented for `audienceMatchingSegments`, nor for `locations` with an empty query: the request is
  built as above, LinkedIn's refusal is an error, `WIRE_NOTES.findTargets` says so with `confirmed: false`.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures findTargets` and `notes findTargets` pass
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts targeting.test.ts` passes; the targeting of the
  `createAdGroup` fixtures comes out as they say; every facet has a right and a wrong URN in a table, `locations` all
  four refused forms, also among the excluded places; the three facets without typeahead never send `query`
- `node autobuild/steps/tadl-checks.mjs scope` and `contract` pass; `node tools/checks/no-crm-code.mjs` passes
- the report has `Fixtures first:`, `Fable owed:` and `Rule 14:`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- **builder only**, last: `node autobuild/steps/tadl-checks.mjs save TADLS07` (the full `pnpm verify`) ends with exit 0
  and your report has its line `Verify: exit 0 in <s> s` (contract, section 1). A reviewer does not run it, also after
  a change: it runs the step's own checks and the three `--only` phases, and names what it changed under
  `Changed after the full run:`

## Out of scope

- The two creates and the bids (TADLS07b); places by radius (LinkedIn has none).
