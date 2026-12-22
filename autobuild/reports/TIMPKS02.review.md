# TIMPKS02 · review

Two small problems fixed, one rule of TIMPKS03 replaced. No expectation was changed.

Rule finding: R12: a cell that starts with `+` reads as a phone when `parsePhoneNumberFromString` gives a number whose `isPossible()` is true (not `isValid()`); a leading `00` still needs `isValid()`, and the national and `(ddd) ddd-dddd` shapes stay as they are, because design 14.3 asks whether the cells read as the kind, and a number that is written with its country code and has a possible length reads as a telephone number even when its range is not in use (en-03 "Mobile", `+44 7700 900…`, the range reserved for made-up numbers: 12 of 12 possible, 0 of 12 valid). Whether one number is valid is settled when the plan is applied (T4 of TIMPKS07, issue `invalid_phone`), which this does not change.

## Problems found

1. **Minor, fixed: the limit on wrong fields was never seen to fail.** No test had `mappingFailures` report a share of wrong
   fields over 2 %, so an upper limit that never fails (the safety half of KIMP2b) would have passed. Added to
   `packages/intake/test/score.test.ts`: `score: too many wrong fields fail, also when enough others are right`.
2. **Minor, fixed: addresses outside the brief.** 52 rows in `fixtures/tables/english.ts` and `fixtures/held-out/english.ts`
   used `example.org`; the brief says `example.com`. Replaced; kinds, distinct counts and expectations stay the same.
3. **For TIMPKS03: rule R12 against the expectation of en-03 "Mobile"**: settled for the fixture, see the rule finding above.

## Review sample:

en-02, en-05, en-07, en-09, en-13 and the held-out en-16, en-20, printed with `show.ts` without `--answers`, their columns
worked out by hand from the headers and 8 rows, then compared with the expectations: no disagreement in type, kind, format or
field. The expectations of the other 14 tables were read next to their headers, first values and distinct counts: none
corrected.

## Rules of TIMPKS03 against the expectations

R1 to R14 were written as a throwaway script outside the repository and run on all 221 columns. By the rules as they stand, one
column differs (en-03 "Mobile", R12). With the rule finding above, none does. This says nothing about what no English table
holds: per cent signs, 1/0 for yes and no, bare host names, brackets for a negative.

## Also checked

- Scorer: rounding down and up, wrong fields on columns without one, right fields under a wrong type, tables without a type,
  absent and empty `format`, word lists as sets; `misses` and the failure texts name no held-out table. It imports only types
  from `src`.
- Targets: fields, types, options, `required`, `writable` as in the brief; every concept is in the list of TIMPKS04.
- Counts of the builder's report (tables, columns, kinds, fields, held out): counted again, equal.
- The builder's deviations (the line-break mark, `types.ts`, two date patterns) are sound; both patterns follow from R7 and R9.
- Nothing copied, no dependency, no frozen contract file changed, nothing under `src`.

## Checks after the changes

The step's own checks: typecheck, lint, check, `pnpm test packages/intake/` (43 passed), `fixtures.test.ts` (21 passed),
`score.test.ts` (9 passed), the file list, the numbers and the two report lines all exit 0. The full `pnpm verify` was not
run, as the brief tells the reviewer.
