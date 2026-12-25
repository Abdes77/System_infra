# Review of TIMPRS02b

One gap found and closed with one new case. No wrong expectation found.

## Problems found

1. Medium: G1 says a workbook inside a zip shares the read's budget of unpacked bytes, but no case proved it. The workbook of `bomb-in-workbook` passes the limit on its own (3 MB against 2 MB), so a reader that gives every workbook a fresh byte budget would have passed all cases; 200 such workbooks could then unpack 200 times the limit. Tables, cells and characters did have a shared case.
   Fixed: new hostile case zip `bytes-of-workbooks` (`test/make/zip.ts`, `test/cases/zip.ts`): two honest workbooks of 1,213,602 unpacked bytes each, limit 2,000,000, expected `unpacked_too_large`. `largeBook` takes a row count for it; `bomb-in-workbook` keeps its 30,000 rows. The step now has 234 new cases (zip: 16 fixed, 33 hostile).

## Expected results, derived again

- xlsx and zip: derived from the makers and `TIMPR-DETAILS.md` before I opened `test/cases/xlsx.ts` and `test/cases/zip.ts`. The builder's report and the lines in `docs/DECISIONS.md` were already read, so a few answers were known.
- kind, limits and heavy: input and expectation were open together, so this pass was not blind. The sizes and counts behind each limit were recalculated by hand (36 bytes; 2 tables of 1,000 bytes; 6 parts; 13 cells; 8 values; 52,428,801 bytes).
- Differences between derivation and expectation: none.
- `openpyxl` over the 28 xlsx cases that expect tables: 15 gave exactly the expected cells, 12 differed and one was refused. Each difference has a known cause, and the expectation is right:
  - names that A2, A6 and A8 make or cut, which `openpyxl` does not do: `merged-header-middle`, `merged-header-end`, `beyond-header`, `gaps`, `header-values`, `long-texts`, `sheet-names-twice`;
  - D3: serial 60 and negative serials stay number text, and times are rounded to the second: `dates-1900`, `dates-1904`;
  - A7: a number of Excel is a double: `numbers` (19 digits);
  - my script, not the file: `errors` (it also blanked the text `#N/A`), `styled-to-the-end` (it skips sheets with far rows).
  - `bad-values` could not be compared, because `openpyxl` refuses the file; read by eye.

## Lying archives, by my own reading of the bytes

A throwaway Python script (own parser of directory and local headers, `zlib` for the content) read every zip of kind, xlsx, zip, limits and heavy, and the archives inside them. Each lies as its name says and in nothing else:

- declared size: zip `declares-10` and `declares-10-beside` (10, holds 3,000,006), `declared-over` (3,000,000, holds 10), `declared-sum-over` (three times 900,000, each holds 10), `ends-early-beside` (1,000, holds 10), `lying-workbook-beside` (sheet: 10, holds 334); xlsx `sheet-declares-10` (10, holds 479); heavy `archive-declares-10` (10, holds 400,000,006), `sheet-400mb-declares-10` (10, holds 400,000,254).
- CRC-32 only: `crc-wrong`, `crc-wrong-beside`, `corrupt-and-empty`, xlsx `shared-crc`.
- overlaps: `overlap-same` (the second name points at the bytes of `a.csv`), `overlap-inside` (`b.csv` lies in the content of `a.csv`).
- `encrypted-*`: flag bit 0 and 12 bytes more than declared, as the old encryption has; `method-unknown-beside`: method 12 only. `cut-off` (xlsx and zip): no directory.
- Honest by sizes and CRC-32: every other archive, among them `bomb-one`, `bomb-many`, `bomb-in-workbook`, `characters-of-workbooks`, heavy `archive-600mb`, `archive-600mb-in-three` and `sheet-400mb-in-archive`.
- `unzip -t`: no error on any committed xlsx and zip. `file` names the compound files "CDFV2 Encrypted" and "CDFV2 Microsoft Excel".

## Also checked

- The cases the brief lists are there, and the lines of B, D, F and G have the cases the report names, except the gap above.
- `chardet` answers ISO-8859-1 for `windows.csv` in `encodings`, which C1 reads as Windows-1252, so that expectation can be met.
- `src`, the runner, `test/fixtures.test.ts` and the cases of TIMPRS02a are unchanged. No package was added. No frozen contract file changed.

## Runs after the fix

- `timpr-checks.mjs red kind xlsx zip limits heavy`: `234 cases, failing until their step`; `tests 2`: `97 tests pass`; `surface` and `shared`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; `tsc --noEmit` in the package: exit 0.
- `status.ts` without `heavy`: 0.7 s.
- Full `pnpm verify` was not run: the brief of this step says so, and no code of the app changed.
