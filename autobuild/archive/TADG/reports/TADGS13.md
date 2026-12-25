STATUS: DONE

# TADGS13 · Conversions and results, hashing

## Done when

1. **The three folders of fixtures pass, and Google's two examples.** `pnpm test packages/ads-wire-google` → `Test Files 30 passed (30)`, `Tests 2629 passed (2629)`.
   Every file of `listConversions`, `createConversion` and `sendResults` runs: `build*` through `expectRequest`, `answer*` and `error*` through `parse` with `toEqual`, and each request
   through `unknownNames` (empty) and `accountOf`. `test/hash.test.ts` compares the whole hashes: `john.smith@EXAMPLE.COM` gives `8e621e3d0368…`, `+18005550199` gives `78724165620b…`.
2. **`MAX_RESULTS` is measured.** `pnpm test packages/ads-wire-google/test/results.test.ts --reporter=default`, test `measured: the largest sendResults body fits the gate`, prints:
   `sendResults: entries of 546 and 517 bytes, 450 in one request (246369 of 262144 bytes; 273719 with 50 more)`.
   A second test fills every member with its worst case (escapes up to the byte limits, `gbraid`, an amount of 17 characters, ids of 19 digits); 450 of those fit too.
3. **Personal data.** Same file, `personal data: no plain e-mail or phone in a built request`: 500 seeded results in requests of 10. The whole request, the answers of `parse` (accepted, refused,
   unreadable error, 503) and the messages of thrown errors are searched for each e-mail and phone, as given and normalised: plain, URL-encoded, base64 (three places, also base64url) and hexadecimal.
   Another test proves that the search finds each of these forms. A further one proves that `email` and `phone` are not even read when a click id is there.
4. **One answer for each input result, in its place, with its `key`.** Same file: "has one entry for each result in its place, also when a key comes twice" (sent and refused ones mixed, accepted
   and with one event refused by Google).
5. **`pnpm verify` ran to its end.** One run, exit 0. No code, test or document changed after it; only this report was written.

Verify: exit 0 in 1657 s

- That run: `Test Files 1498 passed | 26 skipped (1524)`, `Tests 58213 passed | 48 skipped (58261)`. This step's tests skip nothing.
- The time is over the 1,000 to 1,400 s the brief calls normal (TADGS12b had 1727 s). No limit was raised.
- `packages/server/test/limits/import-start.test.ts`, run alone before, passed (9 tests).

Further check: I broke `results.ts`, `hash.ts` and `conversions.ts` on purpose in 19 places, one at a time, and put each back. 18 made tests fail. One did not: reading a phone out of a text that does
not begin with `+`. I added a case for it (`office +12025550123`); that break was not repeated afterwards.

maxResults: 450, test `measured: the largest sendResults body fits the gate` in `packages/ads-wire-google/test/results.test.ts`

## What was built

- `packages/ads-wire-google/src/hash.ts`: `hashedEmail`, `hashedPhone`.
- `packages/ads-wire-google/src/conversions.ts`: `listConversions` (only the account's own, C12), `createConversion`.
- `packages/ads-wire-google/src/results.ts`: `sendResults`, `MAX_RESULTS`; `src/vendor/currency-digits.json`, which a test compares with `packages/money/src/currencies.ts`.
- `packages/ads-wire-google/src/errors.ts`: C15 and C16. New exports `violationsOf`, `decidingViolation`, `TOO_NEW_REASON`, `ACCOUNT_REASONS`; new tests in `test/errors.test.ts`.
- Not exported from `src/index.ts`; that is a later step, as for the operations before.

Fixture corrections: none.

Existing code: SHA-256 and hex from `@noble/hashes`, phone numbers from `libphonenumber-js`, both installed. The fixtures and the research document left no request shape open, so nothing was searched,
no page was opened, nothing was copied and no dependency was added. The seeded generator in the test is the same few lines the package's other tests have.

## Deviations:

- `read` returns a `WireAnswer`, as the brief's "From earlier reviews" says.
- The errors of single events are read in `parse` of `sendResults`, not in `onError`: `onError` does not get the HTTP status, and only a 400 may blame single results.
- C15 and C16 hold in `errorOf` for every HTTP status, 5xx included, with outcome `not_applied`. With another status than 400, single results are blamed only when every violation is one of C16.
- When one violation names an event and another names none, the whole answer has the error of the one that names none, wherever it stands.
- A phone that begins with `00` is unreadable here (the brief: "a number without `+`"), although `leads-resolve.ts` takes it. It is left out.
- Checks the brief does not name, each a `TypeError`: an empty `key`, an unknown `kind`, an amount that is negative or no whole number, an account currency in a wrong form when it is used.
  One such result makes `build` throw for the whole request, so the caller must not pass one.
- A currency in a wrong form is refused also when the result has no value. A click id that is empty or only white space counts as not there, so then the hashed e-mail and phone are used.

The choices are four lines in `docs/DECISIONS.md`.

## For `WIRE_NOTES`

- Google's Help names 64 characters for a transaction id in a website tag, and no Data Manager page gives a length: callers keep keys within 64, although the wire takes 100.
- With unknown consent nothing is sent about it, so the account's own default applies; Google advises "denied".
- `maxResults` is 450, with the test's name above. An accepted result (200) is not yet counted: Google works on it later.

Skipped: none in this step's tests. No live check exists: there is no account. What a live check must confirm stands in section 7 of `docs/research/advertising-wire-google.md` (the longest
`transactionId`, how new a conversion may be, the status and field of the reasons of C16). `docs/HUMAN_TODO.md` was not changed, because the brief names no line for it.

No screen was left out: the step has none.
