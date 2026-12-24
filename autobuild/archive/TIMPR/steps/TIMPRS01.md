# TIMPRS01: Package skeleton, the packages chosen

## Gate

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The full
`pnpm verify` takes 1,150 to 1,370 s, more than one shell call may last (600 s), so you run it once and last, like this:

    pg_ctlcluster 16 main start; mkdir -p .tmp; (pnpm verify > .tmp/timpr-verify.log 2>&1; echo "exit $?" >> .tmp/timpr-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpr-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpr-verify-TIMPRS01.json    # only after "exit 0"

Start no other `tools/verify.mjs` or `pnpm verify` while it runs (it empties `.tmp/verify`), and change no file outside `docs/` and your report after
it began, else run it again: the gate compares the times. A later attempt needs a run of its own. Report line: `Verify: exit 0 in <s> s`.
Never raise a limit, add a skip, retry, `only`, `todo`, `fails`, nor remove or loosen a test (`docs/HOWTO.md`, "Keep `pnpm verify` under its limit").

## Outcome

`packages/intake-files` exists, is listed and fenced off, declares every name of the contract, and
`readSource` answers `unknown_format` to every input. Every npm package the track needs is chosen by trying
it on a real file, is in the catalog at an exact version, and its reason is in `docs/DECISIONS.md`.

## Read

- `docs/design/part-40.md` 13.1, 13.2, 14.1, 14.2; `autobuild/SPEC.md`; `autobuild/steps/TIMPR-DETAILS.md`
- `packages/stock/` (package shape, `test/imports.test.ts`), `packages/egress/tsconfig.json` (Node types)
- `tools/checks/layout.mjs`, `tools/checks/pins.mjs`, `tools/checks/licences.mjs`, `.dependency-cruiser.cjs`
- `packages/print/src/xlsx.ts`, `packages/server/src/files/detect.ts` (how fflate and file-type are used)

## Owns

`packages/intake-files/**`; added lines in the four shared lists and `pnpm-lock.yaml`; a new last section
`## Final build, track TIMPR` in `docs/DECISIONS.md`.

## Do not change

- Never: `packages/intake` (another track builds it), `tools/`, `vitest.config.ts`, `package.json` at the
  root, any other package or app, `autobuild/` except your report. In the lists other chains also change
  (`pnpm-workspace.yaml`, `tools/checks/layout.mjs`, `tools/checks/pins.mjs`, `.dependency-cruiser.cjs`) lines are only added.
- Rule 14 of `autobuild/RULES.md`: use what exists. A package reads the format; we write only what no
  allowed package does. Nothing is copied or adapted from the projects `CLAUDE.md` forbids; a file or
  passage copied from anywhere else gets its `THIRD_PARTY.md` row, and its licence is one `CLAUDE.md` allows.

## The packages: what the plan already measured (21 December 2026, Node 22.24)

Confirm each again on a real file of its format (made by you, in the scratch folder); read licence, last release and
dependencies from the npm registry. Take exact versions at least 14 days old. Name the code of the repo that is used instead of a package where there is one.

| Job | Take | Known faults the later steps work around |
| --- | --- | --- |
| Kind | `file-type` (catalog) | does not tell an encrypted workbook from an `.xls`: own look for the stream name |
| CSV | `csv-parse` 7.0.3 to parse (several row ends at once, `relax_quotes`, `relax_column_count`), `papaparse` 5.7.1 with `@types/papaparse` 5.5.2 to find the separator | `papaparse` alone takes one row end per file, so mixed `\r\n` and `\n` joins two rows; `csv-parse` does not find the separator. If one package alone does both, take one |
| Excel | `read-excel-file` 9.3.25, entry `read-excel-file/universal-single-thread`, and `saxen` 11 (its own XML reader) for the guard scan | trims by default (`trim: false`); no sign of a formula without a value; no limits: a 1 kB workbook with `<row r="3000000">` took 702 MB |
| vCard | your choice, see below | the design's `vcard4` 4.0.5 **reads version 4.0 only** and throws on 2.1 and 3.0; `vcard-utf8-parser` cannot be imported from ESM and is unmaintained |
| Encoding | `chardet` 2.2.0, `iconv-lite` 0.7.3 | UTF-16 without a mark is guessed wrongly |
| Zip | `yauzl` 3.4.0 with `@types/yauzl` 3.4.0 (`decodeStrings: false`, `validateEntrySize: false`, bytes counted by us); `fflate` (catalog) only writes archives | `fflate.unzipSync` believes the declared size, cuts a longer entry silently, checks no CRC, does not see encryption, and an entry called `__proto__` sets the prototype of its result |

**vCard.** Try `vcf` 2.1.2 (MIT, last release December 2023; it reads simple cards of 2.1, 3.0 and 4.0, wants `\r\n`, loses an escaped `\;`, does not decode
quoted-printable) on real cards of each version. Take it if TIMPRS05 can use it with a small wrapper. Only if no allowed package fits, the track writes a small property-line reader of its own (name, group,
parameters, raw value; about 100 lines) in TIMPRS05; then the `docs/DECISIONS.md` line names each package tried and where it failed.

**Loading.** `test/packages.ts` imports every chosen package statically, by the specifier the readers will use, and calls one function of each on a real sample.
The check `bundle` runs it in Node and again as an esbuild bundle like the hosted function's. A package that fails there is not chosen. (`csv-parse`, `papaparse`, `read-excel-file`, `saxen`, `chardet`, `iconv-lite`, `yauzl`, `file-type` and
`vcf` passed it for the plan.)

Try `yauzl` against `fflate` on: an entry that declares 10 bytes and unpacks to 400 MB, names `../x.csv`, `/etc/x.csv`,
`a\b.csv`, `__proto__`, and an encrypted entry. Write one `docs/DECISIONS.md` line per choice, one per replaced
package of design 13.2, and one for each new package (job, licence, date of release).

## Interfaces

- `src/table.ts`: `Cell`, `SourceTable`, `SourceBundle`, word for word as 14.1. `src/result.ts`: the types of 14.2 and
  `DEFAULT_READ_LIMITS` (frozen object). `src/read.ts`: `readSource`. `src/kind.ts`: internal
  `kindOf(bytes: Uint8Array, fileName?: string): Promise<SourceBundle['kind'] | ReadErrorCode>`, a stub answering `unknown_format`.
- Write the types member for member and the signature of `readSource` written out as in 14.1 and 14.2: `surface` compares the text with the design.
- `src/index.ts` exports by name: the values `readSource` and `DEFAULT_READ_LIMITS`, and the types of 14.1 and 14.2; nothing else.
- `package.json` like `packages/stock` with `dependencies` (all `catalog:`); `tsconfig.json` with `types: ["node"]`, `include: ["src", "test"]`.
- `.dependency-cruiser.cjs`: `'packages/intake-files'` in `folders`, `allowed` (empty list), `serverOnly`, and the
  `continue` line of the script-sdk loop as `packages/stock` has it. No package gets permission to import it; TIMPS adds `server`.
- `pins.mjs`: one `allowedMajor` line per new package with its use and licence.
- `src` and `test/cases` run in plain `node` too (types are stripped): relative imports end in `.ts`, no
  `enum`, `namespace` or parameter property. Each test file's first line is `// @vitest-environment node`.
- Packages are imported statically (no `require`, `createRequire`): the hosted function is an esbuild bundle. A new one also goes in `test/packages.ts`.

## Done when

- `node autobuild/steps/timpr-checks.mjs surface`, `bundle`, `shared` and `tests 1` exit 0. `surface` also proves that no folder may import the package, nor it any folder.
- `test/imports.test.ts` proves that `src` imports only relative paths inside `src`, `node:` modules and the packages of its own `package.json`.
- A test proves `readSource` answers `unknown_format` for any bytes and `DEFAULT_READ_LIMITS` equals 14.2.
- Every chosen package is in `dependencies` and the catalog; `pnpm check` (licences, pins, layout, dependency rules) passes.
- `docs/DECISIONS.md` holds the choices, with `vcard4` and its reason named.
- The report's `Packages:` list names, per job, the package or repo code used and the file it was tried on.

## Out of scope

Reading any format. Fixtures (TIMPRS02a and TIMPRS02b).
