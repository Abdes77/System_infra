STATUS: DONE

TIMPU3S06, Independent review: the author of a hostile picture

Verdict: no critical finding. One high one and seven medium or low ones, all repaired with a test. With the source of pictures as it is today (test code, fresh bytes for every drawing) no way was found to send a held picture, a wrong picture or its bytes to a log.

How it was made: an independent agent that had not seen the building did a first round. This session read all of its changes and the code around them, completed them, and ran everything the first round could not run. It found two faults in that round's own repairs (findings 2 and 3 below say which).

Verify: exit 0

## Findings:

Paths are under packages/server/src. The tests stand in packages/server/test/intake/documents/pictures-attack.test.ts.

1. HIGH, only with a source that uses its memory again (attacks 2 and 4). The bytes at hand are the source's own. A source that writes the next page over the last one put a page stated `some` into the turns of other pages (the first round saw this on the old code). No source does this today; the reader's own call (TIMPUR) could.
   - Repair: a SHA-256 of each picture when it is judged, compared right before the turn leaves (`isAsDrawn`, intake/documents/picture-loop.ts:370; extract.ts:687). If one differs, no picture of its page goes with the wave and the page rests until the next run.
   - The first round still sent the other pictures of such a page in the same wave, against its own comment. Now the whole page rests.
   - Tests: "attack 2: a source that writes the next page over the last one ...", "attack 2: one picture of a wave written over ...".
2. MEDIUM, needs a state changed by hand (attacks 6 and 7). An open piece that is no band and no whole page was drawn again and again until the deadline. A piece out of the page, of another turn or with another id was read beside its bands and gave rows twice. A piece listed twice was paid twice.
   - Repair: such a page is cut anew, and only what is neither read nor given up is asked (`isOwn`, `repair`, `plan`, `unsettled`, picture-loop.ts:241, 258, 599, 612).
   - **Fault of the first round, repaired:** it asked the whole page again. Bands already read were paid a second time. Where a band had been halved, a row of the overlap came three times and stood twice in the bundle (seen: "Dish 14" twice, 57 rows counted for 30 dishes). Now each turn is paid once and each row given once.
   - Tests: "attack 6: an open piece that no drawing can give ...", "attack 7: an open piece that is none of its page ...", "attack 7: of a band that was halved ...", "attack 7: a piece that stands twice ...".
3. MEDIUM, attack 8. Of two different rows at one place in the overlap of two bands one was dropped, and the other was marked as an ordinary reading.
   - Repair: values that differ are `unsure` in the row that stays (`differs`, `withDoubt`, intake/documents/join.ts:240, 249).
   - **Gaps of the first round, closed:** it raised no doubt for `4` against `14` (a part of the text), for a value that only the dropped reading had, nor for a dropped row of another table. The last two make the whole row `unsure`, since an empty cell has no mark.
   - Tests: "attack 8: of two readings of one place that differ ...", "attack 8: a number that is a part of another number ...", "attack 8: a value or a table that only the dropped reading has ...", "attack 8: equal readings, and one that an edge cut, raise no doubt".
4. MEDIUM, attack 6. Three runs in which the database was away while a page was counted made the page unread (left open by the review of TIMPU3S04).
   - Repair: such a run takes back the tries of its good drawings, as `tokens` and `daily` do (extract.ts:536).
   - Can a page then be drawn or asked without end? Within a run, no: a run ends at the first page that cannot be counted, and nothing was asked. Drawings that failed stay counted, so a page that cannot be drawn is given up after three of them. Over many runs, yes: while the database is away every run draws a page again. It is the same while the provider is away (tried: 8 runs, 8 drawings, no tries used), so the code has no limit of its own here in either case. How often a run starts is the caller's to limit; see For TIMPU.
   - Tests: "attack 6: a database that is away costs a page none of its tries", "attack 6: with the database away a run draws until one page is good ...".
5. LOW to MEDIUM, attack 5. A value could hold signs that turn the direction (U+202E), so a person sees another value than is stored. Repair: taken out of values from pictures (intake/documents/picture-answer.ts:101, 229). Test: "attack 5: signs that turn the direction ...".
6. LOW, attack 1. `cleanMessage` let bytes through that an error repeats as numbers (`[255,216,...]`) or as base64 with escaped signs (`\/`, `%2F`). Not seen from a provider. Repair: adapters/model-files.ts:78. Messages of 2 MB made to slow it down took at most 52 ms. Test: "attack 1: bytes repeated as numbers ...".
7. LOW, attack 5. A sentence of our instructions in full-width letters, or with unseen signs between the letters, passed as a value. Repair: `folded`, `isOurs`, picture-answer.ts:78, 94. Test: "attack 5: a sentence of ours is found in wide letters ...".
8. LOW, a state changed by hand (attacks 4, 6 and 7). `held` with any word was given on to the person as the reason; a page or a piece that is `null` ended the run with a TypeError; tries below 0 never ran out. Repair: `heldIn` and `repair`, picture-loop.ts:204, 258; this session added an `openPictures` that is no list. Tests: "attack 4: a reason in the state that is none ...", "attack 6: tries below 0 ...", "attack 7: pages and pieces that are null ...".

A small change that is no finding: each field of a piece is read once (`readOnce`, picture-loop.ts:102). Test: "attack 2: a piece that says something else at each reading is read once".

Do the tests fail without the protection? This session took 25 protections away one at a time, each with a run of pictures-attack.test.ts, and restored the source each time. 22 were caught at once. The other three:
- tries below 0 of a piece: no test caught it; the test was extended and now does;
- a second check for double pieces: it did nothing beside the first, and was removed;
- a comparison of tables in `withDoubt`: it made no difference a test could see, and was removed.

The check `fits` was not tried here. In the first round the file ran into its time limit without it, which proves no more than that.

## Probed:

"First round" marks what this session did not repeat.
- 1: errors with the request in every field, logs, usage rows, the listener, a late rejection (tests). First round: after a run none of its 7 pictures was still held (WeakRef and gc in a script; no test, since it needs `--expose_gc`).
- 2: four turns answered in reverse, two tenants at once, a drawing of an ended run that arrives during the next one.
- 3: the diff command of the brief prints adapters/email-provider.ts and adapters/index.ts, so model-unchanged.test.ts was run against the old code (4117a99956, in a worktree of its own, removed afterwards): **30 of 30 pass**. The two files came with main: the time of a message in the fake mailbox, and an export set over more lines. Neither touches a model call.
- 4: 15 values that look like `none`; a statement that changes between reads; held in the middle of filling a wave; pages listed twice; pages called `text` or `empty`; three runs with everything held. First round: the texts claim no more than the rule knows.
- 5: huge, negative, crossed and missing boxes, NaN and Infinity, 10,000 columns, names of Object.prototype, names that close `<tables>`.
- 6: "turn 90" for ever, wrong strips of six kinds, a source that hangs in every run, pictures of exactly 3,750,000 bytes and one more, the provider away in 8 runs.
- 7: a state without `pictures`, a page drawn higher than before.
- 8: a band that nobody can read: each missing row stands in a part told as unread.

Tests corrected: none

No line of an existing test was changed. pictures-attack.test.ts is new in this step.

## Left open:

- Our instructions in letters of another alphabet that look the same, or cut in two cells, stay a value. They are no secret.
- Direction signs in the name of a column (the model's own words, `column_named_by_ai`) are not taken out.
- An entry of `openPictures` that is `null` or has no page is dropped: nobody can say which page it was of. State changed by hand only.
- A state in which the turn of a page itself was changed by hand gives that page's rows a second time in the other turn.
- A drawing that is not what was asked for and says `some` is not used, but does not hold the page (the brief: judged after `fits`). The page may be drawn again in the next run, and pictures of it stated `none` earlier in the run still go.
- A page whose bytes were changed before its turn was already counted for the day. The count stays, and the page is not counted again.

## For TIMPU:

- A page that was asked and gave no row is told nowhere: `unread` is empty, no notice, `done`. The same for a page whose look says "none", and for one that lies wrong and whose look also says the wrong turn. The caller can see it: `state.pictures[page]` with `rows: 0`. Say it to the person.
- Two rows at one place: the one that stays is `unsure`, the other one is not shown. The text beside `unsure` should say "or a second entry stood here".
- A value in the column beside it: only the place of the cell shows it.
- Limit how often a reading is started again after `away`. The reading has no such limit: each run draws its pages again, and with the provider away sends them again.

## For TIMPUR:

- The bytes of a drawing belong to the caller: never write into them again, nor give two pieces the same memory. Two pieces of one drawing with the same bytes and the same size are not noticed by `checkDrawn`.
- `toPage` must answer for every box and never throw: it is called again when the answer is there, and an error there ends the run without its state.

Fable: done on Opus, sufficient by the rule of 22 December 2026

## Done when

- Every check of this step passes. Run as they stand in autobuild/plan.json, after the last change to the source:
  - the tests of the reading and the adapter: `880 tests passed`. By title: attack 1: 10, 2: 11, 3: 16, 4: 13, 5: 8, 6: 12, 7: 10, 8: 10 (90 in all, 71 asked for)
  - the other evaluation tests: 15 files, 644 tests passed
  - `node tools/kpi/intake-extract.mjs --print --gate`: exit 0; KIMP33I 0 of 438 invented values, target met; KIMP35 100 % (38 of 38 cases), target met; KIMP33 and KIMP34 not live (no model key)
  - types of the tests, lines of existing tests, the two system texts word for word, the document reader not loaded, the line in FABLE_OWED.md: exit 0 each
  - typecheck, lint and check: exit 0 each
  - the two checks that read this report: exit 0 each, run on it before its last correction of two figures
- `pnpm verify` exits 0: `verify: ok in 5444.9 s`, `exit 0` (3800 test files and 173722 tests passed, 42 files and 92 tests skipped). Nothing under packages, tools or apps was changed after it (the step's own check of that: exit 0).
- pictures-attack.test.ts has 43 tests: attack 1: 4, 2: 6, 3: 2, 4: 6, 5: 5, 6: 8, 7: 6, 8: 6.
- The report has the eight parts asked for.

Verify notes: one run, no test failed, nothing was repeated.

Deviations:
- "Whatever its outcome" of the brief of TIMPU3S04 no longer holds for the tries of a good drawing when the database is away (finding 4, docs/DECISIONS.md).
- No new evaluation cases: the tests prove the same, and the number of cases the KPI asks for stands in tools/kpi, which is protected.

Skipped: no live check belongs to this step.

Use of existing code: no search. Everything here is specific to this reading; SHA-256 is Node's own.
