# TIMPRS13a: Long integers in JSON, and text in a zip (MUST 1 and MUST 2)

The run of the track is closed and archived: this step has no `autobuild/plan.json`. Your report goes to `autobuild/archive/TIMPR/reports/TIMPRS13a.md`.

## Read

- `autobuild/archive/TIMPR/reports/TIMPR.fable-review.md`, MUST 1 and MUST 2: the finding, the files that show it, the repair. It is the source of this step.
- `autobuild/archive/TIMPR/steps/TIMPR-DETAILS.md` sections E and G; `docs/design/part-40.md` 14.1 and 14.2
- `packages/intake-files/src/`: `detect.ts`, `json-scan.ts`, `json.ts`, `cells.ts`, `limits.ts`, `csv.ts`, `vcard.ts`, `zip.ts`; `test/attack/any.test.ts`, `test/costs.test.ts`, `test/json-scan.test.ts`, `test/read-peak.ts`, `test/damage/peak.ts`

## Build

1. **MUST 1**, by repair (a): the scan notes where the integers are that a double cannot hold, and plain `JSON.parse` runs without a reviver. Every result of today stays: a 19-digit id with all its digits, also as a value inside a nested object or list that becomes the text of one cell
   (there no quotes may appear that are not there today), negative ones, exponents and fractions, `-0`, a text that looks like such a number or like any mark you put in. What the scan notes is bounded itself: a file of 4.99 million long integers may not cost more than the reviver did.
   If (a) cannot keep every result, do (b) with its number and say why.
   Prove equality with a test that compares old and new meaning on generated JSON (a small reference in the test with the reviver is fine).
2. **MUST 2**: `text` in `src/limits.ts` becomes 52,428,800, and the number pinned in `test/attack/any.test.ts` moves to it (a stricter bound). Measure inputs A and B of the report before and after, and the worst plain file of 50 MB of each kind.
   If a plain CSV of 50 MB with quoted fields behind the header still takes over 5 s on a quiet machine, add the counter of fields behind the header the report allows: a fixed bound of its own, 10,000,000 fields, existing error code; what `maxCells` means does not change.

Each repair has a test that is red without it and holds a bound on time and peak memory (a process of its own, as `test/read-peak.ts` does): measure with one worker, choose the bound with room for a loaded machine, and give both figures in the report. Bounds on time go through the count that ends the read where that is possible, so that the test is not flaky.
The valid file of the report (125,000 rows of 10 keys with a 19-digit id each) may not become slower or larger than today beyond noise, and one of its rows is checked digit by digit.

## Owns

`packages/intake-files/src/**`, `packages/intake-files/test/**` except the frozen paths, lines at the end of the TIMPR part of `docs/DECISIONS.md` (the lowered number and the way of MUST 1), your report.

## Do not change

- Frozen: `packages/intake-files/test/fixtures/`, `test/cases/`, `test/make/`, `test/make-fixtures.ts`, `test/fixtures.test.ts`. If a case there contradicts a repair, finish the rest and write `STATUS: BLOCKED` with the case id.
- `packages/intake`, any other package or app, `tools/`, `vitest.config.ts`, the root `package.json`, everything else under `autobuild/`.
- Never raise a limit, add a skip, retry, `only`, `todo`, `fails`, nor remove or loosen a test. Every promise of an assertion is awaited or returned.

## Done when

- The report has a table: input, size, time and peak before and after, the bound of its test, and the test seen red with the repair taken out.
- `pnpm test packages/intake-files --reporter=default` passes within 30 s alone, with KIMP10 at 144 of 144, 200 of 200 and 2,000 damaged with 0 failures.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0.
- No full `pnpm verify` is asked: the closing runs it.

## Out of scope

SHOULD 3 to 9 (step TIMPRS13b), documents beyond the lines named.
