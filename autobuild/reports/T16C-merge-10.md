# Merges of main 8, 9 and 10 (30 December 2026)

- **Merge 8** (main 37dc321c4c) and **merge 9** (main 2f26226093): `T16Cmerge8.review.md`, `T16Cmerge9.review.md`.
- **Merge 10** (main 0a1f28e748, commit e880bd9925): track TPO11 (posting to LinkedIn) and the keeper's repairs 24. Conflicts only in `docs/DECISIONS.md`, `docs/KPI_LOG.md` (main's part first, then ours; compared by script, no line of either side lost) and `tools/test/count-baseline.json` (both `sources`; total 156,140 = ours 150,272 + main's 155,658 - 149,790 of the common state; 89 skipped; all 3,466 files of both). It touches no code of this track, so it has no review of its own.
- Taken because `packages/server-admin/test/advertising/fees.test.ts` was red in a whole run of this track on 2f26226093 (board order 1160, repaired in main by 41fe3b23be).
