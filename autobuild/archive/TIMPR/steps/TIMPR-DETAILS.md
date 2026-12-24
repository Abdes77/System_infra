# Settled details of track TIMPR

Written with the plan, before any fixture. `docs/design/part-40.md` 14.1 and 14.2 win; this file settles
what they leave open, so that the fixtures and the readers follow one reading. The last section lists the only
places where it departs from the design on purpose: a case that follows one of those is **not** a reason for `STATUS:
BLOCKED`. A step that finds a line here impossible says so in its report under `Settled details:`. TIMPRS02a and
TIMPRS02b copy the lines a user of the package can notice, and the last section, into `docs/DECISIONS.md`.

## A. Every table (design 14.1)

- A1. The first row with at least one non-empty cell is the header. Rows before it and wholly empty rows
  after it are dropped without a notice. A cell is empty when it is missing or the empty text (also `""`
  in quotes); whitespace is text and is kept.
- A2. Header names: kept untrimmed; empty becomes `column_<n>` (n is the column's position from 1); a
  repeated one gets `_2`, `_3`, the first suffix whose result is used by no other header of the table,
  existing ones included (`a,a,a_2` gives `a,a_3,a_2`). Any change gives one notice `header_renamed` with
  the `count` of changed names. The width of a table: in **CSV** the field count of the header row, trailing empty fields included; in **Excel**
  the last column with a value in any row, the header or below it. Then trailing columns with neither a header nor any value are dropped.
- A3. Names (`__proto__`, `constructor`, `toString`, `hasOwnProperty`) are ordinary text: held in `Map`, `Set`
  and arrays only, never as a key of a plain object. The same holds for sheet names, JSON keys and zip entry names.
- A4. A row shorter than the table is padded with `null`. In CSV a longer row is cut; one notice `ragged_rows` per table with the
  `count` of rows that were short or cut. In Excel no row is ever cut and `ragged_rows` never occurs (a value beyond the header has its `column_<n>`). In JSON a missing key is normal and gives no notice.
- A5. A table with a header and no row is kept (`rows: []`). A table without a header row is dropped with
  `empty_table_dropped`. No table left, or 0 bytes: `empty`.
- A6. Table names are unique in a bundle by the rule of A2. A notice's `table` is the final name.
  `detail` is at most 200 characters and never holds a cell's value. Notices are bounded: of each code the first 100 of a read are given; the
  rest become one last notice of that code without `table`, `detail` `more`, `count` the number of notices left out.
- A7. A number is its shortest decimal that reads back to the same double, with `.` and never an exponent
  (`1e21` is `1000000000000000000000`; `-0` is `0`). A JSON integer written in digits beyond 2^53 keeps exactly its digits, also inside the JSON text of a
  deeper value (`12345678901234567890` and `9007199254740993` stay as they are: they are ids).
- A8. A cell longer than `maxCellChars` is cut to that many UTF-16 units, never through a surrogate pair:
  one `cell_cut` per table with the `count`. A column or table name is cut the same way and counted there.

## B. Kind (internal `kindOf(bytes, fileName)`)

- B1. A zip signature first: an archive whose content is an Excel workbook (`.xlsx`, also `.xlsm`; macros are
  never read) is `xlsx`; another office, OpenDocument, EPUB, JAR or APK container is `unknown_format`; any
  other archive is `zip`, whatever the name says. An empty archive is `empty`.
- B2. An old compound file (`D0 CF 11 E0`) holding a stream named `EncryptedPackage` (UTF-16LE) is
  `encrypted`; any other (an `.xls`) is `unknown_format`.
- B3. **Text is decided first**: bytes that decode by C1 without a NUL and with at most 1 % control characters (tab, line ends and form
  feed aside) are text, whatever `file-type` says: it matches two or three letters (`BMI;Name` is `image/bmp`, `MZ,Name` a program,
  `GIF,x` a picture to it). Only bytes that are not text ask `file-type`; what is then no zip and no workbook is `unknown_format`. Of text, these are
  `unknown_format`: a beginning of `%PDF-`, `%!PS`, `{\rtf`, or, after white space, `<` followed by a letter, `!` or `?` (HTML, XML).
- B4. Text, after the byte order mark and leading white space: `BEGIN:VCARD` in any case is `vcard`; text that
  parses as a JSON array or object is `json`; text beginning with `{` or `[` that does not parse is `json`
  (and ends `corrupt`) when the name ends in `.json`, else `csv`; a bare JSON scalar is `csv` unless the name ends in `.json`.

## C. CSV

- C1. Encoding: a byte order mark (UTF-8, UTF-16 LE and BE) decides. Without one the encoding is guessed: bytes valid as UTF-8 are UTF-8 (plain ASCII too);
  else UTF-16 by its NUL pattern, asked before `chardet` (`chardet` 2.2 answers ISO-8859-1 for it); else `chardet`. ISO-8859-1 is
  decoded as Windows-1252. A **CSV** without a mark always gives `encoding_guessed` (design 14.2, to the letter), `detail` the encoding in lower case (`utf-8`,
  `windows-1252`, `utf-16le`). vCard and JSON, for which the design names no notice, give it only when the guess is not UTF-8 or a 2.1 property names no charset for bytes that are not UTF-8.
- C2. The separator is the one of `,` `;` tab `|` that splits the first rows most evenly; a first line
  `sep=;` sets it and is not data. No separator found: one column.
- C3. A row of more than `maxColumns` fields, header or not, is `too_many_columns`. `\r\n`, `\n` and `\r` all end a row, also mixed in one file; inside quotes they are text. `""` is a quote.
  A quote left open at the end of a cut-off file ends with the file.
- C4. The name is the file name without folder and last extension; `table` without one. Nothing is evaluated: `=1+1`, `+1`, `-1`, `@x` stay text.

## D. Excel

- D1. Hidden sheets are read. Sheets come in workbook order. A sheet with no non-empty cell gives `empty_table_dropped`.
- D2. A formula cell gives its stored value; without one `null` and `formula_without_value` with the `count` per
  table. An error cell (`#N/A`) is `null`. Text is untrimmed; rich text is its text without phonetic runs.
- D3. A date or time is recognised by the cell's number format. In a format of days, months, years or hours: a whole serial is
  `YYYY-MM-DD`; with a fraction `YYYY-MM-DDTHH:mm:ss` (rounded to the second); from 0 to below 1 `HH:mm:ss` (0 is `00:00:00`). A format of
  elapsed time (`[h]`, `[m]`, `[s]`) gives the total as `HH:mm:ss` with as many hour digits as needed (27.5 hours is `27:30:00`, never a date; a negative one has a
  leading `-`). A serial that is no day (negative in a date format; 60 in the 1900 system) stays number text. Both systems (1900, 1904) are read. No zone is ever added.
- D4. A merged header cell gives its text to its first column; the others are empty, so `column_<n>` (A2), also when the merge ends the row. Merged data cells likewise keep only the first.
- D5. DTDs and entities: `<!DOCTYPE` in any part is `corrupt`; nothing is expanded or fetched.

## E. vCard and JSON

- E1. `full_name` is `FN`, else first and last name joined by a space. The first three `EMAIL` and `TEL` in file
  order; more are dropped and counted in one `ragged_rows` (`detail` `email or phone beyond the third`). `phone_n_type`: the types in
  lower case, file order, without `pref`, joined by `,`; `null` when none. `ORG` parts are joined by `, `. The first `ADR`, `URL`, `NOTE`; the street parts (box, extension, street) that are not empty joined by `, `.
- E2. `birthday`: `19960415` and `1996-04-15` give `1996-04-15`; a form without a year is kept as read. `\n`, `\,` `\;` `\\`, and `\:` of old Apple files, are
  unescaped after splitting. A card without `END:VCARD` at the end of the file is dropped with `ragged_rows`
  (`detail` `last card cut off`); if it was the only one, `corrupt`. A version other than 2.1, 3.0, 4.0 is read as 3.0.
- E3. JSON array: elements that are not objects are dropped and counted in `ragged_rows`; if none is an object,
  `unknown_format`; `[]` and `{}` are `empty`. Object: each key whose value is an array holding an object is a table; other
  keys give `entry_skipped` (`detail` the key; bounded by A6); none is a table: `unknown_format`. The table of an array is named like C4.
- E4. One level: `{a:{b:1}}` gives `a.b`; deeper values and arrays give their JSON text; an empty object is `null`. A flattened name equal to an
  existing key follows A2. `null` is an empty cell, `""` too (A1). A repeated key keeps its last value.
- E5. Text beginning with `[` or `{` that passes 1,000 levels of nesting is `json` and ends `corrupt`, whatever the name. Found by a
  scan that does not recurse, before `JSON.parse` (G6).

## F. Zip

- F1. Entry names: decoded as the archive says; `\` becomes `/`; the name is a label only. `..`, an absolute path, a drive letter and
  `__proto__` are read like any other. The table name is the entry path without its last extension. Text entries named by JSON keys: `<path>/<key>`.
- F2. Every entry is judged by its content (B), never by its extension: what is a kind of B is read, also from `x.dat` or `export`; the
  name is only the hint of B4. An entry that is no such kind gives `entry_skipped` (`detail` the name). An archive inside that is no workbook gives
  `nested_archive_skipped`. A folder entry is not noticed, but counts in `maxEntries`.
- F3. One entry that cannot be read (a wrong size or CRC-32, an unknown method, encrypted, empty, unreadable content) is `entry_skipped` with
  `detail` `<name>: <code>`. If no table is left the read ends as `encrypted` when an entry was, else `corrupt` when one was, else `empty`. A broken **limit** and an
  **overlap** (G4) always refuse the whole file.

## G. Limits

- G1. One budget per read, shared by a workbook inside a zip: unpacked bytes, tables and cells count over the whole
  bundle. `maxEntries` counts the entries of one archive, a workbook's own parts too. Exactly at a limit is allowed.
- G2. `maxRows` counts data rows, without the header. `maxCells` counts rows times columns, padding included, and is checked as the
  table grows, before padded rows are built. `maxColumns` counts the header's columns after A2, for JSON the union of keys.
- G3. `limits` may only lower: each member is the smaller of the default and the caller's whole number of at least 0; anything else
  (`NaN`, negative, larger, not a number) is the default.
- G4. Archives. Before anything is unpacked, from the directory: two entries sharing the same bytes (overlap) refuse the whole file as `corrupt`; a sum of the declared
  sizes over what is left of the budget is `unpacked_too_large`. While unpacking, in pieces, bytes are counted: unpacking stops at the first byte beyond the entry's **declared** size,
  and that entry is `corrupt`, as is one that ends early or whose CRC-32 differs. So `unpacked_too_large` is for honest sizes and
  sums, and a lying entry never unpacks more than it declared. For a part a workbook needs, `corrupt` refuses the workbook; for an entry of a zip F3 holds.
- G5. `detail` of an error is a fixed English word or a limit's name, never a package's own message or a value from the file.
- G6. JSON, counted by the scan of E5 before `JSON.parse`: the elements of the top array, or of each array directly under a key of the top object, over `maxRows` are `too_many_rows`;
  top-level keys over 50 times `maxTables` are `too_many_tables`; values inside the rows at any depth (each scalar, object and array; an empty row object
  counts as one) over `maxCells` are `too_many_cells`. (17 million `{}` in 52 MB cost `JSON.parse` 16 s and 1.6 GB.)
- G7. A workbook's cells may repeat one long shared text: the characters of its cells as given out, each repeat counted, over
  `maxUnpackedBytes` are `unpacked_too_large`; for a zip the workbooks in it are added up. (1 MB of workbook gave 40 billion characters.)
- G8. A workbook's elements that hold no value cost time too (49 million styled empty cells in 3 MB took 17 s, 80 million `<row/>` in 700 kB took 13 s). Counted over the whole read, whatever they hold:
  more than 5,000,000 `<c>` elements are `too_many_cells`, more than 5,000,000 `<row>` elements are `too_many_rows`. Fixed numbers, not lowered by the caller's `limits`.
- G9. JSON, in the same scan before `JSON.parse`: more than 200,000 **different** keys in the whole file are `too_many_cells` (4.5 million different keys cost `JSON.parse` 620 MB; repeated keys are shared
  and cost little, so only different ones are counted). The scan keeps bounded numbers for the keys seen, never the keys themselves; a hash clash may only count too few. Fixed, not lowered by `limits`.
- G10. A workbook that gives out nearly `maxUnpackedBytes` characters of different texts holds as many bytes: a valid file at a limit, measured in the near-limit list and not refused.
- G11. Over the whole read of a zip, not for each entry alone: more than 20,000 archive entries in all (the zip's own and those of every workbook opened in it) are `too_many_entries`, beside `maxEntries` for each archive (a 1.1 MB
  file with 4 million took 23 s); the JSON values G6 counts, and the different keys of G9, are added up over the entries, also of those that give no table (a 1.9 MB file took 7.7 s). 20,000 is fixed, not lowered by `limits`.
- G12. A workbook's other elements cost the same time as those of G8 (120 million `<x/>` in a sheet, 0.5 MB of file, took 7.0 s). Counted over the whole read, in every part of every workbook that is read, whatever the name: more than
  40,000,000 start elements in all are `too_many_cells`. That is eight for each cell of a full workbook (`<c>`, `<v>`, `<f>` and text need three or four). Fixed, not lowered by `limits`. G8 stays as it is, its header cells counted.
- G13. Built in TIMPRS08 and its review, over the whole read, fixed, not lowered by `limits` (the reasons and readings are in the TIMPR section of `docs/DECISIONS.md`): 80,000,000 steps of XML (`too_many_cells`); `maxBytes` bytes, the one number here a caller lowers (52,428,800 by default; 200,000,000 fixed until the review of 23 December 2026), of CSV, JSON and vCard
  files together (`unpacked_too_large`; only a zip can reach it); 10,000,000 lines of CSV and vCard (`too_many_rows`); 5,000,000 data rows of tables of text files, kept or not (`too_many_rows`); 10,000,000 fields of CSV behind the header (`too_many_cells`); 4,000,000 vCard values decoded by themselves and 50 different JSON keys of over 10,000 characters (`too_many_cells`); 10,000,000 characters
  of column and sheet names (`unpacked_too_large`); 50,000,000 bytes of archive directories (`too_many_entries`). Of a workbook's number formats the first 100,000 are read. The characters of JSON cells count for `maxUnpackedBytes` as in G7.
  The more bytes of a read went into guessing encodings, the less of each further file is looked at; nothing is refused for it.

## Accepted deviations from design 14.2

Kept on purpose, no reason for BLOCKED; TIMPRS09 reports them to the chain session, since TIMPK and TIMPS read the design.

1. HTML, XML, PostScript, RTF and PDF text is `unknown_format` (B3); the design's "otherwise CSV" would make a table of its lines.
2. JSON deeper than 1,000 levels is `corrupt` though it is valid (E5), and G6 refuses a file by its nested values and top-level keys, which are no cells and tables in the strict sense.
3. A CSV data row over `maxColumns` fields refuses the file (C3) where the design cuts longer rows; shorter excess is cut with the notice.
4. `maxUnpackedBytes` also bounds the characters a workbook gives out (G7).
5. A workbook with over 5,000,000 cell or row elements, empty ones included (G8), and a JSON file with over 200,000 different keys (G9) are refused.
6. A zip is refused when it and the workbooks in it hold over 20,000 archive entries together (G11).
7. A workbook with over 40,000,000 elements of any kind is refused (G12). The cells of the header count for G8, so a header and 250,000 full rows of 20 cells are refused though `maxCells` alone would allow them.
8. A read that passes a number of G13 is refused though each limit of 14.2 allows it; a real zip may meet the bound of its text files, together no more than `maxBytes`, a full workbook with a style, a reference and an escaped text in every cell the 80,000,000 steps.
9. `maxUnpackedBytes` also bounds the characters of JSON cells, in a file that is in no zip too (G13).
