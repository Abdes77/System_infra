# TADFS03d: review

No wrong value was found in the 75 fixtures. Three files had a wrong or incomplete statement of proof; all are corrected.

## Found and changed

1. Low: `setBudget/build-jpy` and `setBudget/build-whole-unit` were `confirmed` true, but their `page` (currencies) does not show the
   request, only the unit. `page` is now the page on managing campaigns, which shows `daily_budget` on a campaign; the note names the
   page of currencies for the unit (offset 1 for JPY and TWD).
2. Low: `sendResults/build-won` is `confirmed` true, but its note did not say that the example on the page has no `event_id`,
   `action_source` or `fbc`. The note now says so and names the pages where they stand.

No request, answer, value or error changed, so no test was added; the list `Not confirmed:` of the step report stays right (38 files).

Fixture corrections: `setBudget/build-jpy.json`, `setBudget/build-whole-unit.json` (page and note),
`sendResults/build-won.json` (note); reasons and pages above
Shared ground changed: none

## Checked

- **Amounts, by hand:** cap 1000 + 1350 = 2350 cents `"23.50"`; 5000 + 3000 yen `"8000"`; TWD 150050 `"1500"`; 0 and 0 `"0.01"` and
  `"1"`; budgets 2000, 3000 yen, TWD 60050 to 600; bids 300, 1800, TWD 1250 to 12; results 12.50 EUR, 1250 JPY, 1250.50 USD.
- **Times:** every `event_time` against `at` by script; the milliseconds in `fbc`; the age limit (7 days less an hour is
  2026-12-15T13:00:00Z); the offsets of New York on 31 January and 14 March 2027.
- **Hashes:** every `em` and `ph` in a request computed again with `node:crypto`, and both of Meta's own examples.
- **Meta's pages:** opened again for the cap ("23.50 for USD $23.50"), the budget (smallest unit), the permanent fields of an account
  (`UNFOUND` can be changed later) and the results (7 days, `system_generated`, lead id of 15 to 17 digits). For the rest, and for
  the offsets of the currencies, the saved text in `.tmp/meta-pages/`. Every vendor message in an `error` stands word for word on the
  page its file names (by script; the message inside `sendResults/error-whole` too).
- **Errors:** class, code, wait and outcome of each against "Error codes" and points 2 to 5 of the common file.
- **The brief:** all file names it lists exist; the secrets, headers and address of each request; `$int` for lead ids of 17 digits;
  all files of requestIdentity are false; `open.json`; the 38 names under `Not confirmed:` against the files.
- **People and tokens:** only example.com addresses, phone numbers reserved for fiction (202 555 01xx, 020 7946 0xxx) and invented
  ids. No token.
- Scope: only fixtures, `open.json`, the step report and six lines at the end of `docs/DECISIONS.md`. No frozen contract file changed;
  no file copied from elsewhere.

## Commands, after the changes

- `node autobuild/steps/tadf-checks.mjs fixtures all`: ok
- `pnpm test packages/ads-wire-meta`: 6 files, 180 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok
- No full `pnpm verify`, as the brief and the common file say. No operation is built yet, so no fixture has run against code.
