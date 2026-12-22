STATUS: DONE

# TADFS11: Results

In `packages/ads-wire-meta`: `src/results.ts` (`listConversions`, `createConversion`, `sendResults`) and `src/hash.ts` (`hashEmail`,
`hashPhone`, `holdsPhone`, `withoutContacts`). The three operations are in `src/registry.ts`, and their names left `code` in
`test/conformance/open.json`. Tests: `test/results.test.ts`, `test/hash.test.ts`. In `src/constants.ts` only the comment of `MAX_RESULTS`
changed: the number is now measured.

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s11` -> `tadf-checks cases s11: ok`
- `node autobuild/steps/tadf-checks.mjs open s11` -> `tadf-checks open s11: ok`
- `node autobuild/steps/tadf-checks.mjs fixtures all` -> `tadf-checks fixtures all: ok`
- All fixtures of the three operations pass: `KAD14 meta: 27 of 31 operations complete (87 %)`
- The full verify, run once on the finished code: `verify: ok in 1517.4 s`, `TADF-EXIT 0`

Verify: exit 0

- Also run: all tests of the package (26 files, 1,585 passed) and `tadf-checks.mjs scope TADFS11`, `drift TADFS11`, `package` -> `ok`.

Measured maxResults: the longest entry has 1,038 bytes (key of 100 signs, ready `fbc` of 536, both hashes, a lead id of 17 digits, currency, a
value of 17 signs); 252 fit 262,144 bytes; rounded down to a multiple of 50 the constant is 250, unchanged.

Rule 14: searched the installed packages and once the npm registry. SHA-256 and hexadecimal text come from the installed `@noble/hashes`.
`libphonenumber-js` (installed, MIT) and `phone` (npm, MIT) read phone numbers, but the brief allows no other dependency; Meta's
`facebook-nodejs-business-sdk` has a licence outside our list. Trimming and taking the digits is our own code.

Copied files: none

Fixture corrections: none

Shared ground changed: none

Deviations: none from the brief.

Choices the brief leaves open, each in `docs/DECISIONS.md`:
- A bad currency or value refuses a result of every kind, also `qualified` and `lost`, whose value is not sent. A value above 0 without a
  currency is `bad_currency`.
- An e-mail that is no address, and a phone with fewer than 7 or more than 15 digits, count as absent.
- "Holds the phone digits" also covers the number without its country code and with separators between the digits. In a lead id it is
  `bad_lead_id`.
- A click id needs a letter. A ready `fb.` value must have Meta's form (13 digits of milliseconds), else it counts as absent.
- In an error of `sendResults`, whatever looks like an e-mail address or has 7 or more digits in a row becomes `[hidden]`, Meta's own ids
  too. The code stays.

For the reviewer and later steps:
- **TADC must hand `parse` the same `ctx` (above all `now`) and the same input as `build`.** `parse` works out again which results were
  sent. With a later `now`, one that was sent can come back as `too_old` with outcome `not_applied`, and the count then no longer fits.
  Worth a line in `WIRE_NOTES` (TADFS12).
- **A currency missing from both tables of `src/tables.ts` (for example GEL, KZT) is refused with `bad_currency`.** Customers with such a
  currency lose the whole result unless TADC sends it without value and currency.
- A broken dataset id or a broken `ctx.now` throws too: both break the contract for the whole request, no single result.
- Not provable, as point 12 says: another person's bare phone digits in a key, or behind a letter in a click id. Not covered either: an
  e-mail address or number that the cut of Meta's message at 1,000 characters leaves incomplete at its end.
- Not confirmed by a page, and marked so in the fixtures: that a dataset of `/adspixels` uses events with `lead_id`, `value` as text, and
  what Meta does with an empty `data`.

Skipped: none in this step. The points not confirmed above need a live check; the brief names no line for `docs/HUMAN_TODO.md`, so none
was added.
