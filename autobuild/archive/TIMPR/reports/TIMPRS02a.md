STATUS: DONE

The runner, 110 cases (csv 27 fixed and 10 hostile, vcard 19 and 9, json 21 and 24) and the 67 committed files (7,510 bytes together, the largest 561) exist. No full `pnpm verify` was run, as the brief says.

## Done when

1. `red`, `tests 2` and `surface` exit 0.
   - `node autobuild/steps/timpr-checks.mjs red csv vcard json`: `timpr red: 110 cases, failing until their step`, exit 0. 108 fail; json `no-object` and `no-table` pass because they expect the stub's `unknown_format`.
   - `node autobuild/steps/timpr-checks.mjs tests 2`: `timpr tests: 57 tests pass`, exit 0
   - `node autobuild/steps/timpr-checks.mjs surface`: `timpr surface: ok`, exit 0; `shared`: `timpr shared: ok`, exit 0
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
2. `describe('the case runner judges exactly')`: 16 tests pass. For every case the exact answer gives `null`, and each single mutation gives a reason:
   every cell, column name, table name and row (above 500 of a kind, 500 spread evenly; no case here is that large), a row, column, cell or table more or less, `kind`,
   every other code, a notice's code, count, table and detail, a missing, doubled and extra notice; for a code case every other code and a bundle.
   Thrown exceptions (late, at once, in `bytes()`) and answers of no known form are reasons too.
3. The same file proves the rest, walking over the groups of `index.ts`: generation into `.tmp/` is byte-identical and no other file is there; numbers, sizes and times; every expected bundle obeys 14.1; ids are unique.
   `node packages/intake-files/test/make-fixtures.ts .tmp/timpr-fx && diff -r .tmp/timpr-fx packages/intake-files/test/fixtures`: no output, exit 0. The slowest `bytes()` took 13 ms (`cell-10mb`).
4. Lines of `TIMPR-DETAILS.md` to case ids: the table below.
5. `docs/DECISIONS.md`, section `## Final build, track TIMPR`: nine lines TIMPRS02a, among them the accepted deviations.

## Lines to cases

- A1: csv `comma`, `empty-rows`, `quoted`; json `empty-rows`, `typed-values`
- A2: csv `header-clash`, `header-clash-more`, `header-empty`, `trailing-headers`, `trailing-headers-values`; json `name-clash`, `empty-key`. The width of a table in Excel: TIMPRS02b
- A3: csv `header-names`; vcard `proto-property`; json `proto-keys`, `proto-tables`. Sheet and entry names: TIMPRS02b
- A4: csv `uneven-rows`; json `union`
- A5: csv `header-only`, `no-bytes`, `only-empty-rows`; json `empty-table`, `empty-array`, `empty-object`
- A6: json `skipped-300`, `long-key`; csv `long-cells` (final name). Two tables of one name in a bundle need a zip: TIMPRS02b
- A7: json `numbers`, `big-ids`, `long-number`
- A8: csv `long-cells`, `cell-10mb`, `million-quotes`; vcard `soft-breaks-2mb`, `folds-2mb`; json `long-values`, `long-number`
- C1: csv `utf8-mark`, `utf8-no-mark`, `utf16le-mark`, `utf16be-mark`, `utf16le-no-mark`, `windows-1252`, `comma`; vcard `windows-1252`, `quoted-printable-no-charset`, `quoted-printable`, `utf16le-mark`; json `utf8-mark`, `utf16le-mark`, `utf16le-no-mark`, `array`
- C2: csv `comma`, `semicolon`, `tab`, `pipe`, `sep-line`, `one-column`
- C3: csv `columns-501`, `row-of-separators`, `cr-rows`, `mixed-rows`, `quoted`, `cut-in-quote`, `million-quotes`
- C4: csv `no-name`, `name-in-folders`, `formulas`
- E1: vcard `version-21`, `version-30`, `version-40`, `no-full-name`, `four-phones`, `phones-100000`, `groups`, `quoted-types`, `first-of-many`, `several-cards`, `lower-case`
- E2: vcard `birthdays`, `escaped`, `cut-off`, `cut-off-only`, `begin-without-end`, `unknown-version`
- E3: json `array`, `object-of-arrays`, `other-keys`, `not-objects`, `not-objects-in-key`, `no-object`, `no-table`, `empty-array`, `empty-object`, `no-name`, `text-name`
- E4: json `flatten`, `name-clash`, `typed-values`, `repeated-key`
- E5: json `deep-arrays`, `deep-objects`, `deep-closed`, `depth-1000`, `depth-1001`
- G1: the budget of a bundle and limits met exactly: TIMPRS02b, group `limits`
- G2: csv `rows-over`, `padding-bomb`, `columns-501`; vcard `rows-over`, `cells-over`; json `keys-501`, `sparse-rows`, `tables-over`
- G3, G4, G7: callers' limits, archives and workbooks: TIMPRS02b
- G5: the runner refuses an error `detail` that is not one word, in every code case
- G6: json `empty-objects-rows`, `empty-arrays-rows`, `rows-over-in-key`, `empty-objects-cells`, `empty-arrays-cells`, `top-level-keys`
- Without a line of their own: vcard `folded`, `lf-rows`; json `cut-off`

## Checks beside the suite

- Python's `csv` and `json` read all fixed csv and json files; the csv rows were compared by script (equal but for the cuts of `long-cells`), the json values and the vCard expectations by eye. Expected results were written first, from the documents; none was changed afterwards.
- `chardet` was run on the three Windows-1252 inputs only to see that the texts are long enough to be told apart: `windows-1252`, `ISO-8859-1`, `ISO-8859-1`, which C1 all decodes as Windows-1252.
- `describeCases` was tried in a temporary test file, since removed: 108 failed, 2 passed of 110, the same as `status.ts`.
- Rule 14: no search. The step holds test data and a judge of our own result type; nothing was copied.

## For the reviewer and later steps

- Readings chosen where the details are silent (all in `docs/DECISIONS.md`): `encoding_guessed` names the table when the file is one table; a CSV row is ragged against the header row's field count before trailing columns are dropped; a long detail is its first 200 characters; the order of notices of different codes is not judged.
- `utf16le-no-mark` holds umlauts on purpose: by C1 a UTF-16 file of ASCII letters alone is valid UTF-8 with NULs, and by B3 then no text. TIMPRS02b or TIMPRS03b may want to settle that.
- `JSON.parse` moves keys that are whole numbers (`{"10":1,"2":2}`) to the front, so "first-seen order" does not hold for them with that parser. No case covers it.
- `papaparse` needs `skipEmptyLines: 'greedy'` to find the separator of the short files here; without it the last row end counts as a row.
- For TIMPRS02b: a group goes into `test/cases/index.ts` and `test/make-fixtures.ts`. `Group.reader` is the group's own reader (for `kind`: answer a kind as a bundle with no tables), `Group.worker` marks `heavy`. `status.ts` runs a case with `write` through a process of its own; this path was tried by hand with a temporary group only, since no such case exists yet.

Deviations:

- `test/fixtures` holds the fixed files only; hostile inputs are made in memory by the same modules (10 MB files cannot be committed under 300 kB).
- `bytes()` under 200 ms is asserted on the best of five runs, because a full verify runs beside the test.

Skipped: none.
