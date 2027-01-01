# TIMPRS04: Excel

## Gate

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The full
`pnpm verify` takes 1,150 to 1,370 s, more than one shell call may last (600 s), so you run it once and last, like this:

    pg_ctlcluster 16 main start; mkdir -p .tmp; (pnpm verify > .tmp/timpr-verify.log 2>&1; echo "exit $?" >> .tmp/timpr-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpr-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpr-verify-TIMPRS04.json    # only after "exit 0"

Start no other `tools/verify.mjs` or `pnpm verify` while it runs (it empties `.tmp/verify`), and change no file outside `docs/` and your report after
it began, else run it again: the gate compares the times. A later attempt needs a run of its own. Report line: `Verify: exit 0 in <s> s`.
Never raise a limit, add a skip, retry, `only`, `todo`, `fails`, nor remove or loosen a test (`docs/HOWTO.md`, "Keep `pnpm verify` under its limit").

## Outcome

`readSource` reads an Excel workbook into one table per sheet with stored values only, and refuses a workbook that lies
about its size before the memory is used.

## Read

- `docs/design/part-40.md` 14.1, 14.2 (Excel); `autobuild/steps/TIMPR-DETAILS.md` A, D, G; the TIMPR section of `docs/DECISIONS.md`
- `packages/intake-files/src/`, `test/cases/xlsx.ts`, `autobuild/reports/TIMPRS03a.md`; `node_modules/read-excel-file` (types and the single-thread entry), `yauzl`, `saxen`

## Owns

`packages/intake-files/src/**`; new tests in `packages/intake-files/test/` beside the frozen ones.

## Do not change

- **Frozen, for the builder and the reviewer** (the check `frozen` compares with the commit of TIMPRS02b): `test/fixtures/`, `test/cases/`, `test/make/`,
  `test/make-fixtures.ts`, `test/fixtures.test.ts`, `autobuild/steps/timpr-checks.mjs`. If a case contradicts the design or `TIMPR-DETAILS.md`, change nothing there: finish everything
  else, then write `STATUS: BLOCKED` with the case id, what it expects, and the line it contradicts. The section "Accepted deviations" of `TIMPR-DETAILS.md` is no such contradiction.
- Never: `packages/intake` (another track builds it), `tools/`, `vitest.config.ts`, `package.json` at the
  root, any other package or app, `autobuild/` except your report. In the lists other chains also change
  (`pnpm-workspace.yaml`, `tools/checks/layout.mjs`, `tools/checks/pins.mjs`, `.dependency-cruiser.cjs`) lines are only added.
- Rule 14 of `autobuild/RULES.md`: use what exists. A package reads the format; we write only what no
  allowed package does. Nothing is copied or adapted from the projects `CLAUDE.md` forbids; a file or
  passage copied from anywhere else gets its `THIRD_PARTY.md` row, and its licence is one `CLAUDE.md` allows.

## Interfaces

- `src/xlsx.ts`: guard scan, then `read-excel-file` (single-thread entry, `trim: false`, numbers as raw text), then the text forms.
- `src` and `test/cases` run in plain `node` too (types are stripped): relative imports end in `.ts`, no
  `enum`, `namespace` or parameter property. Each test file's first line is `// @vitest-environment node`.
- Packages are imported statically (no `require`, `createRequire`): the hosted function is an esbuild bundle. A new one also goes in `test/packages.ts`.

## Limits before memory, for a workbook

A workbook is a zip whose parts are XML; both layers lie.

1. **The zip.** Declared sizes in the headers may be false. Unpack only through `src/archive.ts` (G4), each part against what is left of the budget; never let a library allocate by a declared size.
2. **Same bytes for guard and library.** `read-excel-file` opens the zip itself with another unpacker, which may pick another central directory than ours. Give it an archive rebuilt
   from our own unpacked and checked parts, and only the parts it needs (no pictures, macros, or other parts), stored without compression.
3. **The XML.** The library makes a grid as large as the highest row and column number: `<row r="3000000">` or a cell `ZZZZZ1` in a 1 kB file costs hundreds
   of MB. Before the library runs, scan each sheet with `saxen`: row and column numbers (also of cells without `r`), repeated or falling numbers, cells against `maxRows`, `maxColumns`, `maxCells`, and formula cells
   without a value. Wholly empty trailing rows and columns do not count as data, but a gap the library would fill does count against `maxCells`. Stop the scan at the first passed limit.
4. **Entities and repeats.** `<!DOCTYPE` in any part, whatever the encoding, is `corrupt` before any parser sees it. Repeated references to one long shared text are cut once and shared in memory, and the scan
   counts their characters each time (G7) before the library runs: 1 MB of workbook can give 40 billion characters.
5. Sheets are read one after another, each one's parts released before the next. If one bad cell makes the library throw for the whole file, a cell with an unreadable value becomes `null`, not an error, where the scan can tell.

## Dates, times and durations (D3)

`read-excel-file` gives a date for any cell in a date format and tells nothing of the format: `[h]:mm` of 27.5 hours comes back as `1900-01-01T03:30:00`. So the scan also reads the number formats (`xl/styles.xml`, built-in numbers 14 to 22 and 45 to 47 and the
workbook's own) and keeps the raw serial of date cells; the text comes from the serial by D3, not from the library's date.

## Memory of a full workbook

The plan measured 627 MB and 7 s for 250,000 rows by 20 columns with the bare package. No limit of the design refuses that file (it is exactly at `maxCells`), so it is read, and the limits stay as they are. Do not make it worse: release each sheet's XML before the next, and report the reading.

## Done when

- `node autobuild/steps/timpr-checks.mjs tests 4` exits 0 (`xlsx.test.ts` calls `describeCases('xlsx')`); `frozen`, `surface`, `bundle` and `shared` too.
- Own tests: the scan against each trick of 3 and 4; the rebuilt archive holds only the needed parts; dates at 1900 and 1904 edges; each number format of D3.
- No code evaluates or parses a formula; the text of `<f>` is never read into a result.
- The report gives time and peak memory (own process) of valid workbooks of 100,000 and 250,000 rows by 20 columns.

## Out of scope

`.xls`, `.ods`, styles, comments, charts. Zip bundles (TIMPRS06).
