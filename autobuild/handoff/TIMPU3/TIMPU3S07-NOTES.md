# Draft of the TIMPU3S07 documents: what is left

Patch: tracked.patch (only added lines; 5 files under docs/). The grep checks of the step on these files passed in /home/user/wcopy.
Nothing was run (no vitest, verify, KPI, database, server). docs/DECISIONS.md, KPI_LOG and the report are not touched.

## Placeholders (all in docs/BUILD_REPORT.md)
- <S07: KIMP33>, <S07: KIMP34>, <S07: KIMP33I>, <S07: KIMP35>, <S07: KX1, KX2, KX7>, <S07: verify>
- <S07: its result and the number of findings, from the report of TIMPU3S06>

## Depends on TIMPU3S06's final report (no report yet; written from the code of this worktree)
- The attack review sentence in BUILD_REPORT (notes say: 1 high, 6 medium or low, repaired; do not copy without the report).
- ARCHITECTURE "The way of a picture page": the SHA-256 check before a turn, joining with `unsure` (value or whole row),
  direction signs taken out; "Security notes": a drawing that is not used and says `some` does not hold its page.
- BUILD_REPORT "Open": page asked without a row is told to nobody; only one of two readings at one place is shown; column beside.
- DECISIONS lines TIMPU3S06 in this worktree already differ from S06-NOTES.md (more on `withDoubt` and on cutting a page anew);
  the text follows the code and DECISIONS. Re-check if S06 changes code again.

## Figures taken from earlier steps, to confirm
- BUILD_REPORT: ceiling "scan 178 of 184, photo 42 of 42, hand 47 of 47; scan-03 4, scan-11 2 rows lost" is from TIMPU3S05,
  before S06's repairs, and marked so. Replace if this step's evaluation shows other figures.
- "All 26 picture documents are none" is from HIDDEN_TEXT and its test.

## Goes stale when other work merges
- Overlap 150: scan-03/scan-11 text in ARCHITECTURE, BUILD_REPORT, HUMAN_TODO TIMPU3-1; `expect.lost` in two case files.
- drawCuts / TIMPURS01A: "only test code implements PageSource", "only photos are read", TIMPU3-2.

## Added beyond the brief
- ARCHITECTURE and HUMAN_TODO TIMPU3-1 say that LIMITS.bandRows / bandOverlapRows and BAND_HEIGHT / OVERLAP
  (packages/intake-docs/src/pictures/bands.ts) change together: with `LIMITS` alone changed, drawings of cut `bands`
  would not fit (read from the code, not run).
