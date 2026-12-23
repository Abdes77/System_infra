STATUS: DONE

# TADLS03b · Fixtures of the two creates

Verify: exit 0 in 1173 s (1412 test files, 50610 tests)

Ten fixtures, written from LinkedIn's pages: `createCampaign` (build, answer, error) and `createAdGroup` (three builds,
answer, three errors). No code was written. `build` and `parse` are not compared yet, because `wire` has neither operation.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures createCampaign createAdGroup`: `tadl fixtures ok`
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts`: `KAD14 0 of 28`, `126 tests passed`, `tadl tests ok`
  (116 before, one more per new file)
- `node autobuild/steps/tadl-checks.mjs scope`: `tadl scope ok`; `contract`: `tadl contract ok`; `Not confirmed:` below
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (0.8 s, 3.7 s, 66.0 s)
- `node autobuild/steps/tadl-checks.mjs save TADLS03b`: `tadl save ok`, the line at the top; one run, nothing changed after it

Not confirmed:

- `createCampaign/answer.json` (`confirmed: false`): status 201 and the header `x-restli-id`. The groups page names neither.
- `createCampaign/error.json` (`confirmed: false`): the path `/CampaignGroup/runSchedule/start`. The page shows this error for
  `/Campaign/runSchedule/start` only, and no path of a group anywhere.
- `createAdGroup/answer.json`: 201 and the header are on the page; the value's form is not ("the ID"). The fixtures use a bare
  number, so a URN in the header needs its own test in TADLS07b.
- `createAdGroup/error.json` and `error-draft-group.json`: status, code and sentence are the page's, but it shows no whole
  body with these codes. Both leave out `errorDetails` (the page: "may be absent") and `serviceErrorCode`.
- **A start of `ctx.now` may be refused.** The spec sends the later of `startDay` and `ctx.now`, and `build-visits.json` does
  so. The request arrives a moment later, and `DATE_TOO_EARLY` says "must be no earlier than {date}"; the page's sample has
  what looks like the server's clock as `minValue`. No page names a tolerance. `createCampaign/error.json` shows this case. A
  refusal creates nothing, but every campaign that starts today would fail, so the live check must try it.

Pages opened: (all with `?view=li-lms-2026-11`, 22 December 2026, each answered 200) `create-and-manage-campaign-groups`,
`create-and-manage-campaigns`, `ad-budget-pricing-type-combinations`, `ads-targeting`, `targeting-criteria-facet-urns`,
`targeting-criteria`, `marketing/error-responses`, `shared/api-guide/concepts/error-handling`, `recent-changes`,
`supported-currencies`, `language-codes`, `campaign-formats`, `campaign-objectives` (the last two searched for `STANDARD_UPDATE` only).

## What TADLS07 and TADLS07b need to know

- Order that is compared: `include.and` is `locations`, `interfaceLocales`, `ageRanges`, `genders`, then the target facets.
  Two targets of one facet share one `or`. `exclude` is absent without excluded places.
- `build-visits.json`: the languages are `es`, `en`, so `locale` is `ES`/`es` and not the default. Its start is `ctx.now`.
- `build-yen.json`: no language gives `en_US`; amounts are `"3000"` and `"0"`; category `political` gives `POLITICAL`; the bid is
  `max_conversions`.
- Not in a fixture, so for the unit tests: `MAX_LEAD`, `CAP_COST_AND_MAXIMIZE_LEADS`, and `max_clicks` without a limit for an ad group.

Fixtures first: (no operation has code in `src`)

```
1b43db478b00085b58cbe0a2cd9fc3053c785a49ca7bc49b21f65d4d849d60cf  packages/ads-wire-linkedin/test/fixtures/createAdGroup/answer.json
ce73f654b3147b537872a3003f9c21f0bcac15e734e8a9ece831b635e20a843d  packages/ads-wire-linkedin/test/fixtures/createAdGroup/build-leads.json
82cde299aad38b92b3e6bd10016728959ec037952407688844771ade67f64fbe  packages/ads-wire-linkedin/test/fixtures/createAdGroup/build-visits.json
d01e6328349d48d492ac12f4d8720a36044243dbb06366d95b47dc7e3173ff0a  packages/ads-wire-linkedin/test/fixtures/createAdGroup/build-yen.json
82cd9cfc628de610a3a9be7daac09fa986213c1c77998fb442fbabfb28fb3473  packages/ads-wire-linkedin/test/fixtures/createAdGroup/error-draft-group.json
1426eff8854da014c902db2edfa37925322773db4f26d0a40cb96bcb69e7f8e0  packages/ads-wire-linkedin/test/fixtures/createAdGroup/error-invalid.json
440f9dbb1b7d8496e9d28291faad9b83f364feacb063e79b4982afe5b934a357  packages/ads-wire-linkedin/test/fixtures/createAdGroup/error.json
1be1ca96fc9069f676cbfa94b11f0acea4a73ed0bc7598035f16748bae0c52f8  packages/ads-wire-linkedin/test/fixtures/createCampaign/answer.json
03df6597f955f5f4fb5e0ff6d2b52312fc1472545ebcf9fab1279f0e7bd02bfb  packages/ads-wire-linkedin/test/fixtures/createCampaign/build.json
d06bdeeabf334f9126b9322f2ca1c74f2075057a5c7f2996d7838e41822a12c3  packages/ads-wire-linkedin/test/fixtures/createCampaign/error.json
```

Deviations:

- Pages beyond the brief's list were opened: the error form, codes and paths stand only on `marketing/error-responses`.
- No line in `docs/DECISIONS.md` (rule 1): the brief freezes everything outside the package. The choices are listed above.
- Rule 14: no search; TADLS01 made the track's one search. Nothing was copied.

Skipped: nothing. This step has no live check; no request went to LinkedIn's API.
