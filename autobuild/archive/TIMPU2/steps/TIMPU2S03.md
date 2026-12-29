# TIMPU2S03 · The answer and the check

## Outcome

What the model answers is read with a strict schema that reaches the provider as structured output on both routes, and every value is looked up word for word in the lines the model cites. A value that is not there does not get through. (Q40.433, Q40.434)

## Read

- packages/server/src/intake/documents/types.ts, names.ts; `neutral` and `cut` in packages/server/src/knowledge/model.ts
- packages/server/test/ai/model.test.ts lines 60 to 100 and 180 to 260, and packages/server/test/ai/route.test.ts lines 1 to 110 (how the live path is tested with a stubbed `fetch`)
- packages/server/src/adapters/model.ts lines 95 to 150 (`AskModelInput`, `output`)
- docs/RUNBOOK.md, the section "AI model, effort and the EU route (track T13C)"

## Owns

- packages/server/src/intake/documents/answer.ts; packages/server/test/intake/documents/answer.test.ts, request-body.test.ts (all new); docs/RUNBOOK.md (added lines in that one section); docs/DECISIONS.md (your lines)

**You work alone in a git worktree of your own** (`pnpm install --frozen-lockfile --offline` first if it has no node_modules). Another step may be built in another worktree at the same time: touch only what you own, and add your lines to docs/DECISIONS.md at its very end. The orchestrator brings your files and your report into the main tree, runs the full verify there and then the gate. Nothing of TIMPU2S02a (pieces.ts, request.ts) is there yet: make `ShownLine`s by hand in the tests.

## Do not change

- `packages/intake/**` and `packages/intake-docs/**` (finished tracks: a fault there goes into the report, under `For TIMPK:` or `For TIMPU1:`), `packages/server/src/adapters/model.ts`, `tools/checks/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure, job or screen.
- A test or check is never weakened, skipped or special-cased to get a pass.

## Interfaces

```ts
export const openingSchema, pieceSchema      // zod, for OpeningAnswer and PieceAnswer of types.ts
checkOpening(object: unknown, shown: readonly ShownLine[]):
  { ok: false } | { ok: true; tables: ExtractTable[]; layout: Layout; notices: Notices }
checkPiece(input: { piece: LinePiece; object: unknown; shown: readonly ShownLine[]; tables: readonly ExtractTable[] }):
  { ok: false } | { ok: true; tables: ExtractTable[]; rows: ExtractedRow[]; unused: number[]; notices: Notices }
findValue(value: string, lines: readonly ShownLine[], row: { others: readonly string[]; taken: readonly Place[] }):
  { text: string; place: Place } | null                      // others: the row's other cells, as answered
```

**The schemas.** Every field required, `null` for "not there"; no `.optional()`, no `z.record`, no size, length or pattern (the provider refuses them; our code checks sizes). `layout` and `turn` are enums. The stand-in does not check an answer against the schema, so both functions start with `safeParse`; a misfit is `{ ok: false }`, never an exception, and nothing of the answer is thrown or logged.

**The request body** (`request-body.test.ts`, titles `body:`): call `askModel` with `task: 'intake.extract'`, `tools: {}`, `output` and `maxRetries: 0`, no `toolChoice`, for **both** schemas on the default and the EU route with a stubbed `fetch`. The body has `output_config.format` of type `json_schema`; it has no `tool_choice` and no `tools`. Use the owner's model `claude-opus-5-5` and `eu.anthropic.claude-opus-5-5`.
Known from a trial here (ai 7.1.1, @ai-sdk/amazon-bedrock 5.0.154): on the EU route the ids `eu.anthropic.claude-opus-5-6`, `eu.anthropic.claude-sonnet-5-6` and any id the SDK does not know get no format but a forced `json` tool, which the provider's current models refuse. Prove it in one test per id named, and write into the RUNBOOK section: which ids work for `intake.extract` on the EU route, which do not, the sign of it (every piece fails, nothing is read), and to run `request-body.test.ts` with a new id before setting it. adapters/model.ts is not changed.

**Looking a value up** (`findValue`)
- In `sent` of the cited lines, word for word, any run of spaces matching any run of spaces, the value itself put through `neutral()` first. The **original** characters of `text` at that position are the cell: `<5 kg` comes back as `<5 kg`, not `‹5 kg`.
- Over a line end, for cited lines that follow each other in `shown`: the parts join with one space; a hyphen at a line end joins with or without the hyphen, whichever the value has. The cell is then the original characters of the parts, joined as the value has them. The place names the first part's line, `from`, `to`.
- **Not inside a longer word**: no letter or mark directly beside a letter at the value's edge. Scripts written without spaces (Han, kana, Thai) are free of this rule. A letter beside a digit is allowed (`35` in `35kr`).
- **Not a part of a number.** A match is refused, and the next place tried, when at an edge of the value that is a digit
  1. a digit stands directly beside it;
  2. `.`, `,`, `'` or `’` stands beside it with a digit behind (`1` and `50` in `1,50`; `250` and `1` in `1.250`; `250,00` in `1'250,00`);
  3. on the left, a sign (`-`, `−`, `–`, `+`) that the value lacks stands directly before it, and before the sign no letter or digit (`5` in `-5`; but `17` in `9-17` and `201` in `F-201` are fine). Brackets around exactly a number with decimals are a minus too (`250,00` in `(250,00)`);
  4. it is a part of a number grouped by single spaces (space, U+00A0, U+202F, U+2009): one to three digits, then groups of exactly three (`250,00` or `1` in `1 250,00 kr`). Then the match is taken **only when the rest of the digit groups stands in `others`**, each as a number of its own: `2 500 kr` as quantity `2` and price `500 kr` is right; with nothing holding the `2`, `500 kr` is refused.
  A value all of whose places are refused is `null` with `value_not_in_document`.
  Tried here on the 24 made-up text documents: these rules refuse no expected value.
- Of several places the first one no other cell of the same row holds; else the first.
- An empty value or one of spaces is `null`, without a notice. The model's value is never kept, only the document's characters. No value is converted, trimmed inside or completed.
- Time grows with the length of the lines, not with its square; build no pattern from a value that can backtrack.

**checkPiece**
- `table` is the id of a known table, or a name equal to a known one (`sameName`), or else a new table (its name checked as below, id `t<n>` after the highest). `columns` name the order of `cells`; a name equal to a known column is that column, another is added. Limits: 50 columns a table, 50 tables, 8,000 characters of all names together: past one, the column's cells are dropped and counted `columns_over_limit`; the rest of the row stays. `null` cells of a new column that no row fills add no column.
- Row dropped with `row_shape`: cells not as many as `columns`; no cited line that was shown; more than 8 different lines. A cited number that was not shown is ignored: no value is looked up there.
- **A row belongs to the piece that holds its last line.** Pieces are shown with lines around them, so a row at a border comes twice. A row whose last cited line (of those shown) is not the piece's own is dropped without a notice: the piece beside it gives it, or it is only a heading. Its own lines among the cited ones count as used.
- Row dropped with `row_shape` too when all its values have the same places as an earlier row of the table. A row with no value left is dropped (its lost values are counted already).
- A value not found: no cell, `value_not_in_document` counted. Cells and places are made with `Object.fromEntries` and read with `Object.hasOwn`, so a column `__proto__` is a column like any other.
- `id` is `<piece id>.<n>`, `n` from 1 over the kept rows of the piece. `unused`: the piece's own lines, not blank, that no row cites; `lines_unused` is their number.
- **Names.** A new column's or table's name counts when it stands in the lines shown (as a value, letter case aside; the document's characters are taken), cut at 80 characters by `cutName`. Otherwise a column keeps the model's word, cut, with `column_named_by_ai`, and a table is called `Table <n>`. An empty column name is `column_<n>`.
- The inputs are never changed; the returned `tables` is the whole new list.

**checkOpening**: names as above; a table without a column is left out; the same column twice is one; the limits hold; no table at all is a good answer.

**Tests.** `answer:` at least 26, `number:` at least 14 (each example of the number rules by name, both edges, Arabic digits, `+46`, a phone number, a date), `limit:` at least 5 (50 columns, 50 tables, 8,000 characters of names, 80 of a name, 8 lines a row: one below, at, above). Every line above, each wrong answer built by hand: an invented value; a value from a line not cited, not shown, only in a context line that is cited; a row over a border answered by both pieces and kept once; two lines and a hyphen; `<` in a value; Arabic; a surrogate pair at an edge; 10,000 rows; prototype names; `Infinity`, negative and broken line numbers. `body:` at least 6.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU2S03').checks)console.log(c.cmd||c)"`
- **Do not run the full `pnpm verify` yourself**, although CLAUDE.md asks for it: the orchestrator runs it to its end on the main tree, after your files are in and before the gate. Your report does not claim it.
- Under `autobuild/` write only `autobuild/reports/TIMPU2S03.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPU2`, one line each, starting `- TIMPU2S03:`.
- **A test with a time limit that fails** is run once more alone, with nothing else running: if it passes, its figure goes into the report under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- both test files pass with the counts above
- typecheck, lint and check pass
- 100 rows looked up in 20 lines of 10,000 characters take under 1 s (a test)
- docs/RUNBOOK.md names the ids, with no line removed
- the report has `Interface:` (every export with its signature) and `Model ids:` (each id tried, route, format or forced tool)

## Out of scope

- Asking the model in product code, pictures (track TIMPU3), changing types.ts: if it cannot be used as it is, report `STATUS: BLOCKED` with the reason.
