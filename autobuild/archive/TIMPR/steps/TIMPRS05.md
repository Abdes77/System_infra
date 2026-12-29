# TIMPRS05: vCard and JSON

## Gate

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The full
`pnpm verify` takes 1,150 to 1,370 s, more than one shell call may last (600 s), so you run it once and last, like this:

    pg_ctlcluster 16 main start; mkdir -p .tmp; (pnpm verify > .tmp/timpr-verify.log 2>&1; echo "exit $?" >> .tmp/timpr-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpr-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpr-verify-TIMPRS05.json    # only after "exit 0"

Start no other `tools/verify.mjs` or `pnpm verify` while it runs (it empties `.tmp/verify`), and change no file outside `docs/` and your report after
it began, else run it again: the gate compares the times. A later attempt needs a run of its own. Report line: `Verify: exit 0 in <s> s`.
Never raise a limit, add a skip, retry, `only`, `todo`, `fails`, nor remove or loosen a test (`docs/HOWTO.md`, "Keep `pnpm verify` under its limit").

## Outcome

`readSource` reads an address book of version 2.1, 3.0 or 4.0 into the table `cards`, and a JSON file of the two shapes into tables.

## Read

- `docs/design/part-40.md` 14.1, 14.2 (vCard, JSON); `autobuild/steps/TIMPR-DETAILS.md` A, C1, E, G; the TIMPR section of `docs/DECISIONS.md`
- `packages/intake-files/src/`, `test/cases/vcard.ts`, `test/cases/json.ts`; `node_modules/vcf` if it was chosen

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

- `src/vcard.ts`, `src/json.ts`, both through the budget of `src/limits.ts` and the names of `src/names.ts`.
- `src` and `test/cases` run in plain `node` too (types are stripped): relative imports end in `.ts`, no
  `enum`, `namespace` or parameter property. Each test file's first line is `// @vitest-environment node`.
- Packages are imported statically (no `require`, `createRequire`): the hosted function is an esbuild bundle. A new one also goes in `test/packages.ts`.

## What to watch

- **vCard.** Use what TIMPRS01 chose (`docs/DECISIONS.md`): `vcf` behind a wrapper, or our own property-line reader. Whatever it is, do this yourself, in linear passes: unfold lines; join quoted-printable soft breaks (joining one by one costs quadratic time: 3 MB took 26 s in one package);
  accept `\n` and `\r\n`; hand on one card at a time, cut at `BEGIN:VCARD` and `END:VCARD`, so that `maxRows` and `maxCells` stop the read at a card and a bad card does not lose the others.
  Split structured values from the raw value, so that an escaped `\;` is kept; quoted types (`TYPE="voice,home"`) lose their quotes. The charset of a 2.1 property applies to that property only, so the file's bytes must still be there when it is decoded.
  A photo in base64 is dropped before parsing. Property names live in a `Map`.
- **JSON before `JSON.parse`.** `detect` already ran the scan of `src/json-scan.ts`: depth (E5), rows, top-level keys and values (G6). Nothing calls `JSON.parse` on text the scan has not passed: 52 MB of `[{},{},...]` cost 16.7 s and 1.6 GB there. `JSON.stringify` of deep values recurses too and is safe only after the scan.
- **JSON numbers.** Only when the scan saw an integer of more than 15 digits, parse with a reviver: Node's `context.source` gives the digits as written, `JSON.rawJSON` keeps them through `JSON.stringify` of a deeper value (both tried on Node 22.24). `lossless-json` (MIT) is the alternative if types or bundling get in the way.
- **JSON keys.** `JSON.parse` makes `__proto__` an own key, but copying it to a plain object sets the prototype. Read with `Object.entries` into a `Map`, never `obj[key] = value`, `Object.assign` or a spread of a parsed object; never read `value.constructor`, `value.toJSON` (a `toJSON` key must not be called) or test with `in`.
- **JSON memory.** The union of keys stops at `maxColumns` while it grows; rows times columns is counted against `maxCells` before a row array is built;
  JSON text of a deeper value is cut to `maxCellChars`.
- Looking up a key in the union is constant time, not a search through a list per cell.

## Done when

- `node autobuild/steps/timpr-checks.mjs tests 5` exits 0 (`vcard.test.ts`, `json.test.ts` call `describeCases`); `frozen`, `surface`, `bundle` and `shared` too.
- `node packages/intake-files/test/cases/status.ts heavy` passes its JSON cases, each measured alone in the report.
- Own tests: soft breaks of 1 MB and 4 MB grow linearly (compare counted steps or a generous ratio, not a tight clock); each JSON key trap; a `toJSON` key; neighbouring 19-digit ids, plain and nested.
- Reading leaves `Object.prototype` unchanged, proven after every hostile JSON and vCard case.

## Out of scope

Phone number formats, meaning of columns, photos.
