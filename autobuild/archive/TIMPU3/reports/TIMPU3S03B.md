STATUS: DONE

# TIMPU3S03B · The check of an answer about a picture, joining, places

A complete draft was in the working tree. It was checked against the brief and against S03A as reviewed. The source is kept as
it was drafted; changed were pictures-work.test.ts (its counted input) and the lines in `docs/DECISIONS.md`.

## Done when

### Every check of this step passes, and `pnpm verify` exits 0

The checks of `autobuild/plan.json`, run before the full verify (nothing under packages changed since):

- vitest over `packages/server/test/intake/documents`: `543 tests passed`, exit 0
- types of the test files, no line changed in existing tests, both files there, the two system texts, the document reader not
  loaded, lines of docs/DECISIONS.md: exit 0 each
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 (120 s together)
- the log of the full verify ends with `exit 0` and no file is newer: exit 0 (run after the verify)
- the two that read this report could not pass before it was written; they were not run after it.

Titles found, wanted in brackets: `picks:` 17 (10), `drops:` 11 (10), `places:` 11 (8), `joins:` 16 (12), `heading:` 7 (5),
`order:` 6 (4), `marks:` 4 (4), `work:` 5 (3).

Full verify: `pnpm verify` on all CPUs, alone, one run, log `.tmp/timpu3s03b-verify.log`:
`Test Files 3515 passed | 41 skipped (3556)`, `Tests 154218 passed | 89 skipped (154307)`, `verify: ok in 3467.4 s`.

Verify: exit 0

### The report has `Interface:`, `Work:`, `Repaired:`, `Tests corrected:` and `Risk:`

Below.

Interface:

`packages/server/src/intake/documents/picture-answer.ts`
- `checkPictureOpening(object: unknown, tables: readonly ExtractTable[]): { ok: false } | { ok: true; tables: ExtractTable[]; layout: Layout; turn: Turn; notices: Notices }`
- `checkPicturePiece(input: { piece: PicturePiece; object: unknown; picture: Band; height: number; tables: readonly ExtractTable[] }): { ok: false } | { ok: true; tables: ExtractTable[]; rows: ExtractedRow[]; notices: Notices }`

`join.ts`
- `joinPictures(rows: readonly ExtractedRow[]): ExtractedRow[]`
- `interface Ordered { row: ExtractedRow; page: number; line: number; numbers: number[] }`
- `isPictureRow(row: ExtractedRow): boolean`: by the id (`b<n>…`, `w<n>…`)
- `inOrder(rows: readonly ExtractedRow[]): Ordered[]`: the order of the bundle, each id once
- `type Rect = { x0: number; y0: number; x1: number; y1: number }`
- `interface Pair { a: number; b: number; ofSmaller: number; ofLarger: number }`
- `onEachOther(a: readonly Rect[], b: readonly Rect[]): Pair[]`: the pairs that share half or more of the smaller

`bundle.ts`
- `type Mark = 'text' | 'picture' | 'unsure'`
- `marksOf(state: ExtractState, rows: readonly ExtractedRow[], found: readonly FoundTable[]): (Mark | null)[][][]`
- `setKey(columns: readonly string[]): string` (now exported); `toBundle` and `placesOf` have the signatures they had

`types.ts`: `ExtractedRow.at?: { x0; y0; x1; y1 }` (numbers), `ExtractedRow.above?: string[]`; `NoticeCode` also `box_impossible`,
`cards_too_many`, `pictures_not_sent`, `pictures_held_back`.

`answer.ts`: exported as they were `stored`, `count`, `Column`, `columnOf`, `addColumn`; taken out of `checkPiece`
- `highestId(tables: readonly ExtractTable[]): number`
- `answeredTables(known: readonly ExtractTable[], shown: readonly ShownLine[], notices: Notices)`, which gives
  `{ tables, tableOf, namesOf, cellsOf, settle }`: the tables, columns and limits of one answer, for text and picture alike

Work: counted, in millions (`code` characters of source run, `matching` steps, `builtIn` entries, `memory` bytes); a test fails at
twice the figure beside it.

| Work | code | matching | builtIn | memory | whole test |
| --- | --- | --- | --- | --- | --- |
| `joinPictures`, 20,000 rows on overlapping bands | 52 | 1.9 | 1 | 58 | about 0.6 s |
| `joinPictures`, 20,000 rows, all of a band at one height | 72 | 1.8 | 1.3 | 86 | about 0.6 s |
| `checkPicturePiece`, 2,500 rows of 5 cells | 36 | 1.5 | 30 | 49 | about 0.6 s |
| `checkPicturePiece`, 500 rows of 50 cells | 41 | 0.7 | 7 | 57 | about 0.5 s |

The draft counted 5,000 rows of 50 cells in a hook, about 4 s of its 10. Now two smaller answers are counted, each in an ordinary
test with a limit of 5 s, and the largest answer is checked whole without the counter (0.8 s in the full verify). No limit was
raised. That the smaller ones still catch bad work was tried with two faults put into the source and taken out again:
- a loop over all earlier rows for each row: `code` 114 instead of 36 at 2,500 rows, the test fails. At 5,000 rows of 50 cells
  the code alone is 399, so by calculation this fault would not have doubled it.
- two system texts prepared again for each cell: that test fails (`matching` 306 instead of 1.5, memory 1,880 instead of 49).
  That run was stopped there, because the later tests would have taken minutes.

Repaired: nothing in the files of TIMPU3S03A; no fault of theirs showed. The change of its review (`checkDrawn` reads the size in
the JPEG header) does not touch this step: its pictures made by hand never go through `checkDrawn`.

Tests corrected: none

## Whether carrying a value on is right for every kind of column

No, for headings only. A band's leading rows that lack a value get that of the nearest earlier row, for every column whose `left`
and `right` are null. The answer has both null for a heading and also for a column whose values do not stand one below the other,
so code cannot tell them apart. In a list, an entry at the top of a band without a phone number can get the number of another
entry.

The brief is clear here (step 2 of "Joining"), so it is followed for bands. Each such cell is `unsure`, and its place is where the
value really stands. A column with sides is never filled so, nor any row after the first one of the piece that has the value.

To carry headings only, the answer would have to say which column is one, for instance a `heading` field in `pictureSchema` and a
sentence in the pinned system text. Both belong to TIMPU3S03A, so that was not done.

Deviations: each has its line in docs/DECISIONS.md.
- **`above` is left out for a `whole` picture**, where the brief makes no exception. Whole pictures are asked for business cards,
  whose columns mostly have no sides; a card without a fax number would get that of the last card of the photo before. To follow
  the brief to the letter, drop the condition `piece.kind === 'band'` at `above` in picture-answer.ts and its one test.
- The largest answer is not counted, but two smaller ones are (see `Work:`).
- Where both bands gave an entry and the reading that is kept lacks the heading, the other reading of the same entry is asked
  before any earlier row: a new heading may stand between that row and the entry. Also `unsure`.
- A box is compared with at most 50 boxes of the other band at one place, so that an answer of nonsense cannot cost each with each.
- A repeated row of one answer is dropped also when it stands in another table; one with an impossible box never is.
- A sentence of our instructions is refused also without the sign at its end.
- `checkPictureOpening` counts `column_named_by_ai` only for tables it adds, and makes one table of two answered ones with the same
  columns.

Risk:
- The wrong value carried on, described above. It is marked, but a person may still pass over it. How often it happens is unknown
  without a live model; TIMPU3S05 should have a list across two bands whose first entry lacks a value.
- No value read from a picture is checked, only marked: the rule of the brief. The preview has to show `picture` and `unsure`.
- Two bands that give very different boxes for one entry (less than half shared) leave it twice.
- Each row is in one pair, so an entry given by three pieces would stay twice. As bands and halves are cut now (at least 280 rows
  for a half, 84 of overlap) no pixel row is in three of them; with other `limits` that has to stay so.
- For TIMPU3S04: `joinPictures` finds bands by the ids of `bandPiece` with `.<n>` behind; other ids are not joined.

Verify notes: one full run, green; nothing was run again.

Time notes: no test failed on its time limit.

Existing code (rule 14): nothing generic here; no search in a registry, nothing copied, no dependency added.

Skipped: none.
