# TIMPKS07 · Review

## Found and changed

1. **SHOULD, a wrong value without an issue (T3, url).** `new URL` skips every slash in front of a host, so a text without a
   scheme that starts with slashes was imported: `/about.html` became `https:///about.html` (the host `about.html`),
   `//example.com` became `https:////example.com`, and `\\server.local\share` a page as well. These are `invalid_url` now
   (`readUrl` in `packages/intake/src/transforms.ts`), with three cases in `test/transforms-run.ts` that run in both
   environments, and one line in `docs/DECISIONS.md`.

## Seen and left

- NOTE (T5): `9007199254740991.4` reads as 9007199254740991 instead of `out_of_range`: the range is checked after the
  rounding to a JavaScript number. The error is under one half, the same as for decimals just inside the range.
- NOTE (T8): a fraction with AM or PM, then a space and an offset (`2:30:05.1 PM +02:00`) is `invalid_date`. The detection
  does not read that form either, and it is an issue, not a wrong value.
- NOTE (T1): a NUL inside a text stays in the value, as the brief has no rule for it. Whether the readers or the record
  store refuse it was not checked.
- The builder's deviations hold: `date-fns/locale` is refused by the frozen `test/imports.test.ts`; `tzOffset` does lose
  the sign between -1:00 and 0:00 (read in its source).

## Checked

- The code against T1 to T14, `normalizeEmailKey`, `normalizePhoneKey`, what the record store accepts, `shapes.ts` and
  `date-format.ts`; the tests against each "Done when" item. The inbox texts of `leads-resolve.test.ts` are there.
- A probe, not kept: texts written by `date-fns` with 143,472 patterns `isDateFormat` accepts, four instants each: 573,888
  read back as the same instant, none refused. With 335,352 patterns, among them ones that join parts without a sign or
  by a letter, some were refused (`invalid_date`) and none read as another instant.
- Names such as `constructor` and `__proto__` as a country or a currency: no throw, no value from them.
- No stub, no secret, no copied file, no scope of TIMPKS08, no frozen contract file changed.

After the change every check of the step passes: typecheck, lint, check, `pnpm test packages/intake/` (15 files, 1,707 tests),
318 tests in each environment, 636 with `TZ=America/Sao_Paulo` and with `TZ=Pacific/Apia`, the browser bundle. The full
`pnpm verify` was not run, as the brief tells the reviewer.
