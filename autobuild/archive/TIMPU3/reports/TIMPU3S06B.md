STATUS: DONE

TIMPU3S06B, Repair what the second reading found

All 11 findings are repaired. Four existing expectations claimed the faults of findings 1 and 2 and were corrected (see Tests corrected). The whole package run ended with exit 1, for 3 cases of one file that is known to be red that evening; that file passed alone after midnight (see Test notes).

Package tests: exit 0
Test notes:
- The line above rests on two runs, both in `.tmp/timpu3s06b-packages.log`. **The whole run itself ended with exit 1**: 1 file failed, 1,698 passed, 38 skipped; 3 cases failed, 44,664 passed, 81 skipped. It ended at about 22:45 UTC on 31 December 2026.
- Red were only these 3 of the 18 cases of packages/server-admin/test/lifecycle/archive.test.ts: "a database that cannot be read is reported and does not stop the others", "copies in slices stopped by the budget and by an error, and the files hold exactly the rows", "a copy made again overwrites the same files and their rows, whole after one more stop". Board order 1297 names them as a fault of main's tests from 22:00 to 24:00 UTC. This step does not touch that code; the cause was not searched for and the test not changed.
- As the coordinator ordered, the file was run alone after midnight, at 00:02 UTC on 1 January 2027, and appended to the same log: 18 of 18 passed, exit 0. So the `exit 0` at the end of the log is that of this second run. The whole was not run again.
- An earlier whole run was stopped by me (exit 130) because a new test of this step was red in it; its log was overwritten. The cause was a real fault, see finding 11.

## Done when

1. Every check of this step passes. Run one by one from the plan, after the last change to source and tests:
   - tests of the reading and the adapter, with the counts for `attack` and `finding`: exit 0, "909 tests passed"
   - other evaluation tests: exit 0
   - `node tools/kpi/intake-extract.mjs --print --gate`: exit 0; KIMP33I 0 of 438, KIMP35 38 of 38, KIMP33 and KIMP34 not live
   - types of the tests: exit 0
   - reader not loaded, picture functions only in page-source.ts: exit 0
   - typecheck, lint, check: exit 0 each
   - line in docs/DECISIONS.md: exit 0
   - package log newer than all changed files and ending with `exit 0`: exit 0
   - system texts word for word: exit 0
   - Not run: the two checks that read this report (lines corrected in tests, lines of the report), since the report is the last action.
2. Each finding has a test that was red before its repair: 22 of the then 25 new tests were red with the six source files of HEAD and green with the new ones. Not red, as they hold what must stay: "finding 1: two readings that agree ...", "finding 11: ordinary words ...", and the first form of the test with a long message. Those of finding 6 were made sharper afterwards and were red again with the old picture-loop.ts, with the rows missing. The test with the seeds and the last form of the long message were not run against the whole old code.
3. This report has the four parts.

## Findings:

Sources are under packages/server/src, the tests in packages/server/test/intake/documents/pictures-repairs.test.ts.

1. `isCutAt`, `covers`, `asRead`, intake/documents/join.ts:202, 263, 252. A shorter value is taken for cut only when the box of the dropped row ends within 10 pixels of the edge of its band, the row that stays goes on more than 10 pixels beyond it, the value is the beginning (upper band) or the end (lower) up to a space, and what it lacks holds a letter. Otherwise both must be equal. All pairs of the brief are marked.
2. `withDoubt`, join.ts:279. A row that the two bands gave to different tables is unsure as a whole.
3. join.ts:263. `NUMBER` is gone; `Menu 1` / `Menu 1 200 g beef` and `2 eggs` / `Breakfast - 2 eggs` raise no doubt where the edge cut them.
4. `repair`, `mustBeOpen`, `unsettled`, intake/documents/picture-loop.ts:287, 332, 704. The open list is made anew in every run from height, turn, `done` and `unread`; of the old list only the tries count. This also closes the first line under "Left open" of TIMPU3S06.review.md, and the second one as long as the list still names one of the halves.
5. `repair` goes through all planned pages of the state, also those not asked in this run (picture-loop.ts:287).
6. `cutBefore`, `drawFirst`, picture-loop.ts:253, 763. A page goes on at its own turn and in the kind its pieces show, not as another page's look says.
7. `mustBeOpen`, picture-loop.ts:332. A complete page gets nothing and is not drawn; only a page whose height is missing or cannot be is drawn, once.
8. `looked`, picture-loop.ts:651, and `toLookAt`, :616. `none` about the first band of a tall page settles that band; the others are asked. In the tested documents the turns stay within the estimate.
9. `foundForOpening` moved to intake/documents/request.ts:91 and is used by estimate.ts:304 for the text opening and the look.
10. `any`, picture-loop.ts:152, which `isHiddenOnly` of extract.ts asks. Such a file now ends `done` with the scan in `unread` and `pages_over_limit`.
11. `DATA_RUN`, `RAW`, `beforeRaw`, `withoutData`, adapters/model-files.ts:79, 86, 103, 117. Found on the way: on a run of 8 MB the pattern ran out of stack and `cleanMessage` threw, the old pattern too (it held at 5 MB). Now only the first 100,000 characters are looked at.

Beyond the brief: "finding 4: no dish is lost without a word and none is read twice" damages the state at random between the runs of a document of six pages. 60 seeds are in the test; 3,000 were run once and passed.

Tests corrected: four expectations, each of which claimed what a finding calls the fault; the reviewer confirms or undoes them.
- packages/server/test/intake/documents/join.test.ts, "joins: a row that the edge cuts ...": `Fish so` / `Fish soup` and `read` / `Bread` were to raise no doubt. A horizontal edge cuts no word in two, and `read` / `Bread` is `male` / `female`. Now `Fish soup` / `Fish soup with cream` and `bread` / `Rye bread`; the box of the first whole row ends at 930, not 900.
- packages/server/test/intake/documents/pictures-attack.test.ts, "attack 8: equal readings, and one that an edge cut ...": `Fish so` / `Fish soup` and `4.50` / `4.50 kr` with the same box 16 pixels from the edge, where nothing was cut (finding 1 names `12.50` / `12.50 CR`). Now `Fish soup` / `Fish soup with cream`, and both pairs with boxes that the edge cuts; the helper `twice` takes the ends of the boxes for that.
- The same file, "attack 8: a value or a table ...": an entry of two tables with the same values was to raise no doubt; finding 2 says it is unsure.

Left open:
- Where an edge plainly cut an entry, a difference on a line that both bands saw can still pass, when it is words at the right end up to a space (`12.50` / `12.50 CR` beside a name of two lines). The answer has one box for the entry, none for a cell.
- A telephone number that really goes over two lines is marked when it was cut, since what it lacks has no letter.
- A tall page that is empty at the top and lies upside down or on its side has no second look: its other bands are asked as it lies, and if they give no row it ends `done` without rows, as any page without entries.
- A state whose `turns`, or whose height by a number that is possible but wrong, was changed by hand is trusted as far as no piece contradicts it.
- More rows are marked `unsure` than before. How many on real documents is not known; no live model was asked.
- No new case in the evaluation: none of its documents has a tall page, and the findings are held by the tests above.

For TIMPU:
- The caller can now get `done` instead of `hidden_only` for a file of hidden text with scans past the limit of pages. The hidden text is in `hidden` either way.
- Words of a provider behind raw bytes in an error are dropped, but for the sentence about a request that is too large.

Deviations:
- Finding 1 asks for more than the proposal (the row that stays has to go beyond the edge; a letter in what is missing), and keeps `SOUP` / `Soup` as one value, because an existing test has it; `mg` / `MG` are two.
- With another size of band (evaluation only) a page that comes out with another height than expected is drawn once more.
- All are lines in docs/DECISIONS.md.

Skipped: no live check belongs to this step.

Use of existing code: nothing searched; the step is platform-specific code and small glue. No dependency added, no file copied.
