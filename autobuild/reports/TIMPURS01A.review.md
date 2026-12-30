# TIMPURS01A review

## Found and changed

1. **MUST, repaired: the look at a drawing could take a letter for seen because of what stands beside it.** Such a page got `none`
   although a trace of it was in the picture. Now each letter is judged by what it alone changes on the page
   (`packages/intake-docs/src/pictures/shown.ts`, new, used by `hidden.ts`). One on the bare paper, or on shapes of another
   colour, needs no drawing. For the others the page is drawn whole, once without all of them, and once without each group of the
   rest in which no two touch. What cannot be told apart gives `unknown`. `visible.ts` got a place for that judgement
   (`Judging.isShown`, instead of `drawnWith`), and exports four of its own parts. What `readPage` gives did not change.
2. **Small, repaired with it:** a word that was left out of a drawing moved those behind it on their line; now a letter is left
   blank and keeps its room.

A fault in telling hidden text, repaired in S01B.

Tests: 10 more in `hidden-drawn.test.ts` (words that anybody sees, however they are written, are `none`; more words over each other
than can be told apart are `unknown`). Ten further cases for point 1 are **not in the repository**: the coordinator has them as a
patch that applies to this file, and they join it with S01B. With them the file passes too (129 tests). No older test was changed.

## What changes for the caller

- A title that is filled through its own letters (modes 4 to 6, then a shape) is now `unknown`, before `none`: held back.
- Cost of the look, the middle of 10 in a warm process: text-01 54 ms (before 30), text-06 47 (21), clean-01 44 (24),
  scan-07 89 (90), scans without a layer 0. A page whose letters lie on or under something else: about 150 ms. The `Cost:` table
  of the builder's report shows the figures before this change.
- The look has 4 s from when the job was there. An early version of this repair was slower and gave `unknown` in `cuts:` cases when
  many processes started at once; the last one passed the whole package three times and the step's first check each time.
  Under a much higher load an honest page can still be `unknown`: the brief wants it so.

## Checked, nothing to change

- The wire: one `hidden`, only the three values, after the last picture and before `done`; a stop after the last picture keeps the
  pictures with `unknown`; `signal` stays `time`; something wrong said stays `corrupt`.
- The two documents, `likeABrowser(false)`, the reserve of time, releasing the canvases, text in patterns and Type 3 glyphs.
- `cuts.test.ts`, `cuts-caller.test.ts`, `pdf-runs.test.ts`: only what the brief names was changed; no expectation of `readPage`.
- All documents of the package: `none` on every page at 1,344 wide. No copied file, no dependency, no secret.
- Frozen contract files changed: none. Paths the builder may not change: none changed.

## Commands

The step's first check: exit 0, 212 tests. Its second: exit 0, 510 tests. The whole package: 32 files, 1,774 tests passed, three
times. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The whole `pnpm verify` was not run.

Changed after the whole verify:
- packages/intake-docs/src/pictures/shown.ts (new)
- packages/intake-docs/src/pictures/hidden.ts
- packages/intake-docs/src/pdf/visible.ts
- packages/intake-docs/test/hidden-drawn.test.ts
- docs/DECISIONS.md (two lines, TIMPURS01A, "(review)")
