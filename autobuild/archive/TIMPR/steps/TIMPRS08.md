# TIMPRS08: Harden: independent review

## Gate

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run them yourself before you report. A full `pnpm verify` is asked only if you changed code outside `packages/intake-files`: then run it in the background to its end, copy `.tmp/verify/vitest.json` to `.tmp/timpr-verify-TIMPRS08.json` after `exit 0`, and write `Verify: exit 0 in <s> s`.
Never raise a limit, add a skip, retry, `only`, `todo`, `fails`, nor remove or loosen a test (`docs/HOWTO.md`, "Keep `pnpm verify` under its limit").

## Outcome

Someone who did not build the package has attacked it with files, and each hole found is closed with a test.

You did not see the work. Read the code first and the builders' reports only after your own list is written.
This review would have run on Fable; it runs on Opus at high by the owner's rule (`autobuild/CHAIN.md`, "Fable reviews wait for the owner").

## Read

- `packages/intake-files/src/**`, then `test/**`; `docs/design/part-40.md` 14.1, 14.2; `autobuild/SPEC.md`; `autobuild/steps/TIMPR-DETAILS.md`
- The source in `node_modules` of each package the readers call, as far as hostile bytes reach it

## Owns

`packages/intake-files/**`; lines in the TIMPR section of `docs/DECISIONS.md`; **one added line** in `autobuild/FABLE_OWED.md` (the one file besides your report you may write under `autobuild/`, by this brief).

## Do not change

- **Frozen, for the builder and the reviewer** (the check `frozen` compares with the commit of TIMPRS02b): `test/fixtures/`, `test/cases/`, `test/make/`,
  `test/make-fixtures.ts`, `test/fixtures.test.ts`, `autobuild/steps/timpr-checks.mjs`. If a case contradicts the design or `TIMPR-DETAILS.md`, change nothing there: finish everything
  else, then write `STATUS: BLOCKED` with the case id, what it expects, and the line it contradicts. The section "Accepted deviations" of `TIMPR-DETAILS.md` is no such contradiction.
- New attacks go in new files, `test/attack/*.test.ts`.
- Never: `packages/intake` (another track builds it), `tools/`, `vitest.config.ts`, `package.json` at the
  root, any other package or app, `autobuild/` except your report. In the lists other chains also change
  (`pnpm-workspace.yaml`, `tools/checks/layout.mjs`, `tools/checks/pins.mjs`, `.dependency-cruiser.cjs`) lines are only added.
- Rule 14 of `autobuild/RULES.md`: use what exists. A package reads the format; we write only what no
  allowed package does. Nothing is copied or adapted from the projects `CLAUDE.md` forbids; a file or
  passage copied from anywhere else gets its `THIRD_PARTY.md` row, and its licence is one `CLAUDE.md` allows.

## Build first

Rule G12 of `TIMPR-DETAILS.md` (over 40,000,000 elements in the workbooks of a read) is settled and not built. Build it where G8 is counted, with a test at the number and one above it beside those of G8 in `test/costs.test.ts`, and copy it to the TIMPR section of `docs/DECISIONS.md`.
Then measure what else keeps the XML reader busy without a start element (attributes, end tags, comments, processing instructions, text) and close what takes over 5 s.
The package suite already takes 27.3 to 29.6 s alone of its 30 s: make your tests small (count with generated chunks, not files, where the code allows it), or make a slow one of ours faster without testing less.

## Attack at least

1. **Memory.** Lying sizes both ways, zip64 fields, two end records, data before the archive, overlapping entries; a bomb in a workbook in a zip; many small tables; long sheet and column names times many; shared texts; `<row>` and
   `<c>` without `r`; `spans`, `<dimension>` and merged ranges of a million cells; notices that grow with the file; slices that hold a large text.
2. **Time.** Anything quadratic: names that repeat (`a`, `a_2`, ...), quotes, soft breaks, folded lines, separator guessing, `chardet` on 50 MB, regular expressions. Double the input, compare.
3. **XML and text.** DTD in UTF-16 or after a comment, entities, namespaces with other prefixes, deep element nesting, CDATA, invalid surrogates, NUL.
4. **Names.** `__proto__`, `constructor`, `toJSON`, `then` (a value with `then` returned from an async function) as header, key, sheet, entry; `Object.prototype` unchanged after each.
5. **JSON.** Depth, huge numbers, repeated keys, keys that are whole numbers (order), a 50 MB array of `0`.
6. **Archive names.** `..`, absolute, drive letters, NUL, right-to-left marks: labels only.
7. **Formulas.** `= + - @` kept; `<f>` never evaluated, external links and `DDE` never followed; no network, disk or process.
8. **Promises.** Late errors of streams, never-settling reads, two reads at the same time sharing state, input bytes changed by the reader.
9. **KIMP10's harness.** Does it really catch a slow, a fat and a throwing reader? Run 20,000 damaged copies with three other seeds in the scratch folder (not in the suite) and repair what falls.
10. **The rules.** Dependencies: install scripts, licences, transitive packages; nothing copied without its row; no test loosened since TIMPRS02b (`git log -p -- packages/intake-files/test`).

## Done when

- The report's findings table lists each finding with severity, the file that shows it, the repair and its test; no finding of severity high is open.
- G12 is built, with its tests and its line in `docs/DECISIONS.md`; the report gives the time and peak of the 120 million `<x/>` file before and after.
- `node autobuild/steps/timpr-checks.mjs tests 7`, `frozen`, `surface`, `bundle` and `shared` exit 0.
- The package suite still ends within 30 s alone.
- `autobuild/FABLE_OWED.md` has the row `| TIMPR | TIMPRS08 | independent review of the file readers against hostile files (memory, time, archives, names), done on Opus at high | <where the commits are> |`.
- The report lists the extra seeds run and their results.
- What is left open (low severity) is named with a reason.

## Out of scope

New formats, new options, changing the contract of 14.1 and 14.2.
