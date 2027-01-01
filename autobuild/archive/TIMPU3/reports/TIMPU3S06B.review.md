# TIMPU3S06B: review

Verdict: one fault in the repair of finding 8, medium, repaired with a test. The other ten repairs held against what was tried here.

## Found and repaired

1. MEDIUM, no damaged state needed, `looked` in packages/server/src/intake/documents/picture-loop.ts. A page could still lose all its entries without a word.
   - How: page 1 holds cards and stands at 90. So page 2 (400 x 1200) is taken as one whole picture at 90, and nobody can read it, twice. Its own look shows only the first band as the page lies in the file, which is empty, and says `none`. The failed picture was then dropped, the other bands were read lying on their side, and the run ended `done` with `unread` empty and 8 of 16 dishes missing.
   - Cause: an empty part of a page was taken to settle a failure of the whole page.
   - Repair: the failed picture goes into `unread` with `pieces_unread`. The other bands are still asked when the look gave another turn. At the same turn the page is given up, since its bands would show what failed already.
   - Test: "finding 8: a whole picture that failed is told, as an empty top says nothing of it" (three cases, each also with a second run). Red with the old picture-loop.ts, green with the new one.
   - Cost: when the bands then do give the entries, the page is named as unread all the same. One line in docs/DECISIONS.md.

## Attacks that are not in the builder's report

- The one above.
- 1,500 made-up documents of four pages each (bands, cards and tall pages at all four turns), with failed turns, outages, failed drawings, lost heights and damaged lists between the runs. All ended `done`, no row or dish came twice, and nothing was missing without a word. With the look at a tall page forced to `none` in every second one, two kinds of loss were left out of the count: up to two dishes that stood in that first band, as the made-up look was wrong there, and pages read at a wrong turn, which the builder names under "Left open".
- `joinPictures` with nine pairs: merged entries, two equal neighbours, entries side by side, a column that only one reading has, a box past the edge, one line cut in half, another table with a heading above. No dropped value that differs went without a mark, except a beginning or an end of the kept value at a cut edge.

These were run in a temporary test file, which was removed.

## Left open

- One line that the edge cuts through the middle counts as cut: `Nuts` / `Nuts free` with boxes 882-896 and 882-908 raises no doubt. The fuller reading stays. It is the same limit as the first line under "Left open" of the builder's report: there is one box for an entry, none for a line.
- The builder's other lines under "Left open" are right as written. The one with most weight: a tall page with an empty top that lies upside down or on its side can end `done` without rows and without a word, when no whole picture of it failed.

## For the coordinator: the line `Package tests: exit 0`

The log does not show a whole run that passed. The whole run ended with `exit 1`: 3 tests failed, all in packages/server-admin/test/lifecycle/archive.test.ts, and 44,664 passed. The `exit 0` at the end is of that one file, run alone later and appended (18 of 18). The brief asks for the whole to be run again in that case. The builder's report says all this openly and gives an order of the coordinator as the reason; that order was not checked here. The package tests were not run in this review, as the brief says, so after the repair above only the checks below were run. The full verify of TIMPU3S07 has to cover the rest.

## Tests corrected

Tests corrected: none by this review. The four expectations the builder changed are confirmed:
- packages/server/test/intake/documents/join.test.ts: `Fish so` / `Fish soup` and `read` / `Bread`. A horizontal edge cuts no word in two, and the second pair is `male` / `female` of finding 1.
- packages/server/test/intake/documents/pictures-attack.test.ts: `Fish so` / `Fish soup` and `4.50` / `4.50 kr` with boxes that no edge cut contradict finding 1; the entry of two tables with the same values contradicts finding 2. The new expectations ask for more marks, not fewer, and the cut cases stay tested with boxes that are cut.

## Checked

- Read: the whole diff; join.ts, picture-loop.ts, pictures.ts and picture-pages.ts whole; the cleaning of errors in model-files.ts; the run in extract.ts from the outcome of a turn to `applyPiece`; the new test file. Not read: the rest of extract.ts, bundle.ts, and estimate.ts beyond its diff.
- No path the builder was not allowed to change was changed. No frozen contract file was changed by the step or by this review. No file was copied from elsewhere, no dependency added.
- The first 11 checks of the step, run once after the last change to source, tests and decisions: exit 0 each. Tests of the reading and the adapter: 910 passed. Check 9 (package log) passes only because the step is committed: it does not look at the log then.
- `pnpm verify` was not run as a whole, as the brief says; its typecheck, lint and check were.
