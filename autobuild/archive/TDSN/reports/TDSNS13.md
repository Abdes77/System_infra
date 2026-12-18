STATUS: DONE

# TDSNS13: documents for track TDSN

Added only (no line removed): section `## Design packs (track TDSN)` at the end of `docs/ARCHITECTURE.md` (with the QDSN.8 paragraph: loaders of `indexRoute` and `pageRoute`, `page-data.ts`, cold start, `page-data-pages.test.tsx`); `## How to add a design pack` in `docs/HOWTO.md`; a "Design packs (track TDSN, 11 December 2026)" block with two rows in `autobuild/UI_DEFERRED.md`; three rows in `autobuild/FABLE_OWED.md` (TDSNS10 `9cc76a7b`, TDSNS10 (review) `650cc980`, and the plan completeness critic, because `autobuild/PLAN_REVIEW.md` says it would have been fable and ran on opus); two `- TDSNS13:` lines at the end of `docs/DECISIONS.md`.

## Done when

- `pnpm verify`: ran in full in the background; ends `verify: pnpm test ok in 838.7 s`, `verify: ok in 838.9 s`, exit 0. (A first foreground run hit my own 590 s shell timeout, not a failure.)
- The three `checks` of this step in `autobuild/plan.json`, run one by one with bash: all exit 0 (no line removed, headings once, every named term in the two sections, UI_DEFERRED and FABLE_OWED rows, `- TDSNS13` lines). `pnpm check` also ok.

Deviations: none. The FABLE_OWED commits column uses `9cc76a7b` and `650cc980` (the two `TDSNS10` commits, the second is the review).
Skipped: none.
