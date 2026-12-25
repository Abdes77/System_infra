# TIMPRS10: Attribute cases that prove their protection

## Gate

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run them yourself before you report. No full `pnpm verify` is asked: the closing runs it.
Never raise a limit, add a skip, retry, `only`, `todo`, `fails`, nor remove or loosen a test.

## Outcome

Two memory cases of `packages/intake-files/test/xlsx.test.ts` go red when the protection they are for is taken out:
"a tag of millions of attributes" and "such a tag with `<` in a value now and then" (the `it.each` "stays within %i MB for %s").

## Why

The names of their attributes repeat (`a0` to `a99999`, 60 times), so the parser refuses the tag for a name that comes twice. With both limits on the length of a tag taken out they stayed green, at 145 and 176 MB of the 200.
With names that all differ, measured in a scratch copy: 1 MB with the protection, 523 and 557 MB without it, and the read then ends as `empty`.

## Build

- `autobuild/steps/TIMPRS10.patch` is the trial. Read it, apply it by hand or with `git apply`, and change what you find wrong in it. A block needs a filler that is not empty: `crc32` of Node's zlib gives 0 for an empty `TextEncoder` result, and the file is then `corrupt` for its checksum alone.
- Only the input of the two cases changes: the same names, expected ends, bound of 200 MB and time limit.
- Prove it, each fault planted, seen and taken out again (work in a copy in the scratch folder, or restore the files and show `git diff --stat`):
  1. `LONGEST_TAG` and `LONGEST_TOKEN` of `src/xml.ts` set to `Infinity`: both cases red.
  2. `SheetScan.#openRow` of `src/xlsx-sheet.ts` writes `<row/>` for each row left out: "a row far down in one column" red. With `budget.takeCells` in `#place` taken out as well: "a row far down in three columns" red too.
- One line in the TIMPR section of `docs/DECISIONS.md` with the readings. In `docs/BUILD_REPORT.md` (TIMPR section) correct what this step makes untrue, if anything.

## Owns

`packages/intake-files/test/xlsx.test.ts`, one line of `docs/DECISIONS.md`, the TIMPR section of `docs/BUILD_REPORT.md`, your report.

## Do not change

Everything else, `packages/intake-files/src` above all.

## Done when

- The report has a table: case, end and MB with the protection, end and MB with each fault above.
- Each of the four cases takes under 2 s alone and under 4 s beside 8 busy loops, 5 runs each, the seconds in the report.
- `node autobuild/steps/timpr-checks.mjs tests 7`, `frozen`, `surface` and `shared` exit 0.

## Out of scope

Other cases, the readers, `pnpm test:e2e`.
