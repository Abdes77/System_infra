STATUS: DONE

# TIMPU1S04 · The contract of a reader, the kind of a document, and pasted text

## Done when

- **`kind.test.ts`** (45 tests, 0.4 s alone): on `kind.ts` itself one case for each of PDF, Word, JPEG, PNG, WebP, GIF, HEIC, HEIF, AVIF, TIFF, spreadsheet, zip, old `.doc`, RTF, nameless bytes; 22 texts with and without a hint; NUL bytes with and without a UTF-16 mark; the kind of every made-up document; the encodings. Through `readDocument`: aborted, no bytes, too many bytes and two wrong `resume` with a runner that throws when it is started; one text document; a `resume` for a text.
- **`text.test.ts`** (24 tests, 1.6 s alone): tab, `;`, `|`, comma; the comma's rule both ways; two lines only; uneven parts below, above and between; quotes; UTF-8, UTF-16 and windows-1252 (`€`, `ö`) through the process (UTF-16 BE and marks in `kind.test.ts`); `maxChars`; CR LF, CR and LF. The collector and `columns.ts` too: going on from a `resume`, cuts, names.
  - Printed: `Text of 5,000,000 characters: 1150 ms, event loop held 18 ms` (859 ms and 20 ms in another run).
- **Made-up documents of format `text`** (`text-21`, `text-22`): no found table, so no wrong cell; every expected value stands at its expected line and characters.
- **How a reader is added**: below.
- **Gate commands**, each exit 0: `guard` (nothing out of bounds), `tests` (Test time: 9.0 s of 100 s for 9 files), `verify --only typecheck`, `lint`, `check`.

Verify: exit 0 in 1458.3 s

This is the second run on the final code. The first had one red test of another package, `packages/server-admin/test/plans/billing-policies.test.ts` "edits default with the values it has": the list of all plans grew by one (`pubdc5caa25ad6a`) between its two reads, so another test file on the same database most likely made it. This step touches nothing there; the file alone passes (9 of 9). An earlier run stopped at once at lint, on the format of `collect.ts`, which was repaired.

Measured by hand, not tests: 60,000 random texts through `readHere` in the test's own process: 12,116 tables, every cell at its place, every line given once; no exception of `kindOf` on about 3,500 damaged files and 20,000 random byte strings. Files of 26 MB made of one-character lines, of two-character rows, of blank lines or of one line: 0.4 to 2.0 s, the parent held at most 35 ms.

## How a reader is added

1. Write `src/<kind>.ts` with a `Reader` (`src/reader.ts`): `async ({ bytes, limits, resume, emit }) => Outcome`; put it into `READERS` in `src/core.ts`. `core.ts` has found the kind and called `emit.format`.
2. `const collect = new Collector({ emit, limits, resume })`, one for the document.
3. `collect.line({ text, page, role?, box? })` gives a line and returns its number; `collect.takeLine()` only takes a number.
4. `const t = collect.table({ header, page, name? })` names the columns (`header_renamed` comes by itself), then `collect.row(t, cells, places)`. More than `MAX_COLUMNS` (500) columns or a row of another width throws: check before.
5. `collect.notice({ code, page, count? })`; equal ones are added up by the parent. `text_cut` comes by itself; `collect.cut` says that nothing more is taken.
6. The methods are not async, so a parser's callbacks can call them. `if (collect.full) await collect.send()` in loops, and `await collect.send()` before each `emit.page` and at the end.
7. No answer: return `{ code }`. Whatever is thrown becomes `corrupt`. Never look at a clock.
8. A large parser: `await import('...')` inside the reader, not at the top of the file.
9. A text body: `decodeText(bytes)` of `kind.ts` gives `{ text, guessed? }`.
10. PDF: keep `rest: { numbers: collect.numbers, ... }` after `send`; a new `Collector` goes on from `resume.rest.numbers` and the cells of `resume`. A `TableHead` is plain JSON: kept in `rest`, `row` goes on with it (`continues`).

Deviations:
- `ReadContext.resume` has the type `ReadState | null`, not `DocResume | null`: it is the `resume` after the parent checked its shape, and a PDF's reader needs its members.
- A text table is stricter than the words of 10.1 in five places, each a line in `docs/DECISIONS.md`: only the first run of a block is a table (so 2, 3, 3, 3 parts is none, with `table_uncertain`); something must stand in two columns; the comma's rule covers every line of the block; a line end after a comma counts as a space; a comma that can be the one of a price ("Bulle 2,50") is none. Without the last a Swedish price list would give wrong cells.
- A Markdown table loses its frame of `|`, and its line of dashes is a line, not a row.
- `file-type` is believed only for the kinds with an answer. Seen here: "BMW parts" is `bmp` to it, "GIFT shop" `gif`, "solid oak" `stl`.
- `test/shapes.test.ts`: only the name `readDocument` was added.

Design gaps:
- `readDocument` has the runner as a second parameter; 10.1 has only `input`.
- 10.1 does not say what a text table without a header gives: its first line becomes the names of the columns, as in a CSV file. The caller must show the names to the person.
- 10.1 names no size of the page of a text: one page, kind `text`, 0 by 0.
- 10.1 does not say what `maxChars` counts: the characters of lines, cells and column names.
- A name of a column of over about 1,000,000 characters over 200,000 rows makes the answer too long (names go with every part): `unpacked_too_large`, not a cut.

Skipped: none.

Rule 14: the kind comes from `file-type` (installed, MIT), encodings from Node's `TextDecoder`. No CSV parser was looked for: the rule for a pasted table is the design's own (never a wrong cell, a place for each cell) and its splitting is a few lines; TIMPR reads CSV files. Nothing was copied, so `THIRD_PARTY.md` has no new row.
