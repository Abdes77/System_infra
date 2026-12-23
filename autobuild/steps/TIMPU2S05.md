# TIMPU2S05 · The bundle and the estimate

## Outcome

Found tables and extracted rows become one bundle in the shape every file has, and before anything is sent the caller can say how many pages, turns and tokens the reading will take. (Q40.436)

## Read

- packages/server/src/intake/documents/types.ts, names.ts; packages/intake/src/table.ts (`assertTable`: the rules a table keeps); packages/intake-docs/src/types.ts (`FoundTable`, `DocPage`, `Place`)

## Owns

- packages/server/src/intake/documents/bundle.ts, estimate.ts; packages/server/test/intake/documents/bundle.test.ts, estimate.test.ts (all new); docs/DECISIONS.md (your lines)

**Side by side.** TIMPU2S02 (pieces.ts, request.ts), TIMPU2S03 (answer.ts) and TIMPU2S06A (packages/server/test/ai-eval) may be built in the same folder at the same time. You share no file but the end of docs/DECISIONS.md. Import nothing of theirs: write a `PiecePlan` and rows by hand in the tests.

## Do not change

- `packages/intake/**` and `packages/intake-docs/**` (finished tracks: a fault there goes into the report, under `For TIMPK:` or `For TIMPU1:`), `packages/server/src/adapters/model.ts`, `tools/checks/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure, job or screen.
- A test or check is never weakened, skipped or special-cased to get a pass.

## Interfaces

```ts
toBundle(state: ExtractState, rows: readonly ExtractedRow[], found: readonly FoundTable[]): DocumentBundle
placesOf(state, rows, found): (Place | null)[][][]          // table, row, column: exactly as toBundle orders them
estimateReading(plan: PiecePlan, document: { lines: readonly DocLine[]; pages: readonly DocPage[] }, setting: SendSetting): Estimate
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

**estimateReading.** From the plan only, before any answer is known; nothing is asked.
- `pages`: pages that have a piece; `picturePages`: pages of kind `picture` (this track does not read them: they cost nothing here and the caller says they are not read); `lines`, `characters` of the pieces; `over`: lines past a limit; `turns`: the opening and one per piece, 0 without pieces; `minutes`: turns after the opening go 4 side by side.
- `tokens`: input (the fixed instructions and schema, the piece's text with its line numbers, the known tables, the context) and output, the model's own thinking included, for each turn. All factors in `ESTIMATE`, each with a sentence on where it comes from. **They are calculated, not measured: no model key exists.** Start from the design's figures: a full page of text (about 3,000 characters) costs $0.08 to $0.14 at $4 and $20 a million tokens in and out.
- `textTokens` counts by script: about 4 characters a token for Latin text, fewer for Arabic and others (say which factor and why); never 0 for a text that is not empty.
- `setting` `none`: all zero and no pages. `all` and `text` are equal until TIMPU3 reads pictures.
- The estimate decides when a reading must stop (at twice its tokens) and one turn may cost its input plus 4,000 output tokens. So for every plan, also one of a single line, `2 × tokens` must hold the opening, every piece at its estimate, and one turn at its full 4,000. A test proves it over 1,000 generated plans with a fixed seed.

**Tests.** `bundle:` at least 16 and `estimate:` at least 10, each rule above; 1,000 generated states and rows through `assertTable`, `placesOf` in the same shape as the bundle each time; 20,000 rows of 50 columns under 2 s.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU2S05').checks)console.log(c.cmd||c)"`
- **Do not run the full `pnpm verify` in this step**, although CLAUDE.md asks for it: up to four agents write in this tree at the same time, so a full run would judge their half-written files. TIMPU2S04 runs it when all have stopped. Write `Verify: left to TIMPU2S04` on a line of its own.
- `node tools/verify.mjs --only typecheck` (and `lint`, `check`) reads the whole tree. An error in a neighbour's file is not yours: never touch it, go on, run it again later. If it is still there at the end, name the file under `Neighbour:` in the report. An error in your own files is repaired.
- Add to docs/DECISIONS.md with one `cat >> docs/DECISIONS.md <<'EOF'`; never rewrite or format that file, a neighbour adds to it too.
- Under `autobuild/` write only `autobuild/reports/TIMPU2S05.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPU2`, one line each, starting `- TIMPU2S05:`.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- both test files pass with the counts above
- typecheck, lint and check pass (see "Working on this machine" for a neighbour's half-written file)
- the report has `Interface:` (every export with its signature) and `Factors:` (each factor, its value, its source, and "calculated, not measured")

## Out of scope

- `SourceBundle.kind` of `@erp/intake` (TIMPU2S08B). Cutting pieces (TIMPU2S02). Whether a document of which only a title is left should be read by the model at all: the caller decides from `lines` and `characters`. Changing types.ts: if it cannot be used as it is, report `STATUS: BLOCKED` with the reason.
