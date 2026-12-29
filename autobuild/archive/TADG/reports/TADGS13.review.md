# Review of TADGS13 · Conversions and results, hashing

No changes needed.

No code, test, fixture or document was changed. No frozen contract file is in the diff, and `test/fixtures/**`, `test/fields.ts` and `test/fixtures.ts` are untouched by the step.

## The points of the brief

1. **Can an e-mail or a phone leave in the clear or in a reversible form?** No.
   - Only `hash.ts` turns them into something that is sent, and `results.ts` puts only its hex into the body. The address is fixed, and the headers are `Authorization` (the placeholder) and `Content-Type`.
   - Refusals and `TypeError`s have fixed texts; `field` is a member's name or Google's path. `platformLeadId` and an unreadable value are left out.
   - `hashedEmail` and `hashedPhone` compared with `node:crypto` on one e-mail and three phone numbers (US, UK, Italy): equal. UK `(0)`, an extension and text after the number give the hash of the bare E.164 number; two numbers in one text give null.
   - Limit of this: `key` and the click id go out as they came, as the spec says. A caller that puts an e-mail address into `key` or `gclid` would send it plain. The spec has no refusal for it, so none was added; TADC should know it.
   - Limit of the method: SHA-256 of a phone number can be found by trying all numbers. That is Google's format and the spec's decision.
2. **Is consent claimed that was not given? Is personal data sent beside a click id?** No, twice. Only the exact value `granted` adds `consent`. With a click id, `email` and `phone` are not read. A click id that is only white space counts as absent, so then the hashes are used; this is recorded in `docs/DECISIONS.md`.
3. **Is a result Google did not process answered as sent, or the reverse?** Not in any `answer*` or `error*` fixture. Also read in the code:
   - the event number counts only sent events, so refused ones before it do not shift it;
   - a violation without an event, or with a number past the end, goes on the whole answer;
   - C15 goes on the whole answer whatever is named, and C16 on the named result;
   - statuses other than 400 blame no single result, except when every violation is one of C16;
   - a 2xx answer that is not a JSON object is `unknown`.
   - A 2xx answer that is an object without `requestId` counts as accepted. The brief says 200 means `error: null`, so it stays.
4. **Values in another currency.** Right for 0, 2, 3 and 4 digits and for an account in yen; the account's own digits are used only for the account's currency. Near the largest safe amount the last digit is lost (9007199254740991 in KWD is sent as 9007199254740.99), because the JSON number is a double; the fixture says the same.
5. **`MAX_RESULTS`, measured with a script of my own.**
   - Entries by the brief's definition: 546 bytes with a click id, 517 with e-mail and phone.
   - 450 entries make 246,369 bytes of 262,144. By the test's own calculation 500 make 273,719. So 450 is the largest multiple of 50.
   - The largest entry I could make that is not refused (`gbraid`, `CLF`) has 548 bytes; 450 of them make 247,269. Account and conversion ids have at most 19 digits, and the limits of key and click id count escaped bytes, so no input that is not refused goes over the gate.

## Also checked

- `conversions.ts` against section 6 (C12 is in the query), the fixtures and Q41.623: category, `primaryForGoal`, window, counting, value; ids must rise from page to page; a made conversion of another account is not accepted.
- `errors.ts`: C15 and C16 as section 6 says. Google Ads failures take the same path as before; an answer with field violations still gives the first one unless C15 or C16 is among them.
- `vendor/currency-digits.json` is compared with `packages/money/src/currencies.ts` by a test. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
- Honest tests: I broke the code in 8 places, one at a time, and put each back. Every one made tests fail: a phone inside other text (the break the builder had not repeated), consent for `unknown`, personal data read beside a click id, `not_processed` turned into sent, the account's digits for every currency, 400 and 500 as `MAX_RESULTS`, a shifted event number.
- No stub, no screen, nothing outside "Owns" but `src/errors.ts`, its test, `docs/DECISIONS.md` and the report, all of which the brief allows.

## Commands

- `pnpm test packages/ads-wire-google`: 30 files, 2629 tests passed.
- `pnpm test packages/ads-wire-google/test/results.test.ts --reporter=default`: prints `sendResults: entries of 546 and 517 bytes, 450 in one request (246369 of 262144 bytes; 273719 with 50 more)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief says. I did not check the builder's line `Verify: exit 0 in 1657 s`.
