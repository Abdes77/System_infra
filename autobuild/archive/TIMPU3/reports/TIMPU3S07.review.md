# TIMPU3S07: review

Verdict: the step holds. No fault in the code, the readings or the checks. Five corrections to the documents, one of them (1) matters for track TIMPU.

## Found and repaired

1. MEDIUM, docs/ARCHITECTURE.md, the hidden rule. It said that until the reader says `hiddenText`, "only photos are read", and left out a condition: `heldBack` holds back every drawing without a statement, a photo's too. So the source has to state `none` for a photo, or nothing at all is read. Now said there.
2. LOW, docs/BUILD_REPORT.md, "Open". A known risk of TIMPU3S03B was missing: an entry for which two bands give very different boxes (less than half of the smaller one shared) is not joined and stands twice, with no mark that says so. Added.
3. LOW, docs/ARCHITECTURE.md, `marksOf`. It did not say when a value is `unsure`. Now: the model says so, two bands differ, or the value comes from a heading above.
4. LOW, wrong words. "Bands of 84 rows lose rows" (the overlap has 84 rows, a band 896); "All fourteen are repaired" (they are the fourteen after the first eight).
5. LOW, docs/HUMAN_TODO.md, `TIMPU3-1`. It did not say how the sizes command runs on the stand-in: without `--live`.

No test was added: only documents changed, no behaviour.

## Checked

- Read: the brief, the whole diff, and against it picture-loop.ts, pictures.ts, picture-pages.ts, join.ts, picture-answer.ts, types.ts, visible.ts, model-files.ts; most of bundle.ts, estimate.ts, extract.ts and picture-request.ts; page-source.ts; the reports of TIMPU3S04 to S06B with their reviews, those of S03A, S03B and S05B in part. Apart from the points above, the two new sections, the HOWTO lines, the three correcting lines of part 40 and the HUMAN_TODO items agree with them.
- The ceiling figures were measured again with a temporary script outside the repository: scan 178 of 184, photo 42 of 42, hand 47 of 47, mixed 18 of 18, list 20 of 20, scan and photo of the half `read` 107 of 109, 0 invented. The same as in the report.
- The `test:e2e` row added to BUILD_REPORT is the same, character for character, as main's at 76bcacd23a.
- The log of the full verify ends with `exit 0`: 3,882 files and 176,177 tests passed. The documents that verify could read were last written before it started (00:31 UTC). It was not run again, as the brief says.
- All 19 checks of the step, run once after the last correction: exit 0 each. `accept:run` wrote new times into docs/acceptance/suites.json.
- Not run again: the KX readings, and the sizes command.

No path under `protect` was changed by the step or by this review. No frozen contract file was changed. No file was copied from elsewhere, no dependency added.

## For the chain session

Beside what the builder's report lists, TIMPU needs:
- its `PageSource` states `hiddenText: 'none'` for a photo (finding 1);
- with the setting `text`, a file of marked lines and scans ends `hidden_only` and `unread` does not name the scans: tell of them from the estimate (TIMPU3S04, "For TIMPU").

Tests corrected: none
