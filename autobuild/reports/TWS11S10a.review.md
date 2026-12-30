VERDICT: PASS

# TWS11S10a, independent review

Passed after the repairs below. **The whole run (`pnpm verify`) and the build gate were still to come when this was written**; the session runs them and adds the result. I ran only what stands under "Runs".

The reading after the repairs is the first one, value by value: 84 of 121 right (69.4 %), 28 missing, 12 of 96 given wrong (12.5 %). Both targets are missed, which is a result and no fault of this step. No `expected.json` was changed, so `docs/KPI_LOG.md` and `autobuild/kpi.json` keep the first reading alone.

## Problems found, and what was changed

| # | how serious | problem | change |
|---|---|---|---|
| 1 | serious | With the feature off, the test stayed green and wrote "0 of 121 right": a broken measure looked like a bad reading. An error while the finds are joined would have looked the same. | `packages/server/test/knowledge/kws16.test.ts`: a reading whose finish reports no finds fails its case |
| 2 | serious | When the test's own server failed on a picture or a page, the test stayed green and the values counted as missing (76 or 81 right instead of 84). | same file: what the server could not answer fails that site's case |
| 3 | medium | A run that broke outside its cases still gave a value. | `tools/kpi/knowledge/kws16.mjs` uses `measureSuite`, as KWS14 does; new case in `tools/kpi/test/kws16.test.ts`. The expected message of one case there changed with it ("5 cases, 1 failed"); it still has to throw. |
| 4 | small | `070-123 45 67`, the example in the form of site 01, is outside the ranges kept for fiction. | number changed in `kws16/01-vrangsele-tak/kontakt.html.txt`; new case: every number of the sites is in such a range |
| 5 | small | A field left out of a holdout's `expected.json` would have counted as asked. | "is whole" checks all seven fields of every site |

A new case also shows that the counts of an earlier run are never taken; the code was right there.

## Checked, no change needed

- **Expected values.** I read all 20 sites and wrote down my own answers before opening any `expected.json` or the report. They agree on all 140 values. Two conventions a person could argue about: a day a site does not name counts as closed (12, 15), and so does "emergencies only" (18).
- **Site 02, address:** stays. "plan 2, Kvarnhjulsgatan 27 B" is half of the page's first line. It is the mildest of the wrong values; accepting it would give 85 of 121 right and 11 of 96 wrong, and no target would be met.
- **Sites 03 and 15, main colour:** green and blue are right; gold and yellow are the colours of the buttons.
- **SVG and GIF logos** (03, 04, 14) are rightly expected: the site shows them.
- **Fairness:** varied and untidy, shorter than real sites, with more that misleads than in life. For the holdout (S11a): a page that is not UTF-8, details only in microdata, text built by a script. It may need more ranges in the list `FICTION` of the test.
- **Telephone numbers:** all others are in ranges kept for fiction, by Wikipedia's list, which names the regulators. Their own pages did not confirm it: Ofcom refused, ACMA did not answer, the PTS number plan does not list them. `libphonenumber-js` calls every expected number valid but the Irish one, so no other phone is missing because it is invented.
- **Company and VAT numbers:** check digits are right. The two UK VAT numbers (14, 16) are in a form that has been given out and could belong to somebody; the common file allows made-up ones. Names were not searched for, so as to send nothing outside. All hosts are under the allowed names.
- **Copied code:** none found, so no row in `THIRD_PARTY.md` is owed.
- **The counting:** right, missing, wrong, wrong where null was expected, wrong not also missing and `mustNot` all held against cases of my own, the hours included (seven days, closed days, two spans a day).
- **`kws16.mjs`:** fewer sites than folders, no counts file, no test report and a folder without `expected.json` each throw. A temporary holdout folder was counted by itself and left the measure at 69.4; it is removed.
- **The real path:** leaving out `knowledge.extract` loses nothing. Only the end of the crawl, the pictures job and a person write the profile. This is from the callers of `saveProfile`; the extraction was not run.
- **Frozen contract files:** none changed. **Product code:** none changed.

## Planted faults

15, all taken out.

- Red without any repair (6): wrong also counted as missing; colour range 25; another name than the first compared; a wrong value where null was expected not counted; fewer sites accepted; the wrong share ignored.
- Green at first, red since the repairs (3): picture maker throws; contact pages answered 404; feature not granted.
- Planted after the repairs, all red (5): a Swedish and an American number outside the ranges, which only the new case sees; a field left out, a run broken outside its cases, the counts file of an earlier run, which cases that were there already see too.
- Holdout counted in the measure (1): green while there is no holdout; with one, the measure throws.

## Runs, after the last change

- `pnpm test tools/kpi/test/kws16.test.ts tools/kpi/test/knowledge.test.ts packages/server/test/knowledge/kws16`: 4 files, 95 passed, 21.5 s
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The measure through `measure()`, without recording: 69.4

Read: the 20 sites, `serve.ts`, `count.ts` and their tests, `kws16.mjs`, `knowledge.mjs`, `suite.mjs`, `kws14.mjs`, `crawl-job.ts`, `jobs.ts`, most of `brand.ts`, `fields.ts`, the head of `brand-pictures.ts`, `packages/egress/src/testing.ts`. No other reader, no reader test, no earlier report.

## What S10b should look at first

From the sites and the reading only, not from the readers' code.

1. **Somebody else's details**, 7 of the 12 wrong values: supplier (04, 07), accountant (15), second office (06, address and phone), emergency dentist (02), vet on call (18). The words beside them say so. 07 and 15 give no address of their own as text.
2. **Hours**, 8 of 16 missing, none wrong: several days on one line (05), "Måndag stängt" first (08), "Open daily ... Closed Tuesdays" (11), "Thursday through Sunday" (13), "Monday to Saturday" after a label (15), "emergencies only" (18), "Mon & Tue we sleep" (19), Arabic words and digits (20).
3. **Phone**, 5 missing (04, 11, 15, 17, 19): all plain text without a link.
4. **Name**, 5 missing (04, 06, 07, 16, 19): neither JSON-LD nor `og:site_name`; the name stands in the title, the logo's alt text or the page's text.
5. **Mail:** the address for invoices instead of info@ (06), a lawyer's own address (12), "name (at) host" not read (04, 19).
6. **Colour:** the footer's brown instead of orange (20), the button's yellow instead of blue (15), none on 01 and 09.
7. **Rest:** addresses with an Eircode (18) and "Shop 3 / 212" (19); logos in SVG and GIF (03, 04, 14) and the PNG of 07.

## Added by the session after the review

The whole run that was still to come when this was written: exit 0 in 5,051 s on c07c6c8573 (174,376 tests), after one that was red in a test outside the track (TWS11-S10a-1). The build gate passed. The text above is the reviewer's, unchanged.
