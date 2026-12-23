# TIMPRS13b: The other findings of the review (SHOULD 3 to 9)

The run of the track is closed and archived: this step has no `autobuild/plan.json`. Your report goes to `autobuild/archive/TIMPR/reports/TIMPRS13b.md`.

## Read

- `autobuild/archive/TIMPR/reports/TIMPR.fable-review.md`, SHOULD 3 to 9: the source of this step. `autobuild/archive/TIMPR/reports/TIMPRS13a.md`: what changed since.
- `packages/intake-files/src/`: `csv.ts`, `vcard.ts`, `zip.ts`, `xml.ts`, `read.ts`, `text.ts`, `notices.ts`, and their tests; `docs/ARCHITECTURE.md` section 6j; `docs/design/part-40.md` 14.1, 14.2 and 13.2

## Build

- **MUST 2, what TIMPRS13a left.** A zip of 34 CSV files with 8.5 million rows `,"a"b` (51 MB of text) still takes 8 to 10 s: rows whose values all lie behind the header take a row of their table and no cell. Count data rows over the whole read too:
  more than 5,000,000 are `too_many_rows`, fixed, as G8 does for a workbook. Every row that is kept has a cell, so `maxCells` holds a valid file first and none is lost. Test at the number and one above it by the count, and the time of that zip before and after in the report.
  Look whether the same trick works with vCard or JSON in a zip.
- **3.** The CSV and vCard readers give way (an awaited `setImmediate` from `node:timers/promises` or the like) every 10,000 rows or lines. Test: while a large file of each is read, a timer of the test keeps firing; red without the repair. The names, types and results of 14.2 stay.
- **5.** A CSV row is `new Array<Cell>(width)` assigned by index. Test: the zip of 39 one-column CSV files of the finding holds a peak bound in a process of its own.
- **6.** A test of its own, red when the protection alone is taken out, for: `budget.checkText(entry.declared)` in `src/zip.ts`; one of the two refusals of a DOCTYPE in `src/xml.ts` (or remove none and test the one that has no test of its own, by an input only it stops); `maxColumns` in the cutter of `src/csv.ts`, in a process of its own with a time limit, so that it fails and does not hang.
- **7.** A fixed list of charsets a vCard may name: UTF-8, UTF-16 in both orders, US-ASCII, ISO-8859-1 to -16, Windows-125x, and the Japanese, Chinese and Korean ones that the design, `TIMPR-DETAILS.md` and the fixtures name, with their usual aliases. Any other name is treated as an unknown name is today, with its notice. Tests: `UTF-7`, `hex`, `base64` and `utf7-imap` are not decoded; each listed one is.
- **8.** One line in `autobuild/FINDINGS.md`, id `TIMPR-F3`, in the form of the lines there.
- **4 and 9.** `docs/ARCHITECTURE.md` section 6j, in plain words, checked against the code and not copied from the finding:
  - which fixed bounds `limits` does not lower, and that only `maxBytes` and `maxUnpackedBytes` shrink their effect; that lowering `maxCells` alone is not enough;
  - one recommended set for a server: `maxBytes` 25 MB, `maxUnpackedBytes` 100 MB, `maxCells` 500,000, `maxRows` 100,000, with what you measured with it (time and peak for the worst inputs of the finding), 3 to 6 µs a workbook cell, memory figures for Latin-1 and two bytes a character beyond it;
  - that text formats give way every 10,000 rows or lines and that `JSON.parse` does not, so that the server's limit bounds it;
  - "What the caller must do": hidden rows and columns are read without a notice; a number of a workbook passes through a double, JSON keeps the digits; what each format does with lone surrogates and NUL; text that begins with `=`, `+`, `-`, `@`, tab or CR is kept; names of entries, tables and columns come back unchanged and are never used as a path, an object key or an SQL name, nor printed unescaped.
  - Correct what TIMPRS13a and this step make untrue there and in the TIMPR section of `docs/BUILD_REPORT.md` (the 200,000,000 bytes of text, for one).

## Owns

`packages/intake-files/src/**`, `packages/intake-files/test/**` except the frozen paths, `docs/ARCHITECTURE.md` section 6j, the TIMPR section of `docs/BUILD_REPORT.md`, lines at the end of the TIMPR part of `docs/DECISIONS.md`, one line of `autobuild/FINDINGS.md`, your report.

## Do not change

- Frozen: `packages/intake-files/test/fixtures/`, `test/cases/`, `test/make/`, `test/make-fixtures.ts`, `test/fixtures.test.ts`. If a case there contradicts a repair, finish the rest and write `STATUS: BLOCKED` with the case id.
- `packages/intake`, any other package or app, `tools/`, `vitest.config.ts`, the root `package.json`, everything else under `autobuild/`.
- Never raise a limit, add a skip, retry, `only`, `todo`, `fails`, nor remove or loosen a test. Every promise of an assertion is awaited or returned.

## Done when

- The report has one row for each of SHOULD 3 to 9: repaired or documented, where, its test, and that the test was seen red without the repair.
- `pnpm test packages/intake-files --reporter=default` passes, at most 3 s slower than before this step on the same machine (some 41 s here; the 30 s of earlier briefs was read on a faster one and cannot be met here), with KIMP10 at 144 of 144, 200 of 200 and 2,000 damaged with 0 failures.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0.
- No full `pnpm verify` is asked: the closing runs it.

## Out of scope

New formats and options, the contract of 14.1 and 14.2, screens.
