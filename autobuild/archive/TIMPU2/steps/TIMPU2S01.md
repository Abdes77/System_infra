# TIMPU2S01 · What exists; the task, the feature key, the dependency lines, the shared types

## Outcome

Everything the next four steps share stands, so that they fit together: the task `intake.extract`, the feature key `intake.documents` (off, in no plan), the right to import `@erp/intake` and `@erp/intake-docs` from the server, the types, the limits and the comparison of names. (Q40.430, without its two edits in the packages: they are step TIMPU2S08B)

## Read

- packages/server/src/ai/tasks.ts, packages/server/test/ai/tasks.test.ts; the last 15 lines of the list in packages/config/src/features.ts; packages/api-contract/test/contract.test.ts from the test "has the feature keys" to its end
- packages/server/src/testing.ts lines 80 to 140 and packages/server/test/billing/support.ts lines 30 to 95 (which keys a test plan leaves out)
- .dependency-cruiser.cjs lines 60 to 175 and 255 to 270; packages/server/package.json
- packages/server/src/knowledge/model.ts lines 70 to 88; packages/intake-docs/src/types.ts, packages/intake-docs/src/table.ts, packages/intake/src/table.ts
- how the sibling track did the same for `intake.map` (read only, never merged): `git diff origin/main...origin/claude/final-build-timpa -- packages/config packages/api-contract packages/server/src/ai packages/server/src/testing.ts packages/server/test/ai packages/server/test/billing packages/server/package.json packages/server/test/intake/ai-key-off.test.ts packages/server/test/intake/ai-map-wiring.test.ts`

## Owns

- packages/server/src/intake/documents/types.ts, names.ts (new); packages/server/test/intake/documents/wiring.test.ts, names.test.ts, key-off.test.ts (new)
- the added lines in: packages/server/src/ai/tasks.ts, packages/server/test/ai/tasks.test.ts, packages/config/src/features.ts, packages/api-contract/test/contract.test.ts (not a frozen contract test; it pins the list of keys), packages/server/src/testing.ts, packages/server/test/billing/support.ts, packages/server/package.json, pnpm-lock.yaml (by `pnpm install`), .dependency-cruiser.cjs
- packages/server/src/knowledge/model.ts: the word `export` before `neutral` and before `cut`, nothing else; docs/DECISIONS.md

## Do not change

- `packages/intake/**` and `packages/intake-docs/**` (finished tracks: a fault there goes into the report, under `For TIMPK:` or `For TIMPU1:`), `packages/server/src/adapters/model.ts`, `tools/checks/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure, job or screen.
- A test or check is never weakened, skipped or special-cased to get a pass.

## Interfaces

**Wiring.** `'intake.extract'` at the end of `AI_TASKS`, its row `{ model: 'default', effort: 'high', maxOutputTokens: 4000 }` with a comment (the model's own thinking counts in the 4,000). `intake.documents` at the end of `FEATURES`, with a description, named in both test-plan lists so that no test plan has it. `intake.ai` is **not** added: that key is the sibling track's (TIMPA). The design wants it on as well before a model reads a document, so that condition is the caller's until both tracks are merged; write it as a decision line.
In `packages/server`: `"@erp/intake": "workspace:*"` and `"@erp/intake-docs": "workspace:*"` as dependencies; `T('intake')` and `T('intake-docs')` in `allowed['packages/server']`. Product code imports **types only** from `@erp/intake-docs` (`import type`): the package loads pdf.js and a canvas, and the server must not.

**names.ts**
- `joinSpaces(text)`: trimmed, every run of white space one space.
- `sameName(a, b)`: equal after `neutral` of knowledge/model.ts (the model sees `Weight ‹5 kg` for `Weight <5 kg` and must hit the same column), `joinSpaces`, NFC and lower case. `findName(names, name): number` (−1 when absent).
- `cutName(name)`: `joinSpaces`, then `cut` of knowledge/model.ts at 80 characters.

**types.ts**, exactly these names (the next steps build on them, two at a time):

```ts
import type { DocLine, FoundTable, Place, Turn } from '@erp/intake-docs';
import type { SourceTable } from '@erp/intake';

export type Layout = 'table' | 'list' | 'cards' | 'none';
export type Piece = { id: string; page: number } & (
  | { kind: 'lines'; from: number; to: number }              // line numbers, both included
  | { kind: 'band'; turn: Turn; y0: number; y1: number }     // pictures: track TIMPU3
  | { kind: 'whole'; turn: Turn });
export type LinePiece = Extract<Piece, { kind: 'lines' }>;
/** `over`: past a limit, never asked. */
export interface PiecePlan { pieces: LinePiece[]; over: { piece: LinePiece; why: 'pages' | 'text' }[] }
export interface ExtractTable { id: string; name: string; columns: string[] }   // t1, t2, ...
export type RowPlaces = Record<string, { place: Place; from: 'text' | 'picture'; unsure?: true }>;
export interface ExtractedRow { id: string; table: string; cells: Record<string, string>; places: RowPlaces }
export type NoticeCode = 'value_not_in_document' | 'row_shape' | 'lines_unused' | 'column_named_by_ai'
  | 'columns_over_limit' | 'pages_over_limit' | 'text_over_limit' | 'pieces_unread';
export type Notices = Partial<Record<NoticeCode, number>>;
/** Plain JSON, at most `LIMITS.stateBytes`. */
export interface ExtractState { v: 1; tables: ExtractTable[]; layout: Layout | null;
  turns: Record<number, Turn>; openingTries: number; done: string[];
  open: { piece: LinePiece; tries: number }[]; unread: Piece[];
  budget: number; tokens: number; turnsUsed: number; rows: number; pagesCounted: number[]; notices: Notices }
/** A line as the model sees it. `own` false: context. `sent` has the length of `text`. */
export interface ShownLine { line: number; page: number; role: DocLine['role']; text: string; sent: string; own: boolean }
export interface ExtractRequest { system: string; user: string; shown: ShownLine[] }
export interface OpeningAnswer { tables: { name: string; columns: string[] }[]; layout: Layout; turn: Turn }
export interface PieceAnswer { tables: { table: string; columns: string[];
  rows: { lines: number[]; cells: (string | null)[] }[] }[] }
export type SendSetting = 'all' | 'text' | 'none';
/** Equal to SourceBundle of @erp/intake but for its kind; TIMPU2S08B removes it. */
export interface DocumentBundle { kind: 'document'; tables: SourceTable[] }
export interface Estimate { pages: number[]; picturePages: number[]; lines: number; characters: number;
  turns: number; tokensIn: number; tokensOut: number; tokens: number;   // tokens = in + out
  minutes: number; over: number }
```

and `LIMITS` (`as const`) with `export type Limits = { readonly [K in keyof typeof LIMITS]: number }` (functions take `Partial<Limits>`: `Partial<typeof LIMITS>` would allow only the values themselves). Each with a short comment: `pieceChars` 1,500, `pieceLines` 20, `smallestLines` 5, `openingLines` 60, `openingChars` 6,000, `contextLineChars` 300, `contextBefore` 7, `contextAfter` 7, `sideBySide` 4, `turnMs` 15,000, `reserveMs` 1,000, `minTurnMs` 10,000, `outputTokens` 4,000, `turnsPerDocument` 400, `charsPerDocument` 200,000, `pagesPerDocument` 50, `rowsPerDocument` 20,000, `columnsPerTable` 50, `tables` 50, `linesPerRow` 8, `nameChars` 80, `namesCharsInAll` 8,000, `stateBytes` 256,000, `openingTries` 2, `triesAtSmallest` 2, `budgetTimes` 2.
These are not in the design and are decision lines: `openingChars` (60 long lines would not fit a turn); `contextLineChars`; `contextBefore` and `contextAfter` (a row has at most 8 lines, so 7 lines around a piece show every row that crosses its border: without them 3 of the 24 made-up text documents lose a row); and `namesCharsInAll` (the names of tables and columns go with every request and stand in the state: 50 tables of 50 long names would be 200,000 characters).

**Tests**, titles starting so: `wiring:` (at least 5): the settings of the task; the key exists; `@erp/intake` resolves; `outputTokens` equals the task's `maxOutputTokens`; no file under src/intake/documents imports `@erp/intake-docs` other than with `import type`. `names:` (at least 6): letter case, spaces, NFC, `<` against `‹`, a surrogate pair at the 80th character (79, 80, 81), an empty name, Arabic. `key-off:` one: a plan of `seedTenant` has `core` and not `intake.documents`. The existing knowledge tests prove that `neutral` and `cut` behave as before.

**The report** has a part `What exists:` of at most 20 lines: what of the adapter, the evaluation and the two packages the next steps rely on, and where the code differs from this brief.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU2S01').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu2s01-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpu2s01-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPU2S01.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPU2`, one line each, starting `- TIMPU2S01:`.
- **A test with a time limit that fails** is run once more alone, with nothing else running: if it passes, its figure goes into the report under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- the three new test files pass with the counts above
- `pnpm test packages/api-contract/test/contract.test.ts packages/server/test/ai/tasks.test.ts packages/server/test/knowledge` passes
- `git diff` of packages/server/src/knowledge/model.ts is two changed lines
- docs/DECISIONS.md ends with the heading `## Final build, track TIMPU2` and this step's lines

## Out of scope

- Any function of the reading. `SourceBundle` and packages/intake-docs/src/table.ts (TIMPU2S08B).
