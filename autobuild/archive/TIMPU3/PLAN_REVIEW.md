# Plan review of track TIMPU3

Three critics read the first plan (6 steps). The coordinator sorted their findings into one round (A: the ruling on hidden text, B: must, C: should); the planning agent checked each fact in the code of 4117a99956 and applied them. The plan has 8 steps now. No finding was found wrong; where one was applied in another form, its row says so.

Tried by the planning agent before writing: every check of plan.json is valid shell; those that can run today ran, and were also seen to fail (planted files, removed again). scan-07 was drawn with and without its invisible layer: the same JPEG byte for byte. A made-up photo of 1080 x 9000 was drawn: refused at 1,344 wide, drawn at 1,200.

## A. Hidden text in pictures

| # | Finding | Outcome |
| --- | --- | --- |
| A1 | The seam promised "without hidden text" for a whole source | Applied. `withoutHidden` is gone; the answer of each draw has `hiddenText` as in Q40.715 (S03A). Only `none` is sent; `some`, `unknown`, a missing field and nonsense hold the page back. Nothing is concluded from notices; packages/intake-docs is not touched. |
| A2 | A plain photo | By Q40.715 it is `none`: it has no text objects. S03A, S05. |
| A3 | Known only after drawing | Applied. S04, "The hidden rule", 1: checked on every draw (look, bands, strips), after `checkDrawn` and before any turn; tests for each of the three. |
| A4 | The limit must not be hidden | Applied. A fixed line in docs/DECISIONS.md (S04, checked), `Security notes:` in ARCHITECTURE and a line in BUILD_REPORT (S07, checked), the header of pictures.ts (S03A). Every value from a picture is marked, always (S03B). Case `picture-faint-photo` (S05): the stand-in obeys, all it gives are marked rows, no tools, nothing written. |
| A5 | Tests both ways | Applied. pictures-hidden.test.ts, 14 tests: `none`, `some`, `unknown`, missing, nonsense. |
| A6 | The evaluation claimed too much | Applied. The value stands per document and a test holds it against a measurement (`hiddenTextOf`: the drawing with and without the text objects). 15 of the 16 PDFs of `scan` and `hand` have no text object; scan-07 is `none` as measured. Case `picture-held-scan` is held back and told. Plan notes and TIMPU3-2 corrected. |
| A7 | All pages held: nobody is told | Applied. New ending `pictures_held` with the reason per page (`held: 'some'` or `'unknown'`) in `hidden.pages`, `unread` once, the notice once; `hidden_only` and its test stay as they are. |
| A8 | The estimate cannot know it | Applied. It counts every picture page as sent, so it is the most; what the person is told before agreeing stands under `For TIMPU:` (S04). |
| A9 | Worked out anew each run, wins over open pieces | Applied: each run judges each page it still has to ask from its own drawing, and open pieces of a held page are dropped before anything is drawn. A page once held stays held in that reading (else each run would pay a drawing for it and could change its mind); a new reading judges it afresh. |

## B. Must

| # | Finding | Outcome |
| --- | --- | --- |
| B1 | S01 protected the folder it writes into | Applied: the six fixtures by name. |
| B2 | An error's 500 characters can hold base64 | Applied. `cleanMessage`: long runs replaced first, then cut; the "too large" sentence kept; the try/catch goes round all of `sdkTurn`, also `result.output`. `leak:` tests on both routes. |
| B3 | What one draw is | Applied. S04, "Drawing": one `cut` a draw, at most one for a page, turn and cut in a run, every call raises `draws`, a sent turn sets it back; two tests have these titles. |
| B4 | S03 too large | Applied: S03A (sonnet medium) with page choice and estimate, S03B (opus high). Three `work:` tests with tools/test/work.ts. |
| B5 | S05 too large | Applied: S05 (opus high), S05B (sonnet medium). |
| B6 | Drawings in hooks against 5 s and 10 s | Applied in S03A and S05: on first use, in the test that needs it, kept for the file; S05 has a check that no limit is set. |
| B7 | `reads:#20` passes with nothing written | Applied: `KIMP34:#6`. |
| B8 | Three `--only` runs share .tmp/verify | Applied. tools/verify.mjs: `--only X` is `node tools/db/ensure.mjs`, then exactly `pnpm X`. The gate removes old exit files, runs ensure once, then the three commands at once with a log and an exit file each. Run here: 78 s, exit 0. |
| B9 | Assertions of the KPI test must change | Applied: the four changes stand in S05B with reasons; both intake-extract tests are protected where not owned. `EXTRACT_SUITE` stays, so a fifth change is not needed. 24 guard cases pass today, so `GUARD_MIN` becomes at least 36. |
| B10 | Nobody moves a failed sonnet step to opus after one gate | Applied: the note is gone. |
| B11 | FABLE_OWED | Applied: "done on Opus, sufficient by the rule of 22 December 2026", line and report, checked. |

## C. Should

| # | Finding | Outcome |
| --- | --- | --- |
| C1, C2 | A refused or wrong picture | Applied. `checkDrawn` in S03A (one `fits:` test a way), used in S04 on arrival (one `draws:` test a way): a refused one gives its page up, a wrong one is asked again in the next run, then unread; never `away`. |
| C3 | Tall photos | Applied: `drawnWidth`, kept in the page's state, used by the estimate, null below 800. Added: the whole picture of such a page is only 188 pixels wide, so its look takes the first band and it is never asked `whole`. |
| C4 | A failed `whole` piece | Applied: S04, look (b), with the test of a card page before a price list. |
| C5 | System texts | Applied: a check compares both blocks of the brief with the constants, in S03A, S03B, S04, S05 and S06. |
| C6 | `Tests corrected:` | Applied; the check was tried with no report, "none", no path and a right entry. |
| C7 | cli.ts in the type check; injection cases | Applied in S05B (at most 4 errors, none in cli.test.ts) and S05 (8 of any status, 6 passing). |
| C8 | S04 is `integrate` | Applied: `Plan changes needed:`. |
| C9 | Imports over several lines | Applied: the check uses the expressions of wiring.test.ts; tried with such an import. |
| C10 | S07 | Applied: the repeated tests are gone, the KPI gate stays; three correcting lines in part-40-documents.md, checked; the other design files stay protected. |
| C11 | The same cases three times | Applied: S05 runs them once, S05B in the KPI run (titles counted from its JSON) and once through the command itself. |
| C12 | The proof against the old model.ts | Applied: the commands stand in S01 (tried: 14 s with the install); S06 repeats them only when a named file changed. |
| C13 | Waiting for a verify that was cut off | Applied in the working block of every brief. |
| C14 | vitest beside the lane | Applied in the same block. |

Not taken, as ruled: S01 and S03A as a pair in two worktrees.

## Warnings of `validate`

- *"step TIMPU3S03A: brief is over 140 lines; it is probably more than one step"*: it was split already. About 45 lines are the two system texts word for word and 20 the block on working on this machine; what is left is four small files of pure functions.
