# Review of TIMPVGS06

One problem fixed, one record made exact. No wrong text, date or currency was found against the brief's rules.

## Found and changed

1. **Medium: the timing test of `currencyOf` could fail on a busy machine.** With eight busy processes on the four cores, one of three runs of the
   test file failed: `expected 63.7 to be less than 50` in `currency`, "never throws and is quick on long text". That would turn the shared full run
   of TIMPVGS07 red. The slowest input is 100,001 quotation marks: each quoted text became a match object and was searched on its own.
   `currencyOf` now takes the quoted texts as plain strings and searches all places once, parted by a line break. That input went from 12 to 18 ms
   to 6 to 10 ms on an idle machine, and five of five runs passed under the same load. The limit of 50 ms and the test are as they were.
   A case was added for one code in every place (`[$SEK]0;[$SEK]-0 "SEK"`, shown `5 SEK`), which a wrong joining would break.
2. **Low: a line in `docs/DECISIONS.md` said more than the code does.** It says that two named currencies give null. That holds for two codes, two
   own signs or two shared signs. Across those, the brief's order decides: `[$€]0;[$$-409]0` is `EUR`, `[$SEK]0;[$€]0` is `SEK`. A line was added; the code
   follows the brief and was left.

No frozen contract file was changed, by the step or by this review.

## Run

- After the change: the step's test file 183 passed, none failed; type check of the test file exit 0; `typecheck` and `lint` two at once exit 0;
  `node tools/verify.mjs --only check` exit 0.
- No full `pnpm verify`, as the brief says; TIMPVGS07 has to run it.

## Read

The brief, the whole diff, `cells.ts`, the types of `define.ts`, `SheetCell` and `columnLetters` in `google.ts`, `time.ts`, `fromLocal` of `@erp/formula`, design section 4,
google-sheets.md 3.6 to 3.8, the facts table of TIMPVGS01. The fake's cells were not read.

## Tried (throwaway test, deleted)

- 62,700 random date-times from 1845 to 2095 in every zone the runtime lists, read back to the wall clock with seconds: two differed. I take both for skipped hours
  (Grand Turk 2073, Mazatlan 1931: one hour later, as `zonedInstant` promises). Also the day Samoa skipped, both ends of the allowed years in five zones, 15 spellings of zones.
- 23 currency patterns, 18 shown forms, 11 links, 11 odd cells, times just below 1 and below 0, headers of spaces and of errors.
- The expressions for e-mail and web addresses alone on 100,000 characters, since the step's tests reach them with at most 255: under 2 ms each.

## Seen and left, because the brief says so

- The shown form is kept for any number format, so with a custom pattern 12 shown as `0.12` becomes the text `0.12`, 5 shown as `0.05` becomes `0.05`, and
  1234567 shown as `+1.234.567` keeps that form.
- A phone number shown with an en dash loses its zero without a notice: the dash is not in the brief's list.
- A header row of cells that hold only spaces counts as filled and is taken as the header, with the names `column_<n>`.
- `£` is always `GBP`, also as `[$£-C01]`, where the language number is that of Egypt.

For TIMPVGS07: 20,000 date-time cells in `Europe/Stockholm` took about 0.6 s here, so a page of many date-time columns costs noticeable time.
