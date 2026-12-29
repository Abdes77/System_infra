STATUS: DONE

TIMPU2S02a · Pieces and the request. The full `pnpm verify` was not run, as the brief says.

## Done when

1. Both test files pass with the counts.
   `vitest run .../pieces.test.ts .../request.test.ts`: 77 tests passed; titled `pieces:` 18 (want 12), `limit:` 21 (want 8), `request:` 38 (want 18). `request.test.ts` holds the SHA-256 of both system texts taken from `autobuild/steps/TIMPU2S02a.md` (`dbc9a582…1152` opening, `b6ea02cf…a9f0` piece) and they match the constants of `request.ts`.
2. Typecheck, lint and check pass.
   `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` are all ok (lint's warnings are in files of other steps). The type check of the two test files is also clean.
3. Planning 200,000 characters in 200,000 lines takes under 1 s.
   Test `limit: 200,000 characters in 200,000 lines are planned in under 1 s` passed.
4. `Interface:` and `Request size:` are below.

The step's commands were taken from the `TIMPU2S02` entry of `autobuild/plan.json` (it has no `TIMPU2S02a` entry in this worktree), with the new step id and the new opening hash put in, in a copy under `.tmp/`; the plan is unchanged. The last of them (`.tmp/timpu2s02-verify.log`) belongs to the orchestrator's full verify. A plan entry that still names the old hash `57c6849f…9839` would fail.

## Interface:

`packages/server/src/intake/documents/pieces.ts`

```ts
chosenLines(lines: readonly DocLine[], pages: readonly number[], limits?: Partial<Limits>): DocLine[]
planPieces(document: { lines: readonly DocLine[] }, pages: readonly number[], limits?: Partial<Limits>): PiecePlan
linesOf(piece: LinePiece, lines: readonly DocLine[]): DocLine[]
halve(piece: LinePiece, lines: readonly DocLine[], limits?: Partial<Limits>): [LinePiece, LinePiece] | null
openingLines(lines: readonly DocLine[], tries: number, limits?: Partial<Limits>): DocLine[]
```

`packages/server/src/intake/documents/request.ts`

```ts
const OPENING_SYSTEM: string
const PIECE_SYSTEM: string
buildOpeningRequest(input: { lines: readonly DocLine[]; found: readonly FoundTable[] }): ExtractRequest
buildExtractRequest(input: { piece: LinePiece; lines: readonly DocLine[]; tables: readonly ExtractTable[] }): ExtractRequest
```

For the next steps:
- `lines` of both request functions are what `chosenLines` gave; the opening gets `openingLines(chosen, tries)`.
- `found` of the opening must be the found tables of the chosen pages only: the function cannot tell that from the lines.
- `buildExtractRequest` throws an `Error` when the piece has no line in `lines`.
- A run of lines of white space only that would be a piece of its own is in neither `pieces` nor `over`, so a check of "every line" counts the lines with text.

## Request size:

- `OPENING_SYSTEM`: 2,025 characters. `PIECE_SYSTEM`: 2,345 characters.
- User text of a full piece: 2,851 characters, measured with 20 own lines of 75 characters (1,500), 7 lines of context on each side of the same width, and one table of three columns. Header or heading lines of context add to this, at most 300 characters each.

## Deviations:

- "Every line is in exactly one piece or over" does not hold for runs of white-space lines that would be a piece alone ("make no piece of their own"); no line with text is left out.
- `halve` also gives `null` when a half would hold white space only.
- Table ids, names and columns have control characters and U+2028/U+2029 replaced by spaces as well as going through `neutral()`.
- Smaller readings (heading longer than 300 characters, header search, text limit, the 10 lines of the heading rule) are lines in `docs/DECISIONS.md`.

The coordinator corrected one word of the brief during the step ("a company" became "a firm", because `no-crm-code` refuses the first) and placed it as `autobuild/steps/TIMPU2S02a.md`; `autobuild/steps/TIMPU2S02.md` is restored to its committed text.

## Existing code (rule 14)

Nothing to search for: the pieces and the request are this product's own rules. `neutral` of `knowledge/model.ts` is reused.

## Skipped:

None. The wording of the system texts cannot be measured without a model key; the brief forbids changing it before a live run.
