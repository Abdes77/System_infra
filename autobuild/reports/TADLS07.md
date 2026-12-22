STATUS: DONE

# TADLS07 · Targeting and `findTargets`

Verify: exit 0 in 1545 s (1421 test files, 51116 tests)

Fable owed: TADLS07: second look at targeting (who is reached with a customer's money)

Rule 14: no new search. Used the row "Table from languages to locales" of `## What this package reuses`: an own table (`src/vendor/locales.json`) from
LinkedIn's list, because `Intl.Locale(…).maximize()` differs for Arabic, Indonesian, Filipino and `nb`. Nothing copied, no package added.

Fixtures first: the 7 fixtures were written from the vendor's pages (opened on 22 December 2026) before `src/targeting.ts`; unchanged since.
No fixture of an earlier step was changed.

```
cbb32bbeb75cabacd7b04397464e768c70a3a785ef7f71fce7c04005f55eab2f  packages/ads-wire-linkedin/test/fixtures/findTargets/answer-filtered.json
c60e697fda0e5059acdc6e07daf051cfbc39392298ddfb92a0237cc214a223bc  packages/ads-wire-linkedin/test/fixtures/findTargets/answer.json
6e8c5ae79d9bf23fde6ac5f54544971fced46a6799d9986eefd1debed77d9381  packages/ads-wire-linkedin/test/fixtures/findTargets/build-audience.json
625f2494ea1d4e31d328873e3c2e5eba05cc57f9eb9c9a42f5a28555fe070c21  packages/ads-wire-linkedin/test/fixtures/findTargets/build-facet-query.json
07da9efa645d6eba10791701bb25f90aecd65a947af9782d2a36f234b66d3e20  packages/ads-wire-linkedin/test/fixtures/findTargets/build-facet.json
e62870545f1002c3bb36dfad214ca9322a3e324f3af67ccb237ce26c984d94a3  packages/ads-wire-linkedin/test/fixtures/findTargets/build-typeahead.json
17e5d9a7c1cabc08cfd32deb2d001264352e63f4f6d0ec461e8a2448ea2fb1d7  packages/ads-wire-linkedin/test/fixtures/findTargets/error.json
```

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures findTargets`: `tadl fixtures ok`; `notes findTargets`: `tadl notes ok`
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts targeting.test.ts`: `KAD14 7 of 28`, `632 tests passed`, `tadl tests ok`.
  In `test/targeting.test.ts`: the three `createAdGroup` build fixtures give exactly their `targetingCriteria` (and `locale`); every target facet has
  its right URN and refuses the URN of every other facet, a bare number, a text and other spellings; `locations` refuses country group, country,
  state and region (also a radius), alone, beside a right place and among the excluded places; job functions, seniorities and firm sizes never send `query`
- `scope`: `tadl scope ok`; `contract`: `tadl contract ok`; `node tools/checks/no-crm-code.mjs`: `no-crm-code ok: 1363 files`
- this report has `Fixtures first:`, `Fable owed:` and `Rule 14:`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0
- `node autobuild/steps/tadl-checks.mjs save TADLS07`: the `Verify:` line above, `tadl save ok`

Vendor pages opened: ad targeting, facet URNs, targeting criteria, language codes, error handling (all with `?view=li-lms-2026-11`).

## For the reviewer and later steps

- `targetingCriteria(targeting, categories)` and `localeOf(language)` are in `src/targeting.ts`. `localeOf(undefined)` is English, so TADLS07b can call
  `localeOf(targeting.languages[0])`.
- Ages are widened to LinkedIn's ranges, as the brief says: 20 to 30 reaches 18 to 34. TADLS07b may want to say so in `WIRE_NOTES.createAdGroup`.
- A firm size is checked by the brief's pattern `(<n>,<n>)`, not against LinkedIn's nine ranges: `(3,7)` passes here and is left to LinkedIn to refuse.
- The same place among the places and the excluded places is sent as given; by LinkedIn's rules it then reaches nobody there.
- `findTargets` gives the URN as LinkedIn gave it, unchecked against the facet; one of another form is refused when the ad group is built.
- A language with a region is in the table only with LinkedIn's own region: `en-GB` or `pt-PT` throws (line in `docs/DECISIONS.md`). Whoever fills
  `WireTargeting.languages` must send `en`, not `en-GB`.
- `build-audience.json` is `confirmed: false`: LinkedIn documents no finder for audiences. `WIRE_NOTES.findTargets` is `confirmed: false` too.

Deviations:

- Size: about 810 new or changed lines, a little over the contract's "about 770": 215 code, 61 table, 347 tests, 165 fixtures, the rest wiring and notes.
- One fixture more than the brief lists (`build-audience.json`, the unconfirmed request).
- While `save` ran, a waiting shell command of mine ran beside it (it only slept); no second test, server or browser ran.

Skipped: none. Nothing was sent to LinkedIn's API.
