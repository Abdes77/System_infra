STATUS: DONE

# TADCS04 · What may leave, with what, and when

## Done when

- `consent.test.ts`: all 58,320 combinations of `oracle/consent.json` agree with `mayLeave`; the test counts them and also asserts
  that every row and every example of a fact was used.
- `countries.test.ts`: the 39 codes by name and a number of each (with `+`, with `00`, not without); `+1`, `+61`, `+81` not
  protected; Jersey, Svalbard, `+49123`, `+491` protected; the table holds exactly these 39.
- `payload.test.ts`: a table per platform naming every member of the output; with `hashes: false` five spellings of the number
  (and more) and the address are searched in the JSON and put inside ids.
- `rules.test.ts`: agrees with every row of `oracle/doubt.json` with `decidedBy: rules`: 16 rows; 18 `claim` rows are left to
  TADCS12a. Each age one second before and after its bound, each line of `nextLook`, `doubtUntil`.
- `value.test.ts`: JPY, KWD, EUR, a rate missing, a negative, an unsafe amount.
- `node autobuild/steps/tadc-checks.mjs tests <the five files>`: `Test Files 5 passed (5)`, `Tests 152 passed (152)`, ok.
- `node autobuild/steps/tadc-checks.mjs free`: ok. `attacks TADCS04`: `Tests 109 passed`, ok. `scope TADCS04`: ok.
- `pnpm install --frozen-lockfile`: lockfile up to date. `pnpm check:licences`: `licences ok: 810 packages`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not run (the track session's).

Rule 14: nothing searched on the registry (product rules). Used what `main` has: `EU_COUNTRIES` (`@erp/tax`), `libphonenumber-js`
(calling codes, national number), `convertAmount` and `isCurrency` (`@erp/money`). `holdsPhone` of the Meta wire was read and our
own written; no file copied.

Provides:
- `countries.ts`: `PROTECTED_COUNTRIES: readonly string[]`, `isProtectedCountry(code: string): boolean`,
  `isProtectedPhone(text: string): boolean`
- `consent.ts`: `LeaveInput`, `Leave`, `mayLeave(input: LeaveInput): Leave`
- `value.ts`: `MoneyValue`, `isMoneyValue(value): value is MoneyValue`,
  `resultValue({ kind, amount, accountCurrency, rate }): MoneyValue | null`
- `payload.ts`: `SentWith`, `resultPayload(input): { ok: true; result: WireResult; sentWith: SentWith } | { ok: false; reason: 'no_id' }`
- `rules.ts`: `ResultRule { maxAgeDays, maxDaysFromOrigin, newTargetHours, targets, repeat, corrections }`, `RESULT_RULES`,
  `tooOld(platform, { at, originAt, now }): boolean`, `mayRepeat(platform, { maybeTakenAt, now, sentWith, sameTarget, sameAccount }): boolean`,
  `readyAt(platform, { at, originAt, waitMinutesAfterClick, targetMadeAt }): string`, `WaitReason`,
  `nextLook(reason, looks, now): string`, `doubtUntil(attempt, now): string`

Deviations: none from the signatures of section 5. Choices where the brief was silent are the lines below. One limit for the
review: a phone stored without `+` or `00` has no known country code, so an id holding only its national part, when the stored
text itself begins with the code (`4915112345678` stored, `15112345678` as id), is not recognised.

Also changed: none outside "Owns".

Lines for docs/DECISIONS.md:
- TADCS04: `sentWith.hashes` is true only when an e-mail or a phone really stands in the request, not merely when they were allowed.
- TADCS04: an id that holds a blank or a control character is left out too (no platform's id has one), and percent encoding is taken off repeatedly before the `@` and digit tests.
- TADCS04: phone digits shorter than 6 are not searched for in ids.
- TADCS04: `mayLeave` fails closed on what the types do not promise: an undefined `deniedBy` is a "no", a list that is missing protects, and a campaign place that is no two-letter code means the places are not known.
- TADCS04: `tooOld` answers true and `mayRepeat` false (inside 40 hours) for an instant that cannot be read.

Verify: exit 0 in 1229 s (1617 test files, 62972 tests; joined run of TADCS02a, TADCS02b, TADCS03, TADCS04, TADCS05a, TADCS06, TADCS09b, TADCS10a)
