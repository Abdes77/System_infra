# TWS11S10a · Twenty recorded websites, and the first reading of KWS16

## Outcome

The measure of "reading a business" (KWS16) exists, made by somebody who has not seen the readers, and its first reading is written down before anything is tuned on it.

**You may not have seen the readers, and you do not open them**: nothing under `packages/knowledge/src/profile/` but `found.ts` and `fields.ts`, nothing under `packages/knowledge/test/profile/`, no report, review or brief of TWS11S01 to S04z, S05b, S05c, S06 (whose job `knowledge.pictures` you only start), and no `TWS11-S0*` row of `autobuild/FINDINGS.md`. You may be building beside TWS11S07, in a worktree of your own (common file): its full verify and your readings do not run at the same time, the session tells you when. Do not change product code: a wrong reading is a result, not your task.

1. **Twenty websites** under `packages/server/test/knowledge/kws16/<nn>-<name>/`, written by hand as such sites are made in practice, none a copy of a real one: 9 Swedish, 10 English (4 United States, 3 United Kingdom, 1 each Canada, Ireland, Australia), 1 Arabic with `dir="rtl"`. Different trades (roofer, restaurant, dentist, hairdresser, law firm, garage, hotel, plumber, shop, gym, …) and different builds: a page builder with deep `div`s and
   lazy pictures; plain old HTML with tables; a theme with a large framework sheet; a shop; a one-page site; a site whose details are only in the footer, only on the contact page, only in JSON-LD, only in a picture (then nothing is expected). Each has 3 to 8 pages, one or two style sheets, pictures made by the test (each picture of a site has proportions of its own, so a stored one can be told apart), a robots.txt, some a sitemap. Pages and sheets are files `<name>.html.txt` and `<name>.css.txt` (common file): untidy as real ones are, with tags left open and `float: left`; the test server gives the type.
   At least 6 hold what misleads: the agency's address in the footer, a customer's phone in a review, hours of a holiday, a second branch, a staff member's mobile, a partner's logo, a cookie banner's colours, a fax number, two spellings of a name, an old phone number on one page.
2. **`expected.json`** beside each, written **before** any run: `name` (all accepted forms), `address`, `phone`, `email`, `hours`, `mainColor`, `logo`, each a value or null when the site does not show it. At least 15 of the 140 are null. For a colour: the accepted range is 24 in each channel. A second list `mustNot` names values that would be wrong in the profile, with the reason.
   Order of work, shown in the report with file times: sites, then `expected.json`, then the test. After the first run `expected.json` changes only for a mistake in the site's own text, each named in the report.
3. **`packages/server/test/knowledge/kws16.test.ts`**: each site is served by the local test server and read by the real jobs (`runKnowledgeCrawl`, `knowledge.pictures`) in a tenant with the feature on and the source confirmed; the profile comes from `readProfile`, the logo from the row `logoId` names (its proportions). The model is the scripted one and gives no facts. About 20 s for all (in the report): one test server and one set-up of the tenants for the file, a few sites at a time, every site and case kept.
4. **Counting**, a pure function with its own small test:
   - asked = the expected values that are not null; **right** = given and equal (name by `comparable` to one accepted form; address: street, postal code, city; phone: digits in international form; mail: lower case; hours: seven days; colour in its range; logo: its proportions);
   - **missing** = nothing given; **wrong** = a value given that is not the expected one, also where null was expected. A wrong value is not also missing.
   - right share = right / asked, target at least 90 %. Wrong share = wrong / all values given, target at most 2 %. Both are printed, with each miss and each wrong value by site and field. The counting is by group: `kws16/<nn>-…` is the measure; folders `kws16/holdout-<nn>-…` (none yet; TWS11S11a makes them) are counted by themselves and stand beside it in `detail`.
5. **`tools/kpi/knowledge/kws16.mjs`** exporting `id = 'KWS16'`, `target` and `measure`, as `tools/kpi/knowledge.mjs` finds it by the file's name. `measure()` answers `{ value, pass, detail }`: `value` is a number (the right share in per cent; anything else counts as no reading, exit 1), `pass` whether both targets are met, `detail` one line with both shares and the holdout's.
   `measureSuite` only counts failed cases, which KWS16 does not have: run the test file through `runSuite` of `tools/kpi/suite.mjs` and let the test write its counts as JSON to a file whose path the measure gives it (an environment variable); no such file, or fewer sites than there are folders: throw. The test itself fails only when the measuring breaks, not for a missed target: that is the command's `--gate`.
6. **The first reading**: `KWS_STEP=TWS11S10a node tools/kpi/knowledge.mjs --only KWS16` once, which writes `autobuild/kpi.json` and a row of `docs/KPI_LOG.md` (without `KWS_STEP` it would stand under TWS5S11), and as a table in your report. It stands there whatever it is.

## Read

- `autobuild/steps/TWS11-common.md`; `tools/kpi/knowledge.mjs`, `tools/kpi/suite.mjs`, `tools/kpi/knowledge/kws14.mjs`; `packages/server/test/knowledge/{site,support}.ts`; `packages/server/src/knowledge/profile.ts` (`readProfile`, `readImages`); `packages/knowledge/src/profile/fields.ts`

## Owns

- the folder `kws16/`, `kws16.test.ts`, `kws16.mjs`, the reading

## Do not change

- Product code, other tests, limits. `tools/accept/suites.json` gets no suite: the reading runs in `pnpm verify` and by its command.

## Done when

- the `Verify:` line of the common file stands in the report, alone at the start of its line
- `node tools/kpi/knowledge.mjs --only KWS16` prints a value that is not null, and `autobuild/kpi.json` holds it
- 20 folders, each with `expected.json`; a case of the counting for right, missing, wrong, wrong where null was expected
- a case in `kws16.test.ts` reads every address and mail host of the folder: each is under `example.com`, `example.net`, `example.org` or `.example`, or one of the networks of `sameAs` links or `schema.org`

## For the reviewer

Read ten sites as a person would and compare with `expected.json`. Are they as varied and as untidy as real ones, or made easy? Is any phone, company number or name a real one's?

## Out of scope

- The holdout (S11a). Making the reading better, KWS19 (both S10b).
