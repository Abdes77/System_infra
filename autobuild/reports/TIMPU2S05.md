STATUS: DONE

# TIMPU2S05: the bundle and the estimate

Done: found tables and extracted rows become one `DocumentBundle` (`bundle.ts`), and `estimateReading` says pages, turns, tokens and minutes before anything is sent (`estimate.ts`). The full `pnpm verify` was not run (the brief leaves it to the orchestrator).

## Done when

- Both test files pass with the counts. The step's first check (vitest on `bundle.test.ts` and `estimate.test.ts`, `bundle:#16`, `estimate:#12`) printed `35 tests passed` (19 `bundle:`, 16 `estimate:`).
- Typecheck, lint and check pass: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, each `verify: ok`, exit 0.
- The step's test type check, the type-only import check of `@erp/intake-docs` and the file check: exit 0.
- This report has `Interface:` and `Fixed input:`; `docs/DECISIONS.md` has the `- TIMPU2S05:` lines.

## Interface:

`packages/server/src/intake/documents/bundle.ts`
- `toBundle(state: ExtractState, rows: readonly ExtractedRow[], found: readonly FoundTable[]): DocumentBundle`
- `placesOf(state: ExtractState, rows: readonly ExtractedRow[], found: readonly FoundTable[]): (Place | null)[][][]`

`packages/server/src/intake/documents/estimate.ts`
- `estimateReading(input: { plan: PiecePlan; document: { lines: readonly DocLine[]; pages: readonly DocPage[]; tables: readonly FoundTable[] }; pages: readonly number[]; setting: SendSetting }): Estimate`
- `requestTokens(request: ExtractRequest, kind: 'opening' | 'piece'): number`
- `textTokens(text: string): number`
- `ESTIMATE: { readonly asciiPerToken: 4; readonly signsPerToken: 2; readonly wordsPerToken: 2; readonly othersPerToken: 1; readonly formatOverhead: 300; readonly knownTables: 200; readonly openingOutput: 1000; readonly pieceThinking: 1000; readonly answerPerTextToken: 2; readonly turnSeconds: 12 }`

## Fixed input:

All figures are calculated, not measured (no model key exists).

| part | tokens |
| --- | ---: |
| `OPENING_SYSTEM` | 534 |
| `PIECE_SYSTEM` | 616 |
| opening schema (JSON schema) | 165 |
| piece schema (JSON schema) | 201 |
| `formatOverhead`, each request | 300 |

So the fixed input is 999 tokens for the opening and 1,117 for a piece, plus 200 (`knownTables`) a piece in the estimate. The budget test (1,000 plans, fixed seed) holds with `openingOutput` at 1,000; nothing was raised.

## Time notes:

`toBundle` on 20,000 rows of 50 columns took 221 ms (limit 2 s); the two 1,000-case tests took under 0.4 s each.

## Deviations:

- `DocPage` is not exported by `documents/types.ts` (not changed here), so `estimate.ts` and its test import it as a type from `@erp/intake-docs`.
- Choices where the brief is silent are in `docs/DECISIONS.md` under TIMPU2S05: rounding of `minutes`, counts past 400 turns, `over`, names of empty columns, continuation tables, and how `estimateReading` takes the chosen lines from the plan.

## Existing code:

No search: bundling our own shapes and estimating our own requests is platform-specific (rule 14). The estimate uses the real request builders and `z.toJSONSchema`, as the model adapter does.

## Skipped:

None. No live check belongs to this step.
