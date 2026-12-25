# TIMPU2S05 · The bundle and the estimate

## Outcome

Found tables and extracted rows become one bundle in the shape every file has, and before anything is sent the caller can say how many pages, turns and tokens the reading will take. (Q40.436)

## Read

- packages/server/src/intake/documents/types.ts, names.ts; packages/intake/src/table.ts (`assertTable`: the rules a table keeps); packages/intake-docs/src/types.ts (`FoundTable`, `DocPage`, `Place`)
- packages/server/src/intake/documents/pieces.ts, request.ts (signatures, the two system texts), and the two schemas at the top of answer.ts

## Owns

- packages/server/src/intake/documents/bundle.ts, estimate.ts; packages/server/test/intake/documents/bundle.test.ts, estimate.test.ts (all new); docs/DECISIONS.md (your lines)

**You work alone in a git worktree of your own** (`pnpm install --frozen-lockfile --offline` first if it has no node_modules). Another step may be built in another worktree at the same time: touch only what you own, and add your lines to docs/DECISIONS.md at its very end. The orchestrator brings your files and your report into the main tree, runs the full verify there and then the gate.

## Do not change

- `packages/intake/**` and `packages/intake-docs/**` (finished tracks: a fault there goes into the report, under `For TIMPK:` or `For TIMPU1:`), `packages/server/src/adapters/model.ts`, `tools/checks/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure, job or screen.
- A test or check is never weakened, skipped or special-cased to get a pass.

## Interfaces

```ts
toBundle(state: ExtractState, rows: readonly ExtractedRow[], found: readonly FoundTable[]): DocumentBundle
placesOf(state, rows, found): (Place | null)[][][]          // table, row, column: exactly as toBundle orders them
estimateReading(input: { plan: PiecePlan; document: { lines: readonly DocLine[]; pages: readonly DocPage[]; tables: readonly FoundTable[] };
  pages: readonly number[]; setting: SendSetting }): Estimate
requestTokens(request: ExtractRequest, kind: 'opening' | 'piece'): number   // input of one turn, its schema included
textTokens(text: string): number                            // our estimate of a text's input tokens
export const ESTIMATE: { … }                                // every factor, in one constant
```

**toBundle.** Both functions read one internal walk, so they cannot disagree.
- Found tables first, by `number`; entries with the same `number` (`continues`) are one table, their rows in order. Then the extracted tables in the order of `state.tables`. A table without a row is left out.
- An extracted table whose columns are the same set as a found table's (`sameName`, order aside) is joined to it: its rows come after the found ones, cells in the found table's order. If several match, the first.
- `state.tables` holds the final columns; a row read before a column was added lacks it and gets `null` there. A cell a row names that is no column of its table is ignored. Read with `Object.hasOwn`: a column may be called `__proto__`.
- Rows of a table: by the smallest line among their places, then by piece and number of the id as numbers (`l5-9.2` before `l5-9.10`). The order of `rows` given does not matter; an id given twice counts once.
- 14.1's rules hold (`assertTable` passes for every table): exact number of cells, column names not empty and different from each other. Names equal by letters (two columns `Price`) become `Price`, `Price_2`. Table names are different too, since the mapping names tables by name: `Prices`, `Prices_2`.
- Nothing is changed in a value; found cells stay `null` where they are.

**estimateReading** `({ plan, document, pages, setting })`. Before any answer is known; nothing is asked. At most 400 turns are counted, since no more are ever made.
- `pages`: pages that have a piece; `picturePages`: chosen pages of kind `picture` (this track does not read them: they cost nothing here and the caller says they are not read); `lines`, `characters` of the pieces; `over`: lines past a limit; `turns`: the opening and one per piece, 0 without pieces; `minutes`: turns after the opening go 4 side by side, 12 s each.
- `tokensIn` is worked out from the **real requests**: `buildOpeningRequest` and, for each piece, `buildExtractRequest` with no known table, through `requestTokens`, plus `knownTables` a piece. So the fixed part is `textTokens` of the real `OPENING_SYSTEM`, `PIECE_SYSTEM` and of the two schemas as JSON schema, and follows every later change of them by itself.
- `tokensOut`: `openingOutput` for the opening; for a piece `pieceThinking + answerPerTextToken × textTokens(its own lines)`, at most 4,000.
- `setting` `none`: all zero and no pages. `all` and `text` are equal until TIMPU3 reads pictures.

**The factors** are decided here; copy them into `ESTIMATE` with their reason as a comment. **They are calculated, not measured: no model key exists.**

| factor | value | reason |
| --- | ---: | --- |
| characters a token: ASCII letters, spaces, line breaks | 4 | the usual figure for English |
| digits, punctuation, signs | 2 | price lists are full of them, and they split finely |
| other Latin letters, Greek, Cyrillic, Arabic, Hebrew | 2 | words of these split more finely |
| every other character | 1 | Han, kana, Thai, emoji |
| `formatOverhead`, tokens a request | 300 | what the provider adds for structured output |
| `knownTables`, tokens a piece | 200 | names of the known tables and the header line |
| `openingOutput` | 1,000 | a short answer and the model's own thinking |
| `pieceThinking` | 1,000 | as above, for a piece |
| `answerPerTextToken` | 2 | every value once, with quotes, line numbers and column names |

Proof of the size: a page of 3,000 characters is about two pieces and an opening, so about 6,000 tokens in and 5,000 out: at $4 and $20 a million about $0.12, inside the design's $0.08 to $0.14.

- `textTokens(text)` rounds up; 0 only for an empty text.
- **What the budget must hold.** Reading stops at twice the estimate, and one turn may cost its input plus 4,000 output tokens. So for every plan, also one of a single line, `2 × tokens` is at least the opening and all pieces at their estimate, with one of them at 4,000 output instead. A test proves it over 1,000 generated plans with a fixed seed; if it fails, say so and raise `openingOutput`, nothing else.

**Tests.** `bundle:` at least 16 and `estimate:` at least 12, each rule above; for full pieces of 1,500 characters and of 20 lines, in English, Swedish and Arabic, the estimate's input for the piece is at least `requestTokens` of the real request with a known table of 6 columns, and at most 1.5 times it; 1,000 generated states and rows through `assertTable`, `placesOf` in the same shape as the bundle each time; 20,000 rows of 50 columns under 2 s.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU2S05').checks)console.log(c.cmd||c)"`
- **Do not run the full `pnpm verify` yourself**, although CLAUDE.md asks for it: the orchestrator runs it to its end on the main tree, after your files are in and before the gate. Your report does not claim it.
- Under `autobuild/` write only `autobuild/reports/TIMPU2S05.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPU2`, one line each, starting `- TIMPU2S05:`.
- **A test with a time limit that fails** is run once more alone, with nothing else running: if it passes, its figure goes into the report under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- both test files pass with the counts above
- typecheck, lint and check pass
- the report has `Interface:` (every export with its signature) and `Fixed input:` (tokens of each system text and schema, "calculated, not measured")

## Out of scope

- `SourceBundle.kind` of `@erp/intake` (TIMPU2S08B). Cutting pieces (TIMPU2S02a). Whether a document of which only a title is left should be read by the model at all: the caller decides from `lines` and `characters`. Changing types.ts: if it cannot be used as it is, report `STATUS: BLOCKED` with the reason.
