STATUS: DONE

# TADLS10 · Figures

Verify: exit 0 in 1549 s (1447 test files, 51946 tests)

Fixtures first: written from the vendor's pages by 08:44:39 UTC on 22 December 2026, before `src/figures.ts` or any change in `src`. The sums were taken then and still match.

```
5974aa640016fc38e1346011dca0dd5d339a186a50909ce6636ed87a496e317b  packages/ads-wire-linkedin/test/fixtures/readFigures/answer-empty.json
c07f7ee9878dbd736dc2e7f1ebe4e03eda21be0a0c812aada810d6faabf14727  packages/ads-wire-linkedin/test/fixtures/readFigures/answer-number.json
ff9f033746345ed0c3c5df9c3b980c7260e276159ecb9ba3d2cfa26012bcc232  packages/ads-wire-linkedin/test/fixtures/readFigures/answer.json
5752957b84821dfbdf59b01fdebb7d2472436afc2ff7dd1c5cbca67409455871  packages/ads-wire-linkedin/test/fixtures/readFigures/build-ad-group.json
12e70b7d1be5196aca9f2ca371ef90adffceafa4699d2df7672db3e8d8927c6e  packages/ads-wire-linkedin/test/fixtures/readFigures/build-ad.json
c7a7e412cb8f54499439de423a69244b764fcc5b26e400a9b2e023bb0e25d8a9  packages/ads-wire-linkedin/test/fixtures/readFigures/build-campaign.json
5b1446d93da9f52f6af3c7ce7b33ccde974ca841b8f60e5eb4b5db92aa1e1350  packages/ads-wire-linkedin/test/fixtures/readFigures/build.json
080a0307a8bb59bbce39c9127b19080a3c99f3e274b7c61cdcd3624b21326c5c  packages/ads-wire-linkedin/test/fixtures/readFigures/error-no-cost.json
095583343bb8d93a36bdeac84ce77dc0eae3b99794c73e607ac4750b0bb3d6a0  packages/ads-wire-linkedin/test/fixtures/readFigures/error-too-early.json
43d594f80479ac620cd473e0735045d396d18c326219e20e493e10443f8cd2a4  packages/ads-wire-linkedin/test/fixtures/readFigures/error.json
```

Fixtures changed: none.

Rule 14: no new search (contract, section 2: the track's one search was TADLS01). Nothing copied, no package added.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures readFigures`: `tadl fixtures ok`; `notes readFigures`: `tadl notes ok`
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts figures.test.ts`: `KAD14 17 of 28`, `1159 tests passed`, `tadl tests ok`. In `test/figures.test.ts`:
  - The cursor is walked at every level from 20 December 2027 to 5 January 2029, over 29 February 2028 and two ends of a year. The days are read back from the addresses; each comes exactly once. The answers
    have no rows, so the next cursor is shown to come from the input alone.
  - 14,999 rows are all read; 15,000 and 15,001 are class `unknown`, code `truncated`.
  - Amounts with zero, two and three decimals, as text and as JSON numbers; 2,000 generated costs are never read lower than they are, nor a whole minor unit higher.
  - Twelve deliberate faults in `figures.ts` (a boundary, a rounding or a check removed) were tried. Eleven were caught at once. The twelfth, no comparison of the years of start and end, was not: its test row was
    corrected, and it is caught now. The file was put back before the full run.
- `scope`: `tadl scope ok`; `contract`: `tadl contract ok`; `Fixtures first:` is above
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0. They ran before that one test row was corrected; the full run covers the final code.
- `node autobuild/steps/tadl-checks.mjs save TADLS10`: the `Verify:` line above, then `tadl save ok`. Of the whole repository 51900 tests passed and 46 were skipped, none of them in this package.
  `verified TADLS10`: `tadl verified ok`.

Pages opened: (22 December 2026, `?view=li-lms-2026-11`) integrations/ads-reporting/ads-reporting, integrations/ads-reporting/ads-reporting-schema, error-responses (all under https://learn.microsoft.com/en-us/linkedin/marketing/).

## For the reviewer and later steps

- Not confirmed by any page, and marked so in the fixtures: amounts as JSON numbers (the samples have text), the body around the error words of this endpoint (the page names only status and word), and the path in
  a `DATE_TOO_EARLY`. Nothing was tried against LinkedIn.
- LinkedIn's page keeps performance data for ten years, but speaks of a "6-month daily retention period". The note says 6 months for daily figures, as the brief does.
- For the server that reads the figures: an empty answer is `ok` with no items and does not prove a cost of 0. The figure of today is not final. Costs are rounded up for each row, so the sum of the ads can be a
  little above the cost of the account.
- `null` in a metric counts as missing, so it is 0; `null` as the cost is an error.

Deviations:

- Two rows for the same object and day make the answer `unreadable`, and so does a row at the level `account` that names another account. The brief does not ask for either. Figures are kept by day and object
  (design, table `ads_figures`), so one of two rows would replace the other and its cost be lost. In `docs/DECISIONS.md`.
- An amount with an exponent (`0E-10`) is read, by moving its digits. Refusing it would make a whole answer unreadable because of a cost of 0. In `docs/DECISIONS.md`.
- Small change in a file of an earlier step: `src/amounts.ts` has `minorDown` beside `minorUp`, and its inner function takes a word instead of true or false. `minorExact` and `minorUp` give the same results as before; their tests are unchanged.
- The step has about 920 changed lines, over the contract's guide of about 770: ten fixtures (400 lines), 309 lines of tests, 180 lines in `figures.ts`.

Skipped: none. Nothing was sent to LinkedIn's API.
