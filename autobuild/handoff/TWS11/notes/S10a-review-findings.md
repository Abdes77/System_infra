# TWS11S10a, independent review: PASS after repairs

Reading after the repairs: the same as the first, value by value. 84 of 121 right (69.4 %), 28 missing, 12 of 96 given wrong (12.5 %).
No `expected.json` changed, so no second row in `docs/KPI_LOG.md` and `autobuild/kpi.json` is untouched. The measure was run again without recording.

## 1. The sites, read as a person

All 20 were read and my own answers written down before any `expected.json` or the report was opened. They agree with all 140 expected values. Two conventions I share but a person could argue about: a day a site does not name counts as closed (12, 15), and "emergencies only" counts as closed (18).

- **02, address:** stays. The page gives a house and floor line, then the street. Both accepted forms are true to it; "plan 2, Kvarnhjulsgatan 27 B" is half of the first line. It is the mildest of the wrong values. 06 and 17 accept the floor with the street, so a person could accept it here too, but that change would be made only because of the reading. With it the reading would be 85 of 121 (70.2 %) and 11 wrong of 96 (11.5 %): no target changes.
- **03, colour:** green #24493a is right (header, footer, headings, theme-color). Gold is only the button and footer links.
- **15, colour:** blue #0b5fa5 is right (header, banner, contact section, links). Yellow is only the button.
- 08, 02, 09 and 14 also name a legal name that differs from the trading name and is not an accepted form. No reading gives one. Left.
- Logos in SVG and GIF (03, 04, 14) stay expected: the site shows them, as the brief asks.

## 2. Are the sites fair?

Varied in build and trade as the brief lists. Shorter than real sites, but not easier: every site has something that misleads, which is denser than in life. Not covered, for the holdout (S11a): a page that is not UTF-8, details only in microdata, text built by a script, a map in an iframe.

Nothing found copied. Class names and palette values imitate known site builders; the framework and reset sheets are own short texts.

**Telephone numbers.** One was outside the ranges: `070-123 45 67`, the example in the form of 01. Repaired. All others are inside:
- Sweden 08-465 004, 031-390 06, 040-628 04, 0980-319 2, 070-174 06; UK 020 7946 0, 0117 496 0, 0191 498 0, 07700 900; 555 01xx and 800-555-0199; Ireland 020 91; Australia (02) 5550 and 0491 570 156.
- How sure: looked up in Wikipedia's list, which names PTS, Ofcom, ComReg and ACMA. The regulators' own pages did not help: Ofcom answered 403, ACMA not at all, and the PTS number plan (PDF) does not list them.
- `libphonenumber-js` calls every expected number valid but the Irish one, as the common file says. So the missing numbers of 04, 11, 15, 17 and 19 are not missing because the number is invented.

**Company and VAT numbers.** Check digits are right. The Swedish (5599..), UK company (99......) and Australian numbers lie, as far as I know, beyond what has been given out. The two UK VAT numbers (GB 997 4206 74, GB 998 1423 75) are in a form that has been given out, so they could belong to somebody; the common file allows made-up ones. Names were not searched for, so as to send nothing outside. Hosts are all under the allowed names.

## 3. Counting

Own cases, all as they should be: Arabic names, curly apostrophe, two spans against one, spans in another order, all closed, the right hours on the wrong day, address without a street, city inside the street, 00 for +, colour off by 24 and 25, logo turned, nothing asked. Each site's expectation given back is all right; each `mustNot` value that can be compared is wrong, with its reason. No repair needed.

## 4. Repairs

| # | weight | found | repaired |
|---|---|---|---|
| 1 | serious | With the feature off, or an error while the finds are joined, the test stayed green and wrote "0 of 121 right": a broken measure looked like a bad reading. | `kws16.test.ts`: a reading whose finish says nothing of finds fails its case |
| 2 | serious | When the test's own server failed on a picture or page, the test stayed green and the values counted as missing (76 or 81 right instead of 84). | what the server could not answer fails that site's case |
| 3 | medium | A run that broke outside its cases still gave a value. | `kws16.mjs` uses `measureSuite`, as KWS14 does; two new cases in `tools/kpi/test/kws16.test.ts`. The expected message of one case changed with it ("5 cases, 1 failed"); it still has to throw. |
| 4 | small | the telephone number of 01 | number changed; new case: every number of the sites is in a range kept for fiction |
| 5 | small | a field left out of a holdout's `expected.json` would have counted as asked | "is whole" checks all seven fields of every site |

`kws16.mjs` otherwise held: fewer sites than folders, no counts file, no report and a folder without `expected.json` all throw. The counts file is new for each run, so an old one is never read (new case). A holdout folder made for the test stood beside the measure and left it at 69.4; it is removed.

## 5. The real path

Calling the handlers directly loses nothing. The profile is written by three places only: the end of `knowledge.crawl` (`saveFinds`), `knowledge.pictures` (the logo) and a person. `knowledge.extract` writes facts, never the profile. This is from the callers of `saveProfile`; extract was not run.

## 6. Planted faults (all taken out)

Red from the start: wrong also counted as missing; colour range 25; another name than the first compared; a wrong value where null was expected not counted; fewer sites accepted; the wrong share ignored.
Green at first, red after the repairs: picture maker throws; contact pages answered 404; feature not granted.
Red in the new cases: a number outside the ranges (Swedish, American); a field left out; run broken outside its cases; counts file of an earlier run.
Holdout counted in the measure: green while there is no holdout, the measure throws as soon as there is one.

## Runs after the last change

- `pnpm test tools/kpi/test/kws16.test.ts tools/kpi/test/knowledge.test.ts packages/server/test/knowledge/kws16`: 4 files, 95 passed, 21.5 s
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- No full verify (the session's). No process left.

Read: the 20 sites, `serve.ts`, `count.ts`, both tests, `kws16.mjs`, `knowledge.mjs`, `suite.mjs`, `kws14.mjs`, `crawl-job.ts`, `jobs.ts`, most of `brand.ts`, `fields.ts`, the head of `brand-pictures.ts`, `testing.ts` of egress. No reader, reader test or earlier report.

## For the session: in `autobuild/reports/TWS11S10a.md`

- 95 passed instead of 92; the number ranges were looked up (section 2).
- The brief's "Do not change" is kept: no product code.

## What S10b should look at first (from the sites only)

1. **Somebody else's details (7 of the 12 wrong values).** Several addresses or numbers stand on a site and the wrong one is taken: the supplier (04, 07), the accountant (15), the second office (06: address and phone), the emergency dentist (02), the vet on call (18). The words beside them say so: "Vi köper våra pumpar av", "Our accountant", "huvudkontor", "Kvällar och helger", "out of hours". On 07 and 15 the site has no address of its own.
2. **Mail:** the address for invoices instead of info@ (06); a lawyer's own address where there is no general one (12).
3. **Hours: 8 of 16 missing, none wrong.** 05 "Mån-tors 10-19 · Fre 9-18 · Lör 10-15" on one line; 08 "Måndag stängt"; 11 "Open daily 6am-2pm / Closed Tuesdays"; 13 "Thursday through Sunday, 10am to 5pm"; 15 "Monday to Saturday, 8am to 6pm" after a label; 18 "Sundays and bank holidays: emergencies only"; 19 "Mon & Tue we sleep"; 20 in Arabic with Arabic digits.
4. **Phone: 5 missing** (04, 11, 15, 17, 19), all plain text without a link; 11 is written with dots, 19 as "Ph (02)".
5. **Name: 5 missing** (04, 06, 07, 16, 19). None of these has JSON-LD or `og:site_name`; the name stands in the title, the logo's alt text or the footer.
6. **Colour:** the footer's brown instead of the orange of headings and buttons (20); the button's yellow instead of the blue of header and sections (15); none on 01, whose sheet writes `var( --name )` with blanks inside (02 and 13 use variables without blanks and were read), or as `rgb(234 88 12/var(...))` (09).
7. **Rest:** "name (at) host" (04, 19); an Irish address with an Eircode (18) and "Shop 3 / 212" (19); logos in SVG and GIF (03, 04, 14) and the PNG of 07.
