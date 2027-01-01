# TIMPRS02b: Fixtures first: kinds, workbooks, archives and limits

## Gate

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run them yourself before you report. No full `pnpm verify` here: no code of the app changes and the later build steps run it.
Never raise a limit, add a skip, retry, `only`, `todo`, `fails`, nor remove or loosen a test (`docs/HOWTO.md`, "Keep `pnpm verify` under its limit").

## Outcome

The rest of the cases of Q40.30 exist: the kind of a file, Excel, zip, each limit, and the large inputs that are measured at the default limits. They fail until their step. After this step the cases are frozen.

## Read

- `docs/design/part-40.md` 14.1, 14.2; `autobuild/SPEC.md` Q40.21 to Q40.30; `autobuild/steps/TIMPR-DETAILS.md` (A, B, D, F, G: each line there needs at least one case)
- `autobuild/steps/timpr-checks.mjs` (`GROUPS`: the least number of cases; `red`)
- `packages/intake-files/test/` and `autobuild/reports/TIMPRS02a.md` (the runner and its interfaces: use them as they are)
- `packages/print/src/xlsx.ts` (how a workbook is written with fflate; do not import it)

## Owns

`packages/intake-files/test/**`; lines in the TIMPR section of `docs/DECISIONS.md`.

## Do not change

- Never: `packages/intake` (another track builds it), `tools/`, `vitest.config.ts`, `package.json` at the
  root, any other package or app, `autobuild/` except your report. In the lists other chains also change
  (`pnpm-workspace.yaml`, `tools/checks/layout.mjs`, `tools/checks/pins.mjs`, `.dependency-cruiser.cjs`) lines are only added.
- `packages/intake-files/src/**`: the readers come later. No package is added.
- The runner, `test/fixtures.test.ts` and the csv, vcard and json cases of TIMPRS02a (protected). `test/cases/index.ts` and `test/make-fixtures.ts` get your groups.
- Rule 14 of `autobuild/RULES.md`: use what exists. A package reads the format; we write only what no
  allowed package does. Nothing is copied or adapted from the projects `CLAUDE.md` forbids; a file or
  passage copied from anywhere else gets its `THIRD_PARTY.md` row, and its licence is one `CLAUDE.md` allows.

## Interfaces

- `test/make/` gets one module for zip archives written byte by byte where they must lie (headers, sizes, CRC, overlaps, flags), one for workbooks (parts as strings), one for the compound file of an encrypted workbook (512-byte sectors, streams `EncryptionInfo` and `EncryptedPackage`). Honest archives use `fflate`; deflate and CRC-32 come from `node:zlib`.
- `kind` cases: `expect` is the answer of the internal `kindOf(bytes, fileName)` of `src/kind.ts`, a kind or an error code; the group brings its own reader for `runCase`.
- `heavy`: hostile only, no `it`: inputs of up to 52 MB, or cases at the default limits. Each is `{ id, write: (path) => void, limits?, expect, maxMs?, maxPeakMb? }`; `write` runs in a process of its own, before the measured one. `status.ts heavy` runs them too, and so they fail against the stub like the others.
- `src` and `test/cases` run in plain `node` too (types are stripped): relative imports end in `.ts`, no
  `enum`, `namespace` or parameter property. Each test file's first line is `// @vitest-environment node`.
- Packages are imported statically (no `require`, `createRequire`): the hosted function is an esbuild bundle. A new one also goes in `test/packages.ts`.
- **No case may be slow.** A case is an `it` under vitest's 5 s, beside a full `pnpm verify`. So bombs and over-the-limit cases of rows, cells and bytes use lowered `limits` (for example `maxUnpackedBytes` 2 MB),
  `bytes()` of any case takes under 200 ms and returns under 12 MB (`fixtures.test.ts` asserts both, generously timed). Inputs that are only bad at the default limits belong to the group `heavy` of TIMPRS02b.

## Cases that must be there (besides those of Q40.30)

- **kind**: every kind with a wrong, a missing and a right name; `BMI;Name`, `MZ,Name` and `GIF,x` as CSV, also behind a mark; `.docx`, `.ods`; a picture, a PDF, HTML, XML, RTF; JSON scalar; broken JSON with and without `.json`; an empty archive; `.xls`; encrypted workbook.
- **xlsx**: three sheets, dates in both date systems, date-times, times, serials 0, 59, 60, 61 and a negative one, `[h]:mm` of 27.5 hours, numbers `0.1`, `1e21`, booleans, shared and inline text, rich text, formulas with and without values, error cells; a merged header in the middle and one that ends the row; a value beyond the last header; hidden and empty
  sheets, untrimmed text. Hostile: over the row limit; encrypted; `.xls`; cut-off; `<row r="3000000">`; cell `ZZZZZ1`; `<!DOCTYPE` with nested entities (billion laughs) and with an outside entity; a worksheet that declares 10 bytes and unpacks to more (`corrupt`); an honest one over a lowered `maxUnpackedBytes` (`unpacked_too_large`);
  one 100,000-character shared text used by many cells (G7); a sheet named `__proto__`; a missing workbook part; one bad cell value.
- **zip**: export with folders, csv with xlsx with vcf, a CSV named `.dat` and one without extension, nested archive, folder entries, same names with different extensions, a picture among tables. Hostile: a small archive with **honest** sizes that unpacks past the limit (`unpacked_too_large`), in one entry and as the sum of many; an entry **declaring 10 bytes** and unpacking past the limit,
  alone (`corrupt`) and beside a good table (a notice); a declared sum over the limit with little data; 5,000 entries; names `../x.csv`, `/etc/x.csv`, `C:\x.csv`, `__proto__`; overlapping entries beside a good table (whole file `corrupt`); wrong CRC beside a good table; encrypted entry;
  cut-off; a bomb inside a workbook inside the archive; tables of a workbook passing the shared budget; 300 skipped entries (A6).
- **limits**: for each of the eight members one case at the limit and one just over it, with lowered limits; and callers' limits that are larger, `NaN`, negative (G3).
- **heavy**, at least: 50 MB of commas as the header; 30 MB of separators in a data row; the padding bomb at the default `maxCells`; near 50 MB of `{}`, of `[]` and of top-level keys in JSON; an honest archive of 600 MB; a 400 MB sheet in a workbook in an archive with `maxUnpackedBytes` 10 MB; `<row r="1048576">` with `maxCells` lowered; 1 MB of workbook giving 40 billion characters.

## Done when

- `node autobuild/steps/timpr-checks.mjs red kind xlsx zip limits heavy`, `tests 2` and `surface` exit 0.
- `test/fixtures.test.ts` of TIMPRS02a passes unchanged over the new groups (exact answers, mutations, sizes, identical generation).
- Each line of `TIMPR-DETAILS.md` B, D, F and G is covered; the report lists line to case ids.
- Another reading of each fixture agrees with its expectation: open every honest xlsx and zip with `unzip -t` and Python (`-I`, `zipfile`), look into the workbooks' XML, and say so.
- `node packages/intake-files/test/cases/status.ts` without `heavy` ends within 60 s.

## For the reviewer

Before you open an expected result, derive it yourself from the input and `TIMPR-DETAILS.md`, then compare, and list every difference with who was right. These cases are frozen after you: for each lying archive, check with your own reading of the bytes that it lies as its name says.

## Out of scope

Readers; the generated damage and KIMP10's figures (TIMPRS07).
