# TIMPRS02a: Fixtures first: the runner, CSV, vCard and JSON

## Gate

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run them yourself before you report. No full `pnpm verify` here: no code of the app changes and the later build steps run it.
Never raise a limit, add a skip, retry, `only`, `todo`, `fails`, nor remove or loosen a test (`docs/HOWTO.md`, "Keep `pnpm verify` under its limit").

## Outcome

The case runner is proven to judge exactly, and every fixed and hostile file of CSV, vCard and JSON exists as data with its expected result, written
from the design and `TIMPR-DETAILS.md` before any reader exists. They fail today, visibly, and `pnpm verify` stays green.

## How failing cases live in a green suite

The cases are **data and a runner, not test files**: nothing under `test/cases/` is named `*.test.ts`, so
vitest does not collect it. `test/cases/status.ts` runs them in plain `node` and prints which pass; the gate requires that
they fail against the stub. The step that builds a format adds the small test file that turns that group on, and from
then on every case of the group is a real test in `pnpm verify`. No `skip`, `todo`, `fails`, `*.slow.test.ts` or entry in
`tools/contract-pending.json` is used, and no case is ever switched off again.

## Read

- `docs/design/part-40.md` 14.1, 14.2; `autobuild/SPEC.md` Q40.21 to Q40.30; `autobuild/steps/TIMPR-DETAILS.md` (A, C, E, G: each line there needs at least one case)
- `autobuild/steps/timpr-checks.mjs` (`GROUPS`: the least number of cases; `red`)

## Owns

`packages/intake-files/test/**`; lines in the TIMPR section of `docs/DECISIONS.md`.

## Do not change

- Never: `packages/intake` (another track builds it), `tools/`, `vitest.config.ts`, `package.json` at the
  root, any other package or app, `autobuild/` except your report. In the lists other chains also change
  (`pnpm-workspace.yaml`, `tools/checks/layout.mjs`, `tools/checks/pins.mjs`, `.dependency-cruiser.cjs`) lines are only added.
- `packages/intake-files/src/**`: the readers come later. No package is added.
- Rule 14 of `autobuild/RULES.md`: use what exists. A package reads the format; we write only what no
  allowed package does. Nothing is copied or adapted from the projects `CLAUDE.md` forbids; a file or
  passage copied from anywhere else gets its `THIRD_PARTY.md` row, and its licence is one `CLAUDE.md` allows.

## Interfaces

- `test/make-fixtures.ts [outDir]`: run with `node`, writes `<outDir>/<group>/<id>.bin` (default `test/fixtures`; the suffix keeps the formatter and git from touching the bytes; the name the reader sees is
  in the case). It calls one module per group, `test/make/<group>.ts`. Deterministic: fixed dates, no clock, no `Math.random`; nothing is downloaded. All committed files together stay under 300 kB,
  each fixed file under 20 kB (the damage of TIMPRS07 copies them 2,000 times). Tests generate into `.tmp/`, never over the committed folder.
- `test/cases/<group>.ts`: arrays `fixed` and `hostile` of `{ id, fileName?, bytes: () => Uint8Array, limits?, expect, maxMs?, maxPeakMb? }`; `expect` is `{ bundle, notices }` or `{ code }`.
  Expected results are written by hand from the documents, never by running a reader or a package. `maxMs` (default 5,000) and `maxPeakMb` (default 512) of a hostile case are frozen ceilings that TIMPRS07
  measures in a process of its own (Node with the packages loaded starts at about 62 MB): set 200 MB and 2,000 ms where a small input or a lowered limit makes more a fault.
- `test/cases/index.ts`: the static list of groups; `casesOf(group, side)`. TIMPRS02b adds its groups there.
- `test/cases/run.ts`: `runCase(case, reader = readSource): Promise<string | null>` (null when it passes, else why): deep and exact, every cell, column and table name, row, `kind`, notice, count and detail. A thrown exception is a failure, not a crash.
- `test/cases/status.ts [--count] [groups...]`: last line of output is one JSON line
  `{"groups":{"csv":{"fixed":{"total":n,"passed":[{"id","expect"}],"failed":[{"id","why"}]},"hostile":{...}}}}` (`expect` is the code expected, or `bundle`); with `--count` no case runs and both lists are empty. Exit 0 whether or not cases fail.
- `test/cases/describe.ts`: `describeCases(group)`: one `describe` named `fixed files: <group>`, one `hostile files: <group>`, one `it` per case. The later steps call it.
- `src` and `test/cases` run in plain `node` too (types are stripped): relative imports end in `.ts`, no
  `enum`, `namespace` or parameter property. Each test file's first line is `// @vitest-environment node`.
- Packages are imported statically (no `require`, `createRequire`): the hosted function is an esbuild bundle. A new one also goes in `test/packages.ts`.
- **No case may be slow.** A case is an `it` under vitest's 5 s, beside a full `pnpm verify`. So bombs and over-the-limit cases of rows, cells and bytes use lowered `limits` (for example `maxUnpackedBytes` 2 MB),
  `bytes()` of any case takes under 200 ms and returns under 12 MB (`fixtures.test.ts` asserts both, generously timed). Inputs that are only bad at the default limits belong to the group `heavy` of TIMPRS02b.

## Cases that must be there (besides those of Q40.30)

- **csv**: comma, semicolon, tab, pipe, `sep=`; Windows-1252; UTF-8 with and without mark; UTF-16 LE and BE with mark, LE without; `\r`, mixed row ends; quotes with separators, row ends and
  `""`; empty, repeated and clashing headers (`a,a,a_2`); trailing empty headers with and without values; headers `__proto__`, `constructor`; short and long rows. Hostile: 10 MB cell; cells starting `= + - @`; cut inside a quote; a million quotes; 501 columns; a data row of 100,000 separators after a normal header;
  padding bomb (500 headers, many one-cell rows) over a lowered `maxCells`; over a lowered `maxRows`.
- **vcard**: each version, several cards, folded lines, quoted-printable with ISO-8859-1 and soft breaks, groups (`item1.TEL`), escaped `\;`, quoted types, four phones, `\n` row ends. Hostile: cut-off; 2 MB of quoted-printable soft breaks; a property `__PROTO__`; `BEGIN` without end, many times.
- **json**: array, object of arrays, flattening, clash of `a.b`, union of keys, UTF-16, untypical numbers, two neighbouring 19-digit ids and one inside a deeper value. Hostile: 200,000 levels of `[` (without a `.json` name) and of `{"a":`; keys `__proto__`, `constructor`, `toString`, `toJSON`; cut-off; 501 keys spread over the rows;
  sparse rows over `maxCells`; many `{}` and many `[]` over lowered limits; 300 scalar keys beside one table (A6's bound on notices).

## Done when

- `node autobuild/steps/timpr-checks.mjs red csv vcard json`, `tests 2` and `surface` exit 0.
- `test/fixtures.test.ts`, `describe('the case runner judges exactly')`: for **every** case a fake reader returning exactly `expect` gives `null`; and for every case each single mutation gives a reason:
  one cell, one column name, one table name, one row more or less, the bundle's `kind`, a notice's code, its `count`, a missing and an extra notice; for a code case another code, and a bundle.
- The same file proves: generation into `.tmp` is byte-identical to the committed files and no other file is there; the numbers, sizes and times above; every expected bundle obeys 14.1; ids are unique. It walks over the groups of `index.ts`, so TIMPRS02b needs no change in it.
- Each line of `TIMPR-DETAILS.md` A, C, E and G6 is covered; the report lists line to case ids.
- `docs/DECISIONS.md` has the lines of `TIMPR-DETAILS.md` a user can notice and its "Accepted deviations".

## For the reviewer

Before you open an expected result, derive it yourself: read the input and `TIMPR-DETAILS.md`, write down the bundle or code, then compare. List every difference in the review report with who was right.
A wrong expectation found now costs a line; found later it costs a step.

## Out of scope

Readers; `kind`, workbooks, archives, `limits` and `heavy` (TIMPRS02b); the generated damage (TIMPRS07).
