# Review of TADCS04 · What may leave, with what, and when

Six problems fixed, two new attack cases served. No signature of section 5 changed: `rules.ts`, `value.ts`, `doubtUntil` and all
types are as the builder left them, so TADCS05a is not touched.

## Found and changed

1. **The limit the builder named: a phone stored without `+` (medium, fixed).** `4915112345678` stored and `15112345678` as id left
   unhashed. Q41.1711 says "with or without the country code", so it is a hole and not an acceptable limit. The digits are now also
   read as if they began with a calling code, and what stands behind it is searched for too. What remains: a number stored in national form
   with a trunk prefix other than 0 (Russian `8 912 …`) against an id with the country code; the stored text does not say the country.
2. **A protected number that is not at the very start of the field (medium, fixed).** `(+49) 151 …`, `tel:+49…`, `+1 … / +49 …` and
   `(0049) …` said nothing in `isProtectedPhone`, so the ids of a German person could leave with `unknown`. Q41.1710 says "every number
   that begins with `+`". Each number in the text is now read. A number without `+` or `00` still says nothing.
3. **`UK`, `XX`, `EU` as the origin's country freed a person (medium, fixed).** Any two capital letters counted as a country, so the
   rules for "no country" (firm, campaign) were not asked. `isCountry` (now in `countries.ts`, by `isSupportedCountry` of
   `libphonenumber-js`) takes real codes only; others count like none, and in a campaign's places they protect.
4. **Encoded ids (low, fixed).** `ann％40example.com` (wide percent sign) and `51255501%43` (the number stands in the raw text, not
   in the decoded one) passed. Every stage of decoding is now tested, and an id with a character outside printable ASCII is left out.
5. **A second number or extension behind `#`, `&` or `:` (low, fixed).** `512 555 0143 #7` hid the number from the search. Also the
   zero in `+999 (0)12345678`, where the library does not know the calling code.
6. **An e-mail or phone of blanks only (low, fixed)** counted as something to find the person by; now `no_id`.
7. **`consent-40` and `consent-41`** (added by the review of TADCS02a) were run by no test. Both are served; the code already passed them.

Each fix has a test in `consent.test.ts`, `countries.test.ts` or `payload.test.ts`. No test was loosened.

## Checked without a finding

- Twenty combinations of `mayLeave` worked out by hand, then run: all agree. The oracle test really covers 58,320.
- Undefined members, an empty string or small letters as country, a name as currency or amount, an e-mail encoded twice, a phone with
  blanks, dots, a leading zero and inside a longer id.
- 200,000 random ids of Google's shape with random phone numbers: none was left out wrongly.
- `rules.ts` against Q41.1713, Q41.1717 and the defaults 12, 31 and 37; `value.ts` against Q41.1712.
- No stub, no copied file, no secret, nothing outside "Owns"; `@erp/tax` is the only new dependency.

## Commands, after the last change

- `tadc-checks.mjs tests <the five files>`: 5 files, 156 tests passed. `free`, `attacks TADCS04`, `scope TADCS04`: ok.
- `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm install --frozen-lockfile`: ok. `pnpm check:licences`: `licences ok: 810 packages`.
- The full `pnpm verify` was not run (section 1).

Provides, in addition: `countries.ts`: `isCountry(code: unknown): code is string`.

Deviations: the brief says of a phone "text that begins with `+` or `00`" and "other text says nothing"; fix 2 reads each number in
the text, as Q41.1710 does. It can only protect more people.

Frozen files changed by this review: none.

Lines for docs/DECISIONS.md (the second replaces the builder's line on blanks and control characters):
- TADCS04: `isProtectedPhone` reads every number in a phone field that begins with `+` or `00`, also in brackets, behind a word or as the second one; it can only protect.
- TADCS04: an id that holds a character outside printable ASCII (a blank and a control character included) is left out, and the `@` and digit tests are made on the id as it is and after each time percent encoding is taken off.
- TADCS04: two capital letters that are no country's code (`UK`, `EU`, `XX`) count like no country; among a campaign's places they mean the places are not known.
- TADCS04: a phone stored without `+` is also read as if it began with a calling code when ids are searched for it.

Changed after the full run: (no full run was made yet)
- packages/server/src/advertising/results/consent.ts
- packages/server/src/advertising/results/countries.ts
- packages/server/src/advertising/results/payload.ts
- packages/server/test/advertising/results/consent.test.ts
- packages/server/test/advertising/results/countries.test.ts
- packages/server/test/advertising/results/payload.test.ts
