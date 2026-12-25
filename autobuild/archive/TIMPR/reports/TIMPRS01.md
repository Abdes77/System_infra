STATUS: DONE

Attempt 2. Attempt 1 left the code and the `docs/DECISIONS.md` lines complete but no report, which is why the gate's
`grep '^Packages:'` failed. This attempt reviewed that work, ran every trial and check again, ran its own full verify and
wrote this report. No file of the step had to change.

Verify: exit 0 in 1236.4 s

The run began 2026-12-21T23:23:52Z, after this attempt was issued (23:21:55Z) and after the last change to any file of the
step (22:58:17Z). 1,384 test files, 50,192 of 50,238 tests passed, 0 failed, 46 skipped; none of the 46 is in this package. Copy of the result: `.tmp/timpr-verify-TIMPRS01.json`.

## Done when

1. `surface`, `bundle`, `shared` and `tests 1` exit 0.
   - `node autobuild/steps/timpr-checks.mjs surface`: `timpr surface: ok`, exit 0
   - `node autobuild/steps/timpr-checks.mjs bundle`: `timpr bundle: 10 packages load and run bundled`, exit 0
   - `node autobuild/steps/timpr-checks.mjs shared`: `timpr shared: ok`, exit 0
   - `node autobuild/steps/timpr-checks.mjs tests 1`: `timpr tests: 26 tests pass`, exit 0
2. `test/imports.test.ts` proves what `src` may import: 17 tests pass. They read the real `src`, accept relative, `node:`
   and own-dependency imports, and refuse nine kinds of violation and a workspace package even when it is a dependency.
3. `test/read.test.ts` (8 tests pass) proves `readSource` answers `unknown_format` to six inputs (no bytes, binary, CSV, JSON, vCard,
   start of a zip), each with and without a name and limits, and that `DEFAULT_READ_LIMITS` equals 14.2 and is frozen.
   The function does not look at its input yet, so the answer holds for any bytes.
4. Every chosen package is in `dependencies` (`catalog:`) and in the catalog at an exact version.
   `node tools/verify.mjs --only check`: `check ok: layout, pins, licences, imports, ...`, exit 0. `--only typecheck` and `--only lint`: exit 0.
   `test/packages.test.ts` fails when a dependency has no trial in `test/packages.ts`.
5. `docs/DECISIONS.md`, last section `## Final build, track TIMPR`, holds the choices. `grep -c vcard4 docs/DECISIONS.md` gives 1:
   the line that replaces `vcard4` by `vcf`, with the reason and the other packages tried.
6. The `Packages:` list is below.

Packages:

The files were made for the trial in the scratch folder, none is in the repository. All trials ran again in this attempt.

- Kind of a file: `file-type` 22.3.0 (already in the catalog). Tried on `book.xlsx` (openpyxl), `lo/book.xlsx` and `lo/book.xls`
  (LibreOffice) and `names.zip`: xlsx, xlsx, cfb, zip. The text `BMI;Name` is `image/bmp` to it, so later steps ask it only about bytes that are not text.
- CSV, rows: `csv-parse` 7.0.3. Tried on `mixed-utf8.csv`, `mixed-1252.csv` and `utf16le.csv` (mixed row ends, loose quotes, a row too long): 4 of 4 rows in each.
- CSV, separator: `papaparse` 5.7.1. Same three files: finds `;` in each, but gives 2 rows instead of 4, so it does not parse.
- Excel, cells: `read-excel-file` 9.3.25, entry `read-excel-file/universal-single-thread`. Tried on `book.xlsx` and `lo/book.xlsx`. A workbook of 5,813 bytes
  with `<row r="3000000">` gave 3,000,000 rows and 528 MB, so the guard scan is needed.
- Excel, guard scan: `saxen` 11.2.0. Tried on `xl/worksheets/sheet1.xml` of both workbooks: tags and formulas counted.
- vCard: `vcf` 2.1.2. Tried on `v21.vcf`, `v30.vcf` and `v40.vcf`. Alone it misreads quoted-printable and quoted parameter values and refuses `\n` row ends;
  with a trial wrapper of about 20 lines all three are right, with `\r\n` and with `\n`.
- Encoding, guess: `chardet` 2.2.0. Tried on the three CSV files and on text in UTF-16, Windows-1252, 1250 and 1251 and Shift_JIS. Wrong for UTF-16 without a mark and for Windows-1250.
- Encoding, decode: `iconv-lite` 0.7.3. Tried on the same three CSV files: right in each.
- Zip, reading: `yauzl` 3.4.0. Tried on `bomb.zip` (declares 10 bytes, unpacks to 400 MB: stopped at 16,384 bytes), `names.zip` (`../x.csv`, `/etc/x.csv`,
  `a\b.csv`, `__proto__`, a wrong CRC) and `enc.zip` (reported as encrypted).
- Zip, writing (samples and fixtures only): `fflate` (already in the catalog). Tried for reading on the same three archives: cuts the bomb to 10 bytes and returns cipher bytes, both without an error.
- Repository code used instead of a package: none. The repository has no reader for these formats; `fflate` and `file-type` are used as `packages/print` and `packages/server` use them.

Rule 14: searched the installed packages, then the npm registry. Tried and not chosen: `vcard4` 4.0.5, `vcard-parser` 1.0.0,
`@lepirlouit/vcard-parser` 1.4.0, `vcard-ts` 2.0.0. Licences and release dates were read from the registry again. No code was copied, so `THIRD_PARTY.md` has no new row.

Deviations:

- `pnpm-workspace.yaml` also gets an `overrides` entry, `"unzipper-esm>graceful-fs": 4.2.11`. `read-excel-file` brings `graceful-fs`, whose release 4.2.12 changed to
  BlueOak-1.0.0, which `pnpm check:licences` refuses in production. 4.2.11 is ISC. It applies to that one dependency; the check is unchanged.
- `src/saxen.d.ts` is an extra file: `saxen` ships no types and `@types/saxen` does not exist.
- The option of `yauzl` is `validateEntrySizes`; the brief's `validateEntrySize` is ignored silently.
- The brief says an entry `__proto__` sets the prototype of the `fflate` result. This was not seen in the installed 0.8.4. `yauzl` is chosen for the other reasons.

Skipped: none. The step has no live check.
