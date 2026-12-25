# TIMPRS06: Zip bundles

## Gate

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The full
`pnpm verify` takes 1,150 to 1,370 s, more than one shell call may last (600 s), so you run it once and last, like this:

    pg_ctlcluster 16 main start; mkdir -p .tmp; (pnpm verify > .tmp/timpr-verify.log 2>&1; echo "exit $?" >> .tmp/timpr-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpr-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpr-verify-TIMPRS06.json    # only after "exit 0"

Start no other `tools/verify.mjs` or `pnpm verify` while it runs (it empties `.tmp/verify`), and change no file outside `docs/` and your report after
it began, else run it again: the gate compares the times. A later attempt needs a run of its own. Report line: `Verify: exit 0 in <s> s`.
Never raise a limit, add a skip, retry, `only`, `todo`, `fails`, nor remove or loosen a test (`docs/HOWTO.md`, "Keep `pnpm verify` under its limit").

## Outcome

`readSource` reads a zipped export: each entry of a kind the package knows becomes tables, everything else is named in a notice, inside one shared budget.

## Read

- `docs/design/part-40.md` 14.2 (Zip); `autobuild/steps/TIMPR-DETAILS.md` A5, A6, B, F, G; the TIMPR section of `docs/DECISIONS.md`
- `packages/intake-files/src/` (`archive.ts`, `limits.ts`, `read.ts`), `test/cases/zip.ts`, `autobuild/reports/TIMPRS03a.md`, `TIMPRS04.md`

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

- `src/zip.ts` on `src/archive.ts`. Each entry goes to the same internal readers `readSource` uses, with the same budget object: unpacked bytes, tables and cells are one sum over the archive and the workbooks in it.
- `src` and `test/cases` run in plain `node` too (types are stripped): relative imports end in `.ts`, no
  `enum`, `namespace` or parameter property. Each test file's first line is `// @vitest-environment node`.
- Packages are imported statically (no `require`, `createRequire`): the hosted function is an esbuild bundle. A new one also goes in `test/packages.ts`.

## Limits before memory, for an archive

- `src/archive.ts` already counts entries, refuses overlap and a declared sum over the budget, and stops a lying entry at its declared size (G4). Use it; add no second way to unpack.
- Whole file or one entry: a broken limit and an overlap refuse the whole file; a wrong size, wrong CRC, unknown method, encryption or unreadable content is a notice on that entry (F3).
- One entry is unpacked, read and released before the next. The kind comes from the content, whatever the extension (F2): look at the beginning first (`unpack(entry, upTo)`), so that a picture or a nested archive is not unpacked to its end.
- **A workbook inside** has its own zip and its own lies: `openArchive` runs on it with what is left of the budget; its bytes count again when unpacked. A zip in the zip is not opened, whatever its extension says: look at the signature.
- **Names are labels.** `..`, `/etc/x.csv`, `C:\x.csv`, backslashes, NUL and control characters, `__proto__`: no path is joined, resolved or opened, and no name is a key of a plain object. The package has no
  import of `node:fs`; a test proves it.

## Done when

- `node autobuild/steps/timpr-checks.mjs tests 6` exits 0 (`zip.test.ts` calls `describeCases('zip')`); `frozen`, `surface`, `bundle` and `shared` too.
- Own tests: a limit broken in the second entry refuses the whole file; the budget is shared with a workbook inside; one damaged entry among good ones is a notice; an overlap among good ones refuses the file; 2,000 entries that are skipped stay within the bound of A6.
- `imports.test.ts` also refuses `node:fs`, `node:child_process`, `node:net`, `node:http`, `node:https` and `node:worker_threads` in `src`.
- No kind answers `unknown_format` because its reader is missing; the last trace of the stub is gone.

## Out of scope

Other archives (rar, 7z, tar, gz): `unknown_format`. Writing anything to disk.
