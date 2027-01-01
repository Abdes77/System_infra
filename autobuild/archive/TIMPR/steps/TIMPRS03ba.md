# TIMPRS03ba: The kind of a file, and CSV

## Start here: the code exists

This step continues TIMPRS03b, whose builder finished the code and met every "Done when" item, but whose full `pnpm verify` runs failed on time-limited tests of `packages/server` that are not this track's. Nothing in the code was found wrong. Since then `main` was merged into the branch: it holds the reviewed repair of `packages/server/test/isolation/print.test.ts`.

1. Apply the saved work: the newest patch of TIMPRS03b under `autobuild/failed/` (`git apply --3way`), then read `autobuild/failed/`'s or `autobuild/reports/`'s report of TIMPRS03b. Do not write the code again.
2. Check it against this brief, repair what you find, and run the step's checks.
3. Run the full `pnpm verify`. If it fails only on a test outside `packages/intake-files` that runs into its own time limit, run that file alone, then the full run once more. If it still does not end with exit 0, report BLOCKED with the readings: never write `Verify: exit 0` for a run that did not end so, and change nothing outside this step's ground.

If you make a shell run in the background, wait for it with a bounded loop and leave no process behind.

## Gate

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The full
`pnpm verify` takes 1,150 to 1,370 s, more than one shell call may last (600 s), so you run it once and last, like this:

    pg_ctlcluster 16 main start; mkdir -p .tmp; (pnpm verify > .tmp/timpr-verify.log 2>&1; echo "exit $?" >> .tmp/timpr-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpr-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpr-verify-TIMPRS03ba.json    # only after "exit 0"

Start no other `tools/verify.mjs` or `pnpm verify` while it runs (it empties `.tmp/verify`), and change no file outside `docs/` and your report after
it began, else run it again: the gate compares the times. A later attempt needs a run of its own. Report line: `Verify: exit 0 in <s> s`.
Never raise a limit, add a skip, retry, `only`, `todo`, `fails`, nor remove or loosen a test (`docs/HOWTO.md`, "Keep `pnpm verify` under its limit").

## Outcome

`readSource` tells the kind of every file and reads a CSV file of any dialect and encoding into a table.

## Read

- `docs/design/part-40.md` 14.1, 14.2; `autobuild/steps/TIMPR-DETAILS.md` A, B, C, E5, G and "Accepted deviations"; the TIMPR section of `docs/DECISIONS.md`
- `packages/intake-files/src/`, `test/cases/`, `autobuild/reports/TIMPRS01.md`, `TIMPRS03a.md`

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

- `src/detect.ts`: internal `detect(bytes, fileName, budget)` giving `{ kind, text?, json?, archive? }` or a code: what was decoded, parsed or listed to decide is handed on and done once.
  `kindOf(bytes, fileName)` in `src/kind.ts` is a thin wrapper that gives only the kind or code (the frozen cases call it). B1 lists the archive with `src/archive.ts`; `file-type` is asked only about bytes that are not text (B3).
- `src/text.ts`: bytes to text (C1), shared by CSV, vCard, JSON and zip entries. `src/csv.ts`. `src/json-scan.ts`: the scan of E5 and G6, one linear pass without recursion, run before `JSON.parse`; it also says whether an integer of more than 15 digits occurs (A7).
- `readSource`: kind, then reader. A kind not built yet answers `unknown_format` until its step. Anything thrown that is not a `ReadStop` or an `EntryFault` becomes `corrupt`.
- `src` and `test/cases` run in plain `node` too (types are stripped): relative imports end in `.ts`, no
  `enum`, `namespace` or parameter property. Each test file's first line is `// @vitest-environment node`.
- Packages are imported statically (no `require`, `createRequire`): the hosted function is an esbuild bundle. A new one also goes in `test/packages.ts`.

## Limits before memory, for CSV

- **One huge row.** The parser's row callback comes only when the row is complete: `csv-parse` built one row of 50 million fields from 50 MB of commas (10.5 s, 766 MB) before it said anything. So the number of fields of a row is bounded **while it is read**: a linear pre-scan that respects quotes the way the parser does, or a parser option that stops inside the row. Over `maxColumns` the file is refused (C3). Prove that the scan and the parser agree on the quote cases.
- Rows are taken one at a time and the parser is stopped at the row that passes a limit; never parse all, then count.
- `maxCells` counts rows times header columns **before** a padded row is built (500 headers and 250,000 one-cell rows are 125 million cells).
- A long cell is cut as its row arrives, and the cut copy must not keep the 10 MB text alive (a slice of a string can hold its parent: copy it).
- The separator and the encoding are guessed on a bounded part that includes the first bytes beyond ASCII. No regular expression that can backtrack runs over the file.

## Done when

- `node autobuild/steps/timpr-checks.mjs tests 3`, `frozen`, `surface`, `bundle` and `shared` exit 0: `kind.test.ts` and `csv.test.ts` call `describeCases('kind')` and `describeCases('csv')`.
- `node packages/intake-files/test/cases/status.ts heavy` passes its CSV cases; their time and peak memory, each alone in a process, are in the report.
- Own tests: encodings, `json-scan` (strings, escapes, depth 1,000 and 1,001, each count of G6), scan against parser on quotes.
- The 10 MB cell and the million quotes each end in under 2 s and are measured in the report.

## Out of scope

The other readers; the generated damage.
