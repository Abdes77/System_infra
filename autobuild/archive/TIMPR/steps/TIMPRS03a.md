# TIMPRS03a: The budget and the safe archive reader

## Gate

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The full
`pnpm verify` takes 1,150 to 1,370 s, more than one shell call may last (600 s), so you run it once and last, like this:

    pg_ctlcluster 16 main start; mkdir -p .tmp; (pnpm verify > .tmp/timpr-verify.log 2>&1; echo "exit $?" >> .tmp/timpr-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpr-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpr-verify-TIMPRS03a.json    # only after "exit 0"

Start no other `tools/verify.mjs` or `pnpm verify` while it runs (it empties `.tmp/verify`), and change no file outside `docs/` and your report after
it began, else run it again: the gate compares the times. A later attempt needs a run of its own. Report line: `Verify: exit 0 in <s> s`.
Never raise a limit, add a skip, retry, `only`, `todo`, `fails`, nor remove or loosen a test (`docs/HOWTO.md`, "Keep `pnpm verify` under its limit").

## Outcome

One budget object enforces every member of `ReadLimits`, and one archive reader lists and unpacks a zip without believing anything it declares. TIMPRS03b, S04 and S06 stand on both.

## Read

- `autobuild/steps/TIMPR-DETAILS.md` A2, A3, A6, A8, F1, G; `docs/design/part-40.md` 14.2; `autobuild/reports/TIMPRS01.md` (yauzl against fflate), the TIMPR section of `docs/DECISIONS.md`
- `packages/intake-files/src/`, `test/make/` (the lying archives: use them), `node_modules/yauzl`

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

- `src/limits.ts`: `effectiveLimits(partial)` (G3) and one mutable budget per read with `takeBytes`, `takeEntry`, `takeTable`, `takeRow`,
  `takeColumns`, `takeCells`, `takeCharacters` (G7), and what is left of each; passing a limit throws the internal `ReadStop(code)`, which only `readSource` catches.
- `src/notices.ts`: collects notices with the bound of A6. `src/names.ts`: A2 and A6. `src/cells.ts`: A7, A8.
- `src/archive.ts`: `openArchive(bytes, budget)` gives entries `{ name, encrypted, declared, ... }` and `unpack(entry, upTo?)`; `ReadStop` for a broken limit, `EntryFault('corrupt' | 'encrypted')` for one bad entry.
  `upTo` unpacks only the beginning, for the look at an entry's kind.
- `readSource` still answers `unknown_format`, now after `maxBytes`, and maps any exception.
- `src` and `test/cases` run in plain `node` too (types are stripped): relative imports end in `.ts`, no
  `enum`, `namespace` or parameter property. Each test file's first line is `// @vitest-environment node`.
- Packages are imported statically (no `require`, `createRequire`): the hosted function is an esbuild bundle. A new one also goes in `test/packages.ts`.

## Limits before memory, for an archive

- `maxBytes` on `bytes.length` before any copy. Entries are counted against `maxEntries` while the directory is listed, against real entries, not the number the end record declares (it may be false, and a file may hold two end records).
- **Declared sizes lie.** From the directory: overlap refuses the file, a declared sum over what is left refuses it (G4). Then unpack in pieces and stop at the first byte beyond the declared size: `corrupt`. Never allocate a buffer by a declared size alone. A wrong CRC-32 or an early end is `corrupt`.
- Names are bytes decoded by us (`decodeStrings: false`); the package's own name check must not refuse `../x.csv`. A name is a label: never joined to a path, never a key of a plain object.
- Repeated names are made unique in linear time (500 equal headers, 2,000 equal entries).
- A stream is destroyed when a read stops; no late error reaches the process.

## Done when

- `node autobuild/steps/timpr-checks.mjs tests 2`, `frozen`, `surface`, `bundle` and `shared` exit 0.
- `test/budget.test.ts`: `effectiveLimits`, each budget method at and over its limit, the bound on notices, names (`__proto__`, clashes), number and cell forms.
- `test/archive.test.ts`: each lying, overlapping, encrypted, cut-off and honest archive of the frozen makers gives the outcome of G4; false entry count, two end records, zip64 fields, data before the archive.
- A child process shows that a 400 MB bomb with `maxUnpackedBytes` 10 MB raises the peak by no more than a few tens of MB; the figures are in the report.

## Out of scope

The kind of a file, every format (TIMPRS03b and later).
