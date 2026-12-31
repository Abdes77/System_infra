# TADBS10 review: Figures and the places file

No changes needed. Nothing in the working tree was edited, so the builder's full `pnpm verify` still stands for this code; I did not repeat it.

## Run

- All tests of `packages/ads-wire-microsoft`: 22 files, 2,738 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `node autobuild/checks/tadb-checks.mjs`: `tests` (the three files), `fixtures` (the five operations), `changed`, `wire`, `scope`, `scope frozen`: each exit 0.

## Checked

- **Rows lost without an error.** Every row of a report either counts or makes the file `report_unreadable`: missing or doubled column, wrong number
  of values, foreign account, day outside the range, `--` or nothing in `Spend`, a sign, a sum that is no longer exact. Also tried by hand: blank and quoted
  blank lines, mixed line ends, zero bytes at the end, UTF-16, a head with a space. Each was refused; line ends of CR alone and a last row without a line end were read rightly.
- **Unpacking.** Read against the source of fflate 0.8.4. A throwaway test (removed) unpacked 1,500 GZip files of 1 to 6 members and 3,000
  random contents each as GZip and as zip, all equal to the original. The limit is watched per 4,096 packed bytes; a claimed size only serves to refuse.
- **The day.** Passed on as it stands; `ReportTimeZone` is the report spelling; the note says what is open and names two days together.
- **Numbers.** Minor units per row, then added; leads added exactly and rounded half up afterwards; `Conversions` is never asked for.
- **Security.** Downloads carry no secret, go through `downloadRequest`, and no message quotes the address.
- **Microsoft's pages.** All four rows of `CORRECTIONS.md`: both pages say "The string has a length up to 40"; the ids now have 40 and 41 characters.
  `countries.json` equals the table "Country Codes", 227 of 227.
- **Contract.** Signatures, limits, error classes and outcomes fit `wire.ts`, the brief and Q41.814, Q41.816 to Q41.818. No frozen contract file was changed.

## Remarks, no fault

- An unpacked places file that is cut exactly at the end of a row cannot be noticed. The wire always asks for GZip and the note says it.
- A places row with a bare quote inside an unquoted name makes the whole file `places_unreadable`. That is strict, never silent; the first real file will show whether Microsoft writes such names.
- `countries.json` has no row in `THIRD_PARTY.md`: it is a table of facts typed over from Microsoft's page as the brief orders, treated like `time-zones.json` of TADBS04.
