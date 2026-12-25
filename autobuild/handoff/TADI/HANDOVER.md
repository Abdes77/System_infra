# TADI: where the track stands

- Branch `claude/final-build-tadi-e`; `main` f4948a84c is merged (read independently: `autobuild/reports/TADImergemain.review.md`).
- 13 of 40 steps are done. The run is **paused on purpose** in `ab.mjs`; TADIS01 was issued but never started.
- TADIS21 (one lock per Page) is built beside the script; why, and what that asks at closing: `autobuild/PLAN_NOTES.md`,
  "Taken over by chain E", point 1. Built when `autobuild/reports/TADIS21.md` exists, reviewed when `TADIS21.review.md` does.
- Owed with it: put back the decision line of 23 December (TADG taken in as a held branch) in `docs/DECISIONS.md`
  (`git show a36c5e17c:docs/DECISIONS.md | grep '^- TADI (23 December'`); a merge of the newer `main`.
- Then nothing is free: TADIS01 needs TADK, TADH and TADS in `main`; the Meta subscription in 09b and 11c also TADF2S04h; 10d TADM; 14b TADV.
- To go on when they are in `main`: merge it, `node autobuild/ab.mjs takeover` (a new session), `resume`, build TADIS01.
- Everything the later steps must take in is in their briefs and in PLAN_NOTES; the KPIs were not measured since the merge.
