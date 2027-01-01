STATUS: DONE

Times and peaks: one read in a process of its own, on this machine; "+ MB" is the rise of `VmHWM` during the read. "Before" is `src` as the step found it, "after" the state left in the work tree. "Over 100 s" and "over 60 s" are reads I stopped. Runs differ by about 10 %.
Severity: high = a small or allowed file takes over 15 s or about 2 GB, or gives a wrong table; medium = over 5 s or 1 GB; low = the rest.

## Done when

### 1. Findings table; no finding of severity high is open

Tests are in `packages/intake-files/test/attack/`, unless another file is named.

| # | Severity | File that shows it | Before | Repair | After | Test |
|---|---|---|---|---|---|---|
| 1 | high | xlsx, `<v>` of 200,000 digits and an `x` (1.8 kB) | 16.7 s, quadratic | number pattern that reads digits in one way only (`xlsx-sheet.ts`) | 19 ms | workbook: "reads 300,000 digits that are no number in one pass" |
| 2 | high | xlsx, relationship `Target` of `a/../` many times (2.7 kB) | 25 s, again for each repeat | targets over 2,000 characters name no part; each is resolved once, at the end | 18 ms, `corrupt` | workbook: "refuses the long path...", "resolves the path of a part named again and again once" |
| 3 | high | xlsx, 100 entry names of 64 kB; 1,900 of them in a workbook in a zip (0.4 MB) | 6.1 s; over 60 s | names over 2,000 characters are not resolved; directory bytes counted | 0.1 s; 0.9 s | workbook: "looks for no part under a long name" |
| 4 | high | xlsx, one row of 495 cells of 100,000 `&amp;` (386 kB) | 17 s, +1,953 MB | texts over 1,000 characters are not written down and packed again; escapes are steps | 3.0 s, +125 MB, `too_many_cells` (`steps`) | workbook: "does not write long texts down again", "gives long texts to their cells..." |
| 5 | high | xlsx, one shared text of 100,000 characters as 499 headers of 9 sheets (5 kB) | 22 s, +890 MB | 10,000,000 characters of names in a read | 25 ms, `unpacked_too_large` (`names`) | workbook: "refuses a long text that is the name of many columns", "allows 10,000,000 characters..." |
| 6 | high | JSON, a long key over 499 inner keys, 60 tables (6 MB) | 65 s, +4,907 MB | the key is cut before it is joined; names counted | 81 ms, `names` | text: "are not copied for each key of the object below them" |
| 7 | high | JSON, 12,000 keys of 16,400 characters in a zip (258 kB); V8 hashes these by length alone | over 100 s | 50 different keys over 10,000 characters | 0.8 s, `too_many_cells` (`keys`) | text: "are read up to 50 of more than 10,000 characters" |
| 8 | high | vCard in a zip, 0.6 to 0.9 MB: blank lines, `a:` lines, folds, empty `TEL` | 20 to 37 s, up to +3.3 GB | 10,000,000 lines; cheap look for a boundary; ASCII text held once; finding 12 | 13 ms, `text` | text: "are read up to 10,000,000 in all, of ...", "are refused in a file of 11 MB" |
| 9 | high | vCard, unknown charset in a zip; the same in 51 MB; base64 of nothing | over 100 s; 12.7 s; 42 s, +3.3 GB | charset looked up without an exception; 4,000,000 values decoded by themselves | 4.2 s, `values` (largest zip allowed); 2.3 s; same limit | text: "is looked up a million times...", "is applied to 4,000,000 values" |
| 10 | high | zip of 1,990 pages or files of random bytes (0.65 / 28 MB) | 24.8 / 42.6 s | documents told apart before decoding; after 250 guesses the encoding is guessed from 4 kB | 0.36 / 0.46 s | text: "is guessed from less of a file...", "is not guessed for a page or a document" |
| 11 | high | CSV, `sep=` with half a surrogate pair, then 20 MB of U+FFFD | one row of 10 million fields (`maxColumns` passed by), +658 MB | half pairs become U+FFFD before the separator is looked for | 56 ms, `too_many_columns` | text: "is no half of a character" |
| 12 | high | zip with one text of 500 MB (0.6 MB): one CSV cell; quotes | 9.6 s, +3,827 MB; 11.6 s, +3,350 MB | 200,000,000 bytes of text files in a read, checked against the declared size first; long fields shortened before `csv-parse`; an unpacked entry held once, not twice | 13 ms, `text`; 200 MB of text: 1.6 s, +510 MB | any: "are read up to 200,000,000 bytes in all", "are refused by the size they declare..."; text: "%s is cut before it is parsed", "gives the same rows as the parser alone..."; `archive.test.ts`: upper bound of 150 MB for 100 MB |
| 13 | high | xlsx, 450 million line ends written `\r` in 30 cells (440 kB) | 34.7 s, +1,109 MB | line ends replaced without a regular expression; each is a step | 2.3 s, +329 MB, `steps` | workbook: "counts line ends that are written as one" |
| 14 | medium | xlsx, 120 million `<x/>` (G12) | see 2 below | G12 | | `test/costs.test.ts` |
| 15 | medium | CSV in a zip, rows without a value | 12.2 s | lines counted; pieces without a quote split without `csv-parse` | 13 ms, `text` | text: as 8 |
| 16 | high | xlsx, escaped characters `&lt;`, `_x0041_`, in cells and shared texts | 11.7 to 15.2 s | 80,000,000 steps | 2.2 to 3.8 s, `steps` | workbook: "counts %s", "counts the characters a workbook escapes in its own way" |
| 17 | medium | xlsx, attributes of `<row>`, `<c>`, `<Relationship>`; 1,000 in one tag | 6.3 to 13.5 s | steps | 2.7 to 4.2 s, `steps` | workbook: "counts %s" |
| 18 | medium | xlsx, a comment after each letter | 5.4 s | steps | 3.4 s, `steps` | workbook: "counts %s" |
| 19 | medium | zip, 64 kB of extra fields for each entry of nested workbooks (0.5 MB) | 8.0 s | 50,000,000 bytes of directories in a read | 1.2 s, `too_many_entries` | any: "is read up to 50,000,000 bytes...", "counts extra fields and comments too" |
| 20 | medium | JSON, 40 MB of `1e300` | +1,378 MB | characters given out are counted, as for a workbook (G7) | +666 MB, `unpacked_too_large` | text: "count with all the characters they give" |
| 21 | low | xlsx, relationship type of slashes | 5.7 s | read from its last slash | 1.3 s | none of its own: linear before and after, measured only |
| 22 | low | xlsx, 1,990 sheet names of 100,000 characters (0.65 MB) | +237 MB | sheet names count as names | 0.1 s, `names` | workbook: "refuses long names of many sheets" |
| 23 | low | CSV, JSON, vCard with `maxCellChars` 0 or 1 and an emoji: the cell was `""`, neither text nor `null` | wrong shape | `null`; a row of only such cells is left out, as in a workbook already | right shape | any: "is empty in %s, not the empty text..." |

Attacked without a finding: `__proto__`, `constructor`, `toJSON`, `then` as header, key, sheet and entry; `Object.prototype` after each; paths with `..`, drive letters, NUL and right-to-left marks; `<dimension>`, `spans` and merges of all cells; DTD in UTF-16 and after a comment; reads at the same time; bytes changed by the reader; formulas and links. Tests for these are in `any.test.ts` and `workbook.test.ts`.
Measured in the scratch folder only, all without a slow read, a late error or an exception:

- 7,968 workbooks and zips with single fields of their headers overwritten, zip64 records, two end records and data before the archive.
- 649 texts of 20 MB of one repeated piece (slowest 1.3 s) and 1,144 workbooks with one repeated piece in a place of the sheet (slowest 1.3 s).
- 60,000 signatures with noise through `file-type`; 4,900 odd number formats (0.4 s); the 328 cases of the case list that need no file written, under `node --permission` without the right to write or start a process and with network calls trapped: all as expected, 0 calls.
- Old and new code side by side: 15,000 damaged copies, 15,000 generated sheets, and 30,000 generated texts each of JSON, vCard and CSV. The results are the same except for finding 23.

### 2. G12

Counted in `src/limits.ts` (`takeElements`) and `src/xml.ts`, tests beside those of G8 in `test/costs.test.ts` ("elements of a workbook of any name": 40,000,000 are read, one more is refused, over all parts and over two workbooks in a zip). Line in the TIMPR section of `docs/DECISIONS.md`.

120 million `<x/>`, 601,615 bytes: before 6.9 to 7.5 s, +24 to 26 MB, read; after 2.4 s, +24 MB, `too_many_cells` (`elements`). 39.9 million are still read, in 2.4 s.

### 3. Checks of the track

    node autobuild/steps/timpr-checks.mjs tests 7   exit 0  1069 tests pass; fixed 144 of 144, hostile 200 of 200, damaged 2000, slowest 25 ms, peak 116 MB
    node autobuild/steps/timpr-checks.mjs frozen    exit 0  ok
    node autobuild/steps/timpr-checks.mjs surface   exit 0  ok
    node autobuild/steps/timpr-checks.mjs bundle    exit 0  10 packages load and run bundled
    node autobuild/steps/timpr-checks.mjs shared    exit 0  ok
    node tools/verify.mjs --only typecheck          exit 0
    node tools/verify.mjs --only lint               exit 0
    node tools/verify.mjs --only check              exit 0

Verify: the full `pnpm verify` was not run; the brief asks for it only when code outside `packages/intake-files` changed, and none did.

### 4. Suite within 30 s alone

`pnpm exec vitest run packages/intake-files`: 22 files, 1,069 tests pass, 24.96 s (1,009 tests, 24.3 s before the step).

### 5. `autobuild/FABLE_OWED.md`

The row is added. Git belongs to the orchestrator, so "where the commits are" names the commits "TIMPRS08" on `claude/final-build-timpr`; put the hashes there if you want them.

### 6. Extra seeds

Run in the scratch folder on the final code through `measure` of `test/damage/measure.ts`, 20,000 damaged copies each:

| Seed | Bad | Slowest | Peak |
|---|---|---|---|
| 11 | 0 | 32 ms | 138 MB |
| 424242 | 0 | 31 ms | 138 MB |
| 987654321 | 0 | 28 ms | 139 MB |

Nothing fell, so nothing was repaired from them. None of the findings above came from damaged copies: these start from small files and stay small, so they cannot show what a file made to be slow does.

The harness itself, in a copy of the package with a broken `readSource` for some lengths of file: unbroken 0 failures; 5.5 s of waiting 17 failures (16 damaged, 1 hostile); 600 MB held 17; an error thrown late 17; its own errors let through 9. KIMP10 does catch slow, fat and throwing readers.

### 7. Left open

- **medium, valid files near `maxCells` take over 5 s.** 250,000 rows of 20 mixed cells (27.6 MB) 13.5 s, against 12.8 s before the step; 4.6 million ISO dates (0.9 MB) 12.7 s, +555 MB; 4.6 million numbers (0.7 MB) 7.4 s, +550 MB. The time is linear in cells the design allows, mostly in `read-excel-file` and the parser. Only a lower `maxCells` helps, which a caller can pass; the default belongs to design 14.2.
- **medium, over 512 MB for some small files within all limits.** 1.7 million cells of `1e300` (146 kB) +1,126 MB: they give out nearly the 500 million characters G7 allows. 200 MB of two-column CSV in a zip +957 MB. A caller with less memory passes a lower `maxUnpackedBytes`.
- **low, 4 million vCard values with an unknown charset** take 4.2 s, close to 5 s on a slower machine.
- **low, NUL and lone surrogates** stay in cells of JSON and workbooks as the file has them. PostgreSQL refuses NUL in text, so whoever stores the bundle (TIMPP) must handle them.
- **low, `jsonNumberText` in `src/cells.ts`** is used only by tests; removing it would remove tests.

### Rules (attack 10)

`pnpm check:licences`: ok, 823 packages. The ten packages of the readers and all they bring are MIT, ISC or BSD-3-Clause, and none has an install script. The step copied nothing. `git log -p` of the tests since TIMPRS02b: the lines removed are tests of the state before a reader existed, helpers moved to a shared file, and bounds replaced by lower ones; no test was loosened.

## Deviations:

- **New fixed limits beyond G12.** The brief asks to close what takes over 5 s, and these files are within every limit there was. All are lines in `docs/DECISIONS.md`: 80,000,000 steps of XML; 200,000,000 bytes of text files; 10,000,000 lines; 4,000,000 decoded vCard values; 50 long JSON keys; 10,000,000 characters of names; 50,000,000 bytes of archive directories. They only refuse more, use existing codes, and the types of 14.1 and 14.2 are as they were. **For the chain session:** the one a real file may meet is the 200 MB of text in a zip, below the 500 MB of `maxUnpackedBytes`. They belong under "Accepted deviations" of `TIMPR-DETAILS.md`, which I may not edit.
- **Existing tests changed.** `budget`, `costs`, `text` and `xlsx.test.ts` pass the new arguments and list the new counters; `archive.test.ts` got one upper bound more. No expectation was loosened.
- **The repairs were not reviewed by someone else.** I reviewed the package and wrote the repairs, some 450 changed lines in `src`.
- The step was interrupted once by an API error and a restart of the container. All checks above ran again after it, on the final code. The "after" figures of findings 1 to 22 come from the last full round before it; after that only finding 23, the cost of an escape and the check of an ISO date changed.
- `autobuild/state.json` was already changed when the step began and was not touched.

## Skipped:

None. The step has no live check.

Rule 14: no search; nothing generic was written, no package added.
