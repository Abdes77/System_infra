# Review of TIMPU2S08C · A line perhaps hidden is not sent to the model

No changes needed.

## What was checked

**Getting a marked word to the model.** Every way to a request was followed: `planPieces`, `estimateReading` and `readPieces` take the marked lines out themselves; `buildOpeningRequest` and `buildExtractRequest` throw and name only the number. `chosenLines`, `openingLines`, `halve`, `pieceOf`, `linesOf` and `windowFinder` can hand a marked line on, but only to those two. A state cannot bring one in: `open` pieces are looked up among the visible lines, and one that is not there is dropped. Found tables hold no marked cell: the readers (HTML, Word, PDF) turn a table with one into lines, and give no table a marked heading as its name.

**A comparison on made-up documents** (a scratch test, removed again; not in the tree). 400 documents of 5 to 124 visible lines, with random marked lines, gaps of found tables, several pages, pages not asked for, headings, blank and over-long lines; some with small limits of pages, characters or rows, some with a model that fails on one line. Each was read without the marked lines, with them in one run, and with them cut after every wave (2,205 requests in the one-run readings). In all of them:

- requests and state equal those of the file without the marked lines, also when cut;
- the text at every place is the cell's value, on the right page;
- `unused` and `unread` name the same visible lines as in the plain file;
- the estimate differs in `hiddenLines` only, and that figure is right.

376 ended `done`, 24 `limit`; none came out as `hidden_only`, which the step's own tests cover.

**The pinned hashes are honest.** The test of point 7 was run against the source of 62546f2b76 (without its last line on `hidden`, which that code does not have): the same hashes, ids and `unused`.

**The rest by reading.** The way back from a request's number (also with marked lines in a row and beside a gap); the order of the checks before `hidden_only`; both feature keys read in every run; `hidden` made before any check, so it is the same in a run that sends nothing; `toBundle` and `placesOf`, whose order is the same with the document's numbers; no text of a line in errors, log, state or `hidden` (`detail` is a fixed text of the PDF reader).

**Tests and scope.** Existing tests changed only as the brief allows, and `endsUnsent` in `extract.test.ts` gained the two new fields of a whole `ReadResult`; that is stricter, not looser, and is in `docs/DECISIONS.md`. No path the builder was not allowed to change was changed. No file copied, no dependency added, no frozen contract file changed.

## Commands

- All 16 checks of the step exit 0: 28 tests of `visible.test.ts`; 64 files with 2,824 tests of `test/intake`, `test/ai-eval` and the KPI; 0 of 438 invented values through; typecheck, lint, check.
- The full `pnpm verify` was not run, as the brief says.

## For later steps (not findings)

- `characters` counts as JavaScript does (an emoji is 2), the notice of a PDF counts an emoji as 1. So `characters` can be a little above `unsure` though whole lines are marked. A screen should show one of the two figures, not their difference.
- `beforeCase` of `intake-extract-run.ts` expects every line of the document read before a case as a row. No such document has a marked line today; one that had would fail loudly.
