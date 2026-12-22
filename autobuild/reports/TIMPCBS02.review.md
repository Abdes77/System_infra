# TIMPCBS02 · Review

One problem found and fixed, one left for TIMPCBS02b.

## Fixed

1. **Two different names counted as one (medium).** The variation selector in an emoji such as "☎️" or "✉️" is a mark
   (`\p{M}`), and `nameKey` keeps marks. So "☎️" and "✉️" had the same key (the bare selector), as had "#️⃣" and "*️⃣":
   an address could take the field of a phone number, which the step's outcome rules out. The brief's rule, followed to the
   letter, gives this. The other way round, "☎️ Телефон" and "Телефон" were two names, which would double a field.
   - `packages/server/src/intake-setup/names.ts`: `nameKey` ignores variation selectors, and gives `=` plus the clean text
     whenever no letter or number is left, also when a mark is.
   - `packages/server/test/intake-setup/names.test.ts`: three pairs that must differ, two that must be equal, and a lone mark.
   - `docs/DECISIONS.md`: one line, because it goes beyond the brief's wording.

## Left for TIMPCBS02b (not changed: the brief fixes `keyMatches(label, key)`)

2. **`keyMatches` sees the wished label and the key, not what the existing object is called (low to medium).**
   `keyMatches('SMS', 'x_sms')` is true, but `x_sms` is also the key `objectKey` gives "Телефон (SMS)"; and
   `keyMatches('Field', 'x_field')` is true, although `x_field` is the key of any name without a Latin letter. In the rounds by
   key, `match.ts` should also look at the existing object's labels, for example refuse the match when a label of it has letters
   that `slug` drops. The comment of `keyMatches` now says this.

## Checked, no change needed

- `slug` and `freeKey` against the builder's code; `cleanLabel` (cutting, pairs, cleaning twice, over every single code point);
  `objectKey` (always valid, always ends); `wishKeys`; `labelText`.
- `wantedField`, `fitsField` and `planOptions` against the brief and the limits in `packages/records/src/model/values.ts`;
  a key such as `__proto__`; places that are not numbers.
- The added `typeId` and `keys` in the results: needed, and recorded in `docs/DECISIONS.md`.
- The tests assert real results, and the builder's own functions are the reference for the keys. No stubs, no copied files, no
  frozen contract file changed, nothing outside the step's paths.

## Commands

- `node autobuild/steps/timpcb-checks.mjs tests 45 ...` (the full line of the brief): 55 tests passed, ok; `types` ok; `pure` ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another: exit 0 each
- `pnpm verify`, the full run on the final code: `verify: ok in 1450.0 s`. An earlier run was stopped after 180 s by a restart
  of the machine (SIGTERM, no failed test) and does not count.

Verify: exit 0
