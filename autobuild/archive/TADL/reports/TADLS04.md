STATUS: DONE

# TADLS04 · Addresses, errors, `accountOf`

Verify: exit 0 in 1393 s (1417 test files, 50808 tests)

Fable owed: TADLS04: second look at the address helpers, the credential placeholder and accountOf

Rule 14: no new search. Rows used of `## What this package reuses`: "Rest.li addresses" (own code, `src/restli.ts`), "Decimal text to
minor units" (own code over strings and `BigInt`, `src/amounts.ts`), "Seeded generator" (the function `mulberry32` of
`packages/stock/test/generate.ts`, our own code, in `test/random.ts`; TADLS12 and TADLS14 can import it).

## Done when

- `node autobuild/steps/tadl-checks.mjs tests restli.test.ts errors.test.ts account-of.test.ts amounts.test.ts names.test.ts`:
  `KAD14 0 of 28`, `324 tests passed`, `tadl tests ok`
- Table of the error statuses: `test/errors.test.ts`, "a status": every row of Q41.1008; 408, 412, 413 and 503 with an empty body
  keep their class; a 400 with an HTML body is `unknown`, `unreadable`. Passed in the run above.
- Table of values that stay in their place: `test/restli.test.ts`, "a value in an address": each text of the brief's list as a path
  segment, a query value, inside `List(…)`, inside a record and as a cursor; ids and URNs under "ids and URNs". Passed in the run above.
- `node autobuild/steps/tadl-checks.mjs scope`: `tadl scope ok`; `contract`: `tadl contract ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `Fable owed:` and `Rule 14:` stand above
- `node autobuild/steps/tadl-checks.mjs save TADLS04`: `tadl save ok`, the line at the top. This was the second start: the container
  restarted about 80 s into the first one (`verify: SIGTERM, stopping every phase` in its log; no test had failed). After the
  full run only `docs/DECISIONS.md` changed (two lines); the checks above were run again after that.

Beyond the list: 15 deliberate breaks of the helpers, one at a time (for example no check for a second account, 408 as `invalid`, `)` left
plain, no refusal of a placeholder in a body), each made the package's tests fail.

## For the reviewer and the later steps

- `accountOf` was tested over the ten request fixtures there are. The shapes without a fixture yet (figures, forms, rules, image, new form)
  stand as hand-written requests in the second table. New fixtures are picked up by the first table without a change.
- `path` of `restRequest` is a list of segments, joined with `/`. A plain string there, a query name, a record member and a field must be a
  name (`^[A-Za-z][A-Za-z0-9_]*$`), so an id that forgets `value()` throws. A segment that is empty, `.` or `..` throws too: `URL` resolves
  dots also when they are encoded.
- `idOf` reads `urn:li:organization:` only. The older organization URN (question 15) needs `src/vendor/words.json`, which is TADLS05's.
- `createdId` reads the header only; `parsing([201], …)` decides on the status.
- `BILLING_HOLD` comes before the status rows as the brief says, so a 408 that names it would be `billing` with `not_applied`. No page shows
  such an answer.

Deviations:

- Added to the interface of contract section 4: `bareId(kind, id)` (checks a bare id for a path such as `adCampaigns/140000001`),
  `idOrUrn(text, kind)` (used by `createdId`), `literal(name)` in `restli.ts`, and the kinds `leadGenFormResponse` and `llaPartnerConversion`.
- `accountOf` throws, beyond two different ids, when a member that names an account holds something unreadable (a word, a URN in another case
  or encoded twice, a rounded number). Any host but `api.linkedin.com` gives null. Line in `docs/DECISIONS.md`.
- Names are cut between characters as a reader sees them (`Intl.Segmenter`), which is stricter than surrogate pairs. Line in `docs/DECISIONS.md`.
- A `retry-after` header is also kept on an error whose body is not JSON (class `unknown`).
- Size: about 1,250 lines in new files, about 520 of them in `src`, over the contract's guide of 770. The tables of hostile values, statuses and second
  accounts are most of the rest.

Fixtures changed: none.

Skipped: nothing. This step has no live check; no request went to LinkedIn.
