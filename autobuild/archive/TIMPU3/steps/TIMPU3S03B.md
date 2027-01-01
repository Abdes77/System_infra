# TIMPU3S03B · The check of an answer about a picture, joining, places

## Outcome

The strict check of what the model says about a picture, the place of each value on the page, the joining of overlapping bands into one bundle, and the mark of each cell. Pure functions with tests, before the loop that uses them. (Q40.451, Q40.453, Q40.454 in part)

## Read

- docs/design/part-40-documents.md: D5, D7, D9, D11, section 10.2; autobuild/reports/TIMPU3S03A.md, `Interface:`
- packages/server/src/intake/documents/: pictures.ts, picture-request.ts, types.ts, names.ts, bundle.ts; answer.ts, whole
- packages/server/test/intake/documents/answer.test.ts, bundle.test.ts; packages/server/test/intake/ai-map-limits.test.ts lines 1055 to 1110 and tools/test/work.ts (work that is counted, not timed)

## Owns

- packages/server/src/intake/documents/: picture-answer.ts, join.ts (new); types.ts, bundle.ts, answer.ts (in answer.ts only the word `export` before what is reused, its comment, and a shared part taken out of `checkPiece` without a change in what it does); the files of TIMPU3S03A where a fault of theirs shows (say which, under `Repaired:`)
- packages/server/test/intake/documents/: picture-answer.test.ts, join.test.ts, pictures-work.test.ts (new); docs/DECISIONS.md

## Do not change

- packages/intake-docs, packages/server/src/adapters, extract.ts, estimate.ts, visible.ts, request.ts, page-source.ts, packages/server/test/ai-eval. Every existing test passes unchanged.

## The rule on values

No code can check a value read from a picture: nothing here says "right". So every cell of a picture is marked, always, and the person who confirms sees it. Two things are refused: a sentence of our own instructions, and what does not fit the form.

## The answer: picture-answer.ts

`checkPictureOpening(object, tables: ExtractTable[])` answers `{ ok: false } | { ok: true; tables; layout; turn; notices }`: `checkOpening(object, [])` does the names (with no lines shown a table's name becomes `Table <n>` and every new column is counted `column_named_by_ai`), then an answered table whose set of columns (`comparable`) is one of `tables` is that table, any other is added with the next free id, within the limits.

`checkPicturePiece({ piece, object, picture: Band, height, tables })` answers `{ ok: false } | { ok: true; tables; rows; notices }`:
- Tables, new tables, columns and limits as `checkPiece` does them with `columnOf`, `tableName` and `addColumn` and no lines shown. Share code; do not write the rules twice.
- A cell: `joinSpaces(stored(value))`; empty is null. A row whose `cells` are not as many as `columns`, or all null, is dropped (`row_shape`).
- **A sentence of our instructions is no value**: a cell that holds, compared with `comparable`, any sentence of 30 characters or more of the four system texts is null (`value_not_in_document`). No other check of a value is possible, which is why every cell is marked.
- The box: four finite numbers, each side at most 10 pixels outside the picture (then moved to its edge), left < right, top < bottom. Otherwise the row is kept, its place is the whole piece, and `box_impossible` counts it.
- The place of a cell: `{ page, box }`, the box on the upright page by `picture.toPage`: the row's top and bottom, and the column's `left` and `right` where both are finite, inside the picture and in order, else the row's own sides. `from: 'picture'`, always. `unsure: true` for the positions named in `unsure`; other numbers there are ignored.
- `ExtractedRow` gains `at?: { x0: number; y0: number; x1: number; y1: number }`: the row's box in pixels of the page as drawn and turned (bands are never scaled; for `whole` it is left out, as for an impossible box), and `above?: string[]`: the columns with `left` and `right` null whose cell is null in this row and in every earlier row of the same table in this answer.
- Two rows of one answer that lie on each other by half or more and have the same cells: the later is dropped (`row_shape`).
- More than `cardsPerPicture` rows from a `whole` piece: `cards_too_many`, once; the rows are kept.
- Ids `<piece.id>.<n>`. Nothing is thrown or logged, whatever the object holds.

New `NoticeCode`s: `box_impossible`, `cards_too_many`, and for TIMPU3S04 `pictures_not_sent`, `pictures_held_back`.

## Joining: join.ts, used by `walk` of bundle.ts

`joinPictures(rows: readonly ExtractedRow[]): ExtractedRow[]`, pure, whatever the order the rows come in (they come from several runs); without a picture row it gives back what it got.
1. **Overlap.** Two rows with `at`, of pieces of the same page and turn whose pixel rows overlap (read from the ids), are one row when the area they share is at least half of the smaller of the two. Best pairs first, each row in one pair. Kept is the one farther from its piece's cut edge: for the upper piece its bottom, for the lower one its top; a tie keeps the upper. The table does not matter.
2. **A heading above the piece.** For each name in `above`, the cell gets the value of the nearest earlier row (order of the bundle, any page, text rows too) of the same table that has one, with that cell's place and `unsure: true`. None: it stays empty. Only leading rows of a piece can have it, so a value is never carried over a heading.

`bundle.ts`: rows are ordered by the page of their places first, then as today. Where picture rows join a found table, its rows are ordered by page, stable; without picture rows nothing changes. New: `marksOf(state, rows, found): ('text' | 'picture' | 'unsure' | null)[][][]`, table, row, column exactly as `toBundle`; null for an empty cell and for a found table's cell.

**No work that grows with the square of the rows.** A document gives up to `rowsPerDocument` (20,000) rows. Pairs are looked for only between pieces that overlap, and in each only among rows whose pixel rows meet (sorted, not all with all).

## Tests (titles start with)

- picture-answer.test.ts: `picks:` at least 10, `drops:` at least 10 (among them every sentence of the four system texts, in other letters and with other spaces), `places:` at least 8 (all four turns).
- join.test.ts: `joins:` at least 12 (a row cut by the edge in one band and whole in the other; **two different rows close together stay two, also with equal cells**; two columns of entries side by side stay two; three bands in a row; halves; any order of rows gives the same), `heading:` at least 5, `order:` at least 4 (text page, picture page, text page; a found table going on in a picture), `marks:` at least 4.
- pictures-work.test.ts, `work:` at least 3, counted with `WorkCounter` and `overTwice` of tools/test/work.ts, never timed; today's figures stand beside each: `joinPictures` with 20,000 rows on overlapping bands; the same with all rows of one piece at the same height; `checkPicturePiece` with 5,000 rows of 50 cells against the sentences of our instructions (built once, not for each cell).

## Working on this machine

- **A session may be cut off.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests.
- `pg_ctlcluster 16 main start && pnpm db:setup` once before any test.
- **Slow commands finish sooner, without running less.** `pnpm typecheck`, `pnpm lint` and `pnpm check` at the same time take 77 s, in turn 142 s: one call, a log and an exit code each. Never two `vitest` runs at once, nor one beside a KPI, an evaluation or a full verify: they share one database. One `vitest` run beside **one** lane that does typecheck, lint and check in turn is fine; `pnpm verify` does the same. While you work, run only the files you touch. A script you write to check or measure something ends in about a minute, unless a reliable answer needs longer.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU3S03B').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes up to 50 minutes and the gate does not run it:
  `mkdir -p .tmp; nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu3s03b-verify.log 2>&1 & echo $! > .tmp/timpu3s03b-verify.pid`
  and then **one** background command that waits (`run_in_background`, time limit 2 hours): `until tail -n 1 .tmp/timpu3s03b-verify.log | grep -q "^exit " || ! kill -0 "$(cat .tmp/timpu3s03b-verify.pid)" 2>/dev/null; do sleep 10; done; tail -n 1 .tmp/timpu3s03b-verify.log`. If the last line is no `exit <code>`, the run was cut off: say so under `Verify notes:` and start it again. Change nothing meanwhile. Not again when that log ends with `exit 0` and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- **A test with a time limit that fails** is run once more alone: if it passes, its figure goes into the report under `Time notes:`; if it fails alone, the code is too slow. The defaults are 5 s a test and 10 s a hook; no test of this track sets another.
- A line of an existing test that you change or remove is named under `Tests corrected:` with the path of its file and the reason; else the line reads `Tests corrected: none`.
- Under `autobuild/` write only `autobuild/reports/TIMPU3S03B.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 5 MB: never open it whole), under `## Final build, track TIMPU3` (add the heading if it is not the last one), one line each, starting `- TIMPU3S03B:`.
- No live model call, no key, no server started, nothing pushed, no commit.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- every check of this step passes, and `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- the report has `Interface:` (every exported name with its signature as built), `Work:` (the three counts), `Repaired:`, `Tests corrected:` and `Risk:`

## Out of scope

- The requests and the seam (TIMPU3S03A); when a page is drawn, asked, held back or given up; the state (TIMPU3S04); the evaluation (TIMPU3S05).
