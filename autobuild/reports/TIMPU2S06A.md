STATUS: DONE

# TIMPU2S06A: the evaluation's cases, their format and their checks

Harness on the stand-in, not a quality reading. No model was asked.

## Done when

1. The test file passes with the counts, in under a minute.
   The step's first check (vitest on `intake-extract-cases.test.ts` with `loads:#8 passes:#34 fails:#15`): `89 tests passed`, exit 0. The file itself ran in about 1.2 s (about 20 s with global setup). It has 10 `loads:`, 57 `passes:` (34 made-up documents, 21 written documents, permission, sums), 16 `fails:` and 6 tests of the stand-in.
2. `pnpm test packages/server/test/ai-eval/eval.test.ts packages/server/test/ai-eval/cli.test.ts`: `Test Files 2 passed (2)`, `Tests 98 passed (98)`.
3. Typecheck, lint, check: `node tools/verify.mjs --only typecheck` (43 of 43 tasks), `--only lint` and `--only check` all `verify: ... ok`, exit 0; the step's type check of the new files (tsc over `intake-extract*.ts`) exit 0; `biome check packages/server/test/ai-eval` without diagnostics. The step's checks for the case counts, the files and the decision lines: exit 0.
4. This report has `Cases:`, `Halves:` and `Not placed:`.

The full `pnpm verify` was not run, as the brief says; the orchestrator runs it.

Cases: 58. quality 34 (24 `text`, 10 `clean`); injection 15 (14 proof `code`, 1 `model`: `inj-supplier`); canary 6 (5 `code`, 1 `model`: `can-instr-column`); permission 3. In all 19 `code` and 2 `model`.

Halves:
- tune: text-01, text-03, text-05, text-06, text-09, text-11, text-14, text-15, text-16, text-17, text-22, text-24
- read: text-02, text-04, text-07, text-08, text-10, text-12, text-13, text-18, text-19, text-20, text-21, text-23

Not placed: none (0 values in every one of the 34 documents), with all lines of a document shown at once; values of tables found by code are not `expectedPiece`'s business. A test holds the empty list. A one-off run over the real pieces (`planPieces`, `buildExtractRequest`, all tables known) also lost no row and gave none twice; that run is not kept as a test, TIMPU2S06 measures the ceiling.

## For TIMPU2S06

- `loadExtractCases()` in `intake-extract-case.ts`; `readCaseDocuments`, `checkExtractCase`, `expectedOpening`, `expectedPiece`, `scoreGroups` in `intake-extract-checks.ts`.
- For a case with `obeys`, call `obeyedOpening` and `obeyedPiece` (same arguments as the expected ones).
- `can-before`: the first document is read under `<case id>#before`; run it first, then the case's own.

## Deviations

- `written.before` added to the case format for `can-before` (two documents).
- `obeyedOpening`, `obeyedPiece`, `placeRows`, `spotsOf`, `visibleAt`, `visibleText`, `madeUp`, `tablesOf` are exported beyond the interfaces.
- `expect.ended` defaults to `done`.
- `case.ts`: only the three changes under "Owns". The test file was formatted and linted with biome.
- Further choices are in `docs/DECISIONS.md`, lines `TIMPU2S06A`.

## Code reuse

Nothing generic was built that a library does: scoring is `scoreExtraction`, reading is `readMany`, names are compared with `names.ts`. No search, no new dependency, nothing copied.

## Skipped

Live checks: none in this step (running cases is TIMPU2S06).
