# TIMPKS02B · review

One expectation corrected in five columns, one assertion added. Nothing under `src` changed.

Rule finding: none new. R10 stands as written (the fixtures were corrected, see 1), and the finding on R12 in `TIMPKS02.review.md` still holds.

## Problems found

1. **Medium, fixed: the decimal sign of whole amounts grouped by a space** (`125 000 kr`). Five columns expected
   `decimal: '.'` with `thousands: ' '`: sv-05 "Omsättning", sv-16 "Årsomsättning", sv-18 "Ordervärde", mx-16 "Turnover",
   mx-18 "Värde". Rule R10 of TIMPKS03 gives `,`. Design 14.3 does not say which, and the notation of TIMPKS02 settles only
   whole numbers without grouping. I chose `,`: a space goes with a decimal comma, and `format` ends up in the plan's
   transform, where a later cell `125 000,50` would be refused under `.`. The values of the cells that are there are the same
   either way. Changed: the five expectations, the condition in `fixtures.test.ts` that held them to `.` (now it holds them
   to `,`), and a line at the end of `docs/DECISIONS.md` that replaces the builder's.
2. **Minor, fixed: the width of a table was asserted for the English group only.** The brief's 5 to 16 columns holds for all
   groups; `count: columns` now asserts it for every table. All of them already met it.

## Review sample:

sv-01, sv-04, sv-07, sv-10, mx-02, mx-06, mx-09 and the held-out sv-16, sv-18, mx-15, mx-18, mx-20: printed with `show.ts`
without `--answers`, their columns worked out by hand from headers and 8 rows, then compared. Differences in type, kind, format
or field: none. For sv-16, sv-18 and mx-18 I had also written `.` for the space-grouped amounts, following the notation for
whole numbers; the change in 1 came from the comparison with R10, not from the sample. The expectations of the other 28 tables
were read next to their headers, first values and distinct counts: none corrected apart from 1.

## Rules of TIMPKS03 against the expectations

R1 to R14 (R12 as replaced by TIMPKS02's reviewer) were written as a throwaway script and run on all 606 columns, before the
correction: 5 differed, all of them those of 1, and only in `decimal`. The corrected expectations are what the script gave for
them; it was not run again. This says nothing about what no table holds: per cent signs, 1/0, `:-`, bare host names.

## Also checked

- The builder's `Counts:` (tables, columns, fields, types, kinds, held out): counted again, equal. The correction changes none.
- The seven `count:` titles against the brief's numbers. The tests of TIMPKS02 were not loosened.
- Swedish organisation and VAT numbers all have a wrong check digit; the telephone numbers lie in the ranges the builder
  names; mail and web addresses are all under `example.com`.
- The builder's judgement calls (`Handled by` as `owner` of a sale, columns without a header, `Avser`, members that are not
  employees): sound.
- No dependency added, no file marked as copied, no frozen contract file changed.

## Checks after the changes

The step's own checks all exit 0: typecheck, lint, check, `pnpm test packages/intake/` (50 passed), `fixtures.test.ts`
(28 passed, every label counted), the file list, the numbers and the two report checks. The full `pnpm verify` was not run, as the
brief tells the reviewer.
