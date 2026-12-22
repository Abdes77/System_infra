# TADFS03b review

## Found and changed

1. **Minor, fixed.** The note of `listConversions/error.json` said that the text of the message is invented. "Application
   request limit reached" stands on Meta's error reference. Only the note changed: no request, answer or expected value.
   A note has no behaviour, so there is no new test.

Nothing else needed a change.

## Checked

- **All 97 fixtures read** against the brief, the common file (section 2), the research document and Q41.707, 709 to 715,
  725 and 727: method, path, fields, filters, limits, headers, secrets, `maxResponseBytes`; no `DELETED` in a filter,
  no `creative.link_url`, no `access_token`.
- **Values worked out again.** Caps 235000/12345 (USD) and 1,500/320 TWD to 150000/32000; budgets 2000, 1550, 150000 and
  600 TWD to 60000; spend 5339.5 to 533950, 100.50 to 10050, 7 to 700, 980.4 yen up to 981; value 250.50 to 25050; waits 7
  and 19 minutes to 420000 and 1140000 ms; filter times 1797724800 and 1797742800; end days across midnight in New York.
  The long bare ids really are rounded by JavaScript.
- **Errors:** class, code, outcome and wait of each against section 2 and the table "Error codes".
- **Against the saved pages** (`.tmp/meta-pages/`), by samples: ad account (cap), insights example and its error 1487534,
  place and interest search, video states, leads and their filter, list of forms, issues and review feedback, 803, 100/33,
  rate codes and header, paging, object states.
- `confirmed`: 34 files are false, the same 34 the report lists; the ones the brief wants false are.
- `open.json`: exactly the 15 names left `fixtures`, and all stay in `code`. Scope; `docs/DECISIONS.md` lines at the end;
  no copied file.

## Left as it is

- No operation is built, so no fixture has run against code; the runner only proves that each can be read.
- `paging.next` in some answers has `limit=100` where our request asks for 200 or 250. Only its presence is read.
- `identityState` asks for `pending_client_pages` without naming members. If Meta leaves out `page`, every waiting request
  is `unknown`. The step report says so; it is for the live check.

## Commands after the change

- `node autobuild/steps/tadf-checks.mjs fixtures reads`, `scope TADFS03b`: ok.
- `pnpm test packages/ads-wire-meta`: 6 files, 180 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. No full `pnpm verify`, as the brief and the
  common file say: only JSON of this package changed.

Fixture corrections: `listConversions/error.json` (the note only; the text stands on
https://developers.facebook.com/documentation/ads-commerce/marketing-api/error-reference)

Shared ground changed: none

No frozen contract file was changed by the step or by this review.
