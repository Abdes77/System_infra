STATUS: DONE

233 new cases: kind 37 fixed and 27 hostile, xlsx 24 and 26, zip 16 and 32, limits 55, heavy 16. 77 new committed files; all fixtures together 78 kB, the largest 3,405 bytes. No reader was written and no full `pnpm verify` was run, as the brief says.

## Done when

1. `red`, `tests 2` and `surface` exit 0.
   - `node autobuild/steps/timpr-checks.mjs red kind xlsx zip limits heavy`: `timpr red: 233 cases, failing until their step`, exit 0. 212 fail; 21 pass because they expect the stub's `unknown_format` (20 of kind, xlsx `xls`).
   - `node autobuild/steps/timpr-checks.mjs tests 2`: `timpr tests: 97 tests pass`, exit 0
   - `node autobuild/steps/timpr-checks.mjs surface`: `timpr surface: ok`, exit 0; `shared`: `timpr shared: ok`, exit 0
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
2. `test/fixtures.test.ts` is unchanged (`git diff` names only `cases/index.ts` and `make-fixtures.ts` of the older test files) and passes over the new groups. The slowest `bytes()` took about 70 ms (`bomb-many`). Generation gives the same bytes again, also with `TZ=Asia/Tokyo`.
3. Lines of `TIMPR-DETAILS.md` to case ids: the table below.
4. Another reading of the fixtures: the section after it.
5. `node packages/intake-files/test/cases/status.ts` without `heavy`: 0.6 s. `status.ts heavy` alone: 4 s.

## Lines to cases

- B1: kind `xlsx-right`, `xlsx-missing`, `xlsx-wrong`, `xlsm`, `zip-right`, `zip-missing`, `zip-wrong`, `zip-office-folders`, `docx`, `ods`, `epub`, `jar`, `apk`, `empty-archive`, `empty-archive-named-xlsx`
- B2: kind `encrypted`, `encrypted-missing`, `encrypted-large`, `xls`, `xls-named-xlsx`; xlsx `encrypted`, `xls`; zip `encrypted-workbook-beside`
- B3: kind `text-*` (11), `picture`, `picture-named-csv`, `gif`, `program`, `pdf`, `pdf-named-csv`, `postscript`, `rtf`, `html`, `html-doctype`, `xml`, `many-controls`, `one-nul`
- B4: kind `csv-*`, `json-*`, `vcard-*`. E5 (kind only): `json-deep`
- D1: xlsx `three-sheets`, `hidden-and-empty`, `sheet-order`, `no-values`
- D2: xlsx `formulas`, `errors`, `texts`, `rich-text`, `character-references`
- D3: xlsx `dates-1900`, `dates-1904`, `durations`, `number-formats`
- D4: xlsx `merged-header-middle`, `merged-header-end`, `merged-data`
- D5: xlsx `doctype-laughs`, `doctype-outside`, `doctype-styles`, `doctype-utf16`; zip `doctype-workbook-beside`
- F1: zip `export-folders`, `names-outside`, `dots-in-names`, `utf8-names`, `cp437-names`, `json-keys`, `mixed-kinds`, `name-twice`
- F2: zip `other-extensions`, `pictures-between`, `nested-archives`, `bomb-in-nested-archive`, `export-folders`, `only-folders`
- F3: zip `unreadable`, `crc-wrong`, `crc-wrong-beside`, `ends-early-beside`, `method-unknown-beside`, `encrypted-entry`, `encrypted-entry-beside`, `encrypted-and-corrupt`, `corrupt-and-empty`, `only-pictures`, `only-folders`, `declares-10-beside`, `lying-workbook-beside`
- G1: every `-at` and `-over` pair of limits; zip `tables-with-workbook`, `cells-with-workbook`, `bomb-in-workbook`, `entries-5000`; limits `workbook-parts-*`, `workbook-parts-in-archive-*`
- G2: limits `rows-*`, `columns-*`, `cells-*` and their workbook, archive and json forms; xlsx `rows-over`, `padding-over`, `row-3000000`, `row-3000000-disguised`, `cell-zzzzz1`, `cell-xfd2`, `styled-to-the-end`; heavy `padding-default`, `row-1048576`, `rows-250001`
- G3: limits `caller-*`, `zero-*`, `larger-*`, `nan-columns`, `negative-columns`, `endless-columns`; heavy `bytes-over`, `archive-600mb-in-three`
- G4: zip `bomb-one`, `bomb-many`, `declares-10`, `declares-10-beside`, `declared-over`, `declared-sum-over`, `overlap-same`, `overlap-inside`, `ends-early-beside`, `crc-wrong*`; xlsx `sheet-declares-10`, `shared-crc`, `unpacked-over`; heavy `archive-*`, `sheet-400mb-*`
- G5: the runner refuses an error `detail` that is not one word, in every code case
- G6: limits `json-rows-*`, `json-values-*`; heavy `json-objects-50mb`, `json-arrays-50mb`, `json-values-50mb`, `json-keys-50mb`
- G7: xlsx `long-shared-text`; zip `characters-of-workbooks`; heavy `characters-40-billion`
- What TIMPRS02a left of A: A2 (width in Excel) xlsx `beyond-header`, `merged-header-end`, `gaps`, `header-values`; A3 xlsx `proto-sheets`, zip `names-outside`; A4 xlsx `beyond-header`; A5 xlsx `header-only`, zip `header-only`; A6 zip `same-names`, `names-taken`, `skipped-300`, xlsx `sheet-names-twice`; A7 xlsx `numbers`; A8 xlsx `long-texts`, limits `cell-chars-*`, `larger-cell-chars`
- C3 at 50 MB: heavy `commas-50mb`, `separators-30mb`

## Another reading

- `unzip -t` on every fixed xlsx and zip, and on the archives of the kind group: no error.
- A throwaway reader in Python's standard library (`python3 -I`, own directory parser, `xml.etree`), written from `TIMPR-DETAILS.md` outside the repository, was put to all cases of kind, xlsx, zip and limits: 217 of 217 agree. I had written the expectations before, so this shows they follow from the details, not a blind opinion. Its first run differed in one case (`sheet-names-twice`): the reader lacked the renaming of A6; the expectation stayed. It takes the cells of a vCard in a zip from the expectation.
- The same reader agrees with 12 of 12 heavy cases that are not JSON; the four JSON ones were only counted (16,600,001 pairs each in three, 4,000,001 top-level keys in the fourth).
- `openpyxl` read the values of the honest workbooks as expected; LibreOffice opened eleven of them. LibreOffice found one fault, now fixed: a shared formula without its master cell. LibreOffice shows serials 1 to 60 of 1900 one day earlier; `openpyxl` and D3 agree with the expectation.
- Lying archives, headers against unpacked bytes by a script: each lies as its name says and in nothing else (for example `declares-10`: declares 10, holds 3,000,006; `overlap-inside`: bytes 48 to 172 and 117 to 172). `unzip` calls both overlaps a possible zip bomb. `file` names the compound files "CDFV2 Encrypted" and "CDFV2 Microsoft Excel".

## For later steps

- **TIMPRS04**: `read-excel-file` drops characters written as a number beyond U+FFFF (`&#x1F600;`), because `decodeEntities` of `saxen` does; the raw character is kept. Case `character-references` needs such references replaced in the parts before the library reads them.
- **TIMPRS04**: the library throws for the whole file on `bad-values`; the bad cells must be blanked before. The other honest workbooks, `no-references` and `prefixed-tags` too, load in it.
- **TIMPRS04**: `row-3000000` and `row-1048576` expect `too_many_cells`, not `too_many_rows`: the gap counts as grid (brief of TIMPRS04, line in `docs/DECISIONS.md`).
- **TIMPRS06**: `names-taken` needs final table names after all entries are read (A2: a later `a_2` is respected), in the notices too.
- Not covered on purpose, in `docs/DECISIONS.md`: serial 0 in a day format of 1904, a `.docx` inside a zip, UTF-16 without a mark in pure ASCII, a zip entry of only empty rows. `maxCellChars` negative, fractional or text has no case, because the protected `fixtures.test.ts` holds expected cells against the limit as given; `budget.test.ts` of TIMPRS03a should cover it.
- Rule 14: the makers use the installed `fflate` and `node:zlib`. No search was made: the brief allows no new package, and what is written by hand are false headers and one small compound file. Nothing was copied, so `THIRD_PARTY.md` has no new row.

Deviations:

- `test/make/binary.ts` is an extra module (a picture and the office containers), used by two groups.
- Honest archives of 400 and 600 MB are written by `archive.ts` from repeated packed pieces, not by `fflate`, which would hold them unpacked in memory.
- The heavy workbook of 40 billion characters is 40 kB, not 1 MB.

Skipped: none.
