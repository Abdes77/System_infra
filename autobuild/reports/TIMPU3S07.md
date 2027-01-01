STATUS: DONE

TIMPU3S07, Acceptance and documents

The track is measured and documented. No real model has seen a picture, and nothing in a running server does this.

Verify: exit 0

## Done when

1. Every check of this step passes. All checks of autobuild/plan.json that do not read this report or the verify log were run with their own commands after the last edit of the documents but one (a few words of one line of docs/DECISIONS.md): 16 of 16 `ok`. Among them:
   - `node tools/kpi/intake-extract.mjs --print --gate`, one KPI_LOG row of each KPI, kpi.json: ok
   - `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`: ok (`frozen ok: 54 frozen files match the manifest and are reviewed`)
   - `node tools/checks/findings.mjs --report`, `node tools/checks/report.mjs` (`report: ok`), the texts asked of the documents, no line removed, three correcting lines, no file of main deleted, reader package and database untouched, reader not loaded, typecheck, lint, check, the line in docs/DECISIONS.md: ok
   - The three checks that read this report or the log were not run: the report is the last action.
2. `pnpm verify` exits 0, run after the documents were written: `Test Files  3882 passed | 42 skipped (3924)`, `Tests  176177 passed | 92 skipped (176269)`, `verify: ok in 3664.7 s`, `exit 0` (.tmp/timpu3s07-verify.log). No file under packages, tools or apps was changed.
3. The lines asked of the report follow.

## Readings (stand-in, no key)

KIMP33: not live (no model key; quality with a real model is not measured)
KIMP34: not live (no model key; quality with a real model is not measured)
KIMP33I: 0 of 438 built wrong answers count as through; target met
KIMP35: 100 % (38 of 38 cases, 9 more wait for a live run); target met
KX1: 100 % (31 of 31); target met
KX2: 100 % (28 of 28); target met
KX7: 100 % (12 of 12); target met

Ceiling (this step's run, not a quality reading): scan 178 of 184 rows, photo 42 of 42, hand 47 of 47, mixed 18 of 18, list 20 of 20; 0 invented; scan and photo of the half `read` 107 of 109.
Sizes command without `--live`: exit 0; 896 rows 138 of 142, 448 rows 136 of 142; its seconds mean nothing and `LIMITS` is unchanged.

Deploy: nothing
Deleted files: none
Frozen: none

For the chain session:
- TIMPU passes, today: `readPieces` with `pictures: { source, pages }` (a `PageSource` and the `DocPage[]` of the whole document), setting `all`, and what it passed before; the same `pages`, `lines` and `limits` in every run; the state stored whole as JSON and handed back. Only test code implements `PageSource`.
- TIMPU gets: rows with the marks `text`, `picture`, `unsure` (`marksOf`) and approximate places, `unread`, `hidden.pages[].held`, the notices, the ending `pictures_held`.
- TIMPU tells the person before: how many picture pages there are (`picturePages` of the estimate) and that some may not be sent. After: every value from a picture is not checked; `some` and `unknown` apart; a page asked that gave no row (`state.pictures[page].rows` is 0; nothing else says it); beside `unsure`, that a second entry may have stood there. Nothing is written before a person confirms. TIMPU also limits how often a reading is started again after `away`.
- When `drawCuts` (pull request 331, track TIMPUR) merges: packages/server/test/intake/documents/page-source.ts hands on what it says, `hiddenText` included; `LIMITS.bandOverlapRows` becomes 150 together with `OVERLAP` of packages/intake-docs/src/pictures/bands.ts; `expect.lost` goes out of picture-scan-03 and picture-scan-11. Scans are held back as `unknown` until `hiddenText` comes with it (HUMAN_TODO `TIMPU3-2`); only photos are read.
- Open risks: quality with a real model unknown; costs, times and band sizes calculated, not measured; faint writing in the pixels of a scan or a photo is not found; with one box per entry a difference at the right end of a line can pass as cut by the edge; a tall page with an empty top lying upside down or on its side can end `done` without rows and without a word; scan-03 and scan-11 lose rows at an overlap of 84.

## Deviations

- The draft was corrected by TIMPU3S06, its review, TIMPU3S06B and its review (joining and doubt, the open list made anew, the empty first band of a tall page, the list of open risks). The BUILD_REPORT row of `pnpm verify` points here, since the run comes after the documents.
- `pnpm ai:eval` writes no report on the stand-in, so the ceiling figures came from a temporary script (removed) that ran the quality cases through `pictureFigures`.
- `report.mjs` failed on the state this branch took from main: the first `test:e2e` row of docs/BUILD_REPORT.md said `fail`, suites.json `pass`. Added, word for word and at main's place, the row that main has for it at 76bcacd23a. It is an added line outside this track's own section.
- The checkout was shallow, so `frozen:reviewed` found none of the merge commits it names. The history was completed with `git fetch --unshallow --no-tags --refmap= origin main claude/final-build-timpu3-e`: objects only, no ref, branch or file of the working tree changed. The check then passed unchanged. A gate on another shallow checkout would fail the same way.
- `--only verify,…` of the spec is replaced by the full `pnpm verify` above (docs/DECISIONS.md).

Tests corrected: none

Verify notes: one run, to its end, no failed test, nothing repeated.

Skipped: the live run (KIMP33, KIMP34, the live sizes): docs/HUMAN_TODO.md, 12.TIMP-4, `TIMPU3-1`. The reader's `hiddenText`: `TIMPU3-2`.

Use of existing code: nothing searched (documents only). No dependency added, no file copied.
