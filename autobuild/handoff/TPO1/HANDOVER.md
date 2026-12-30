# HANDOVER, track TPO1 (chain C, on the copy claude/final-build-tpo1-c), 29 December 2026

Read `README.md` beside this file and `autobuild/RUN.md`, "One full verify for a group", first. Chain F's session and check-in no longer count.

- **State:** 6 of 34 steps done and reviewed (S01, S02, S03, S04, S04b, S05). `main` 4117a9995 is merged and its merge reviewed (reports/TPO1merge5.md and .review.md); the briefs are fitted to it (reports/TPO1briefs5.md). Full verify and browser suite have not run on the merge: the run of group 1 is the first.
- **Group 1** (S14, S10, S01b) is built, reviewed, on `main` 287ac68c80 (merged, review in reports/TPO1merge6.review.md): `group-1.patch`. **Its first full verify was RED** (30 December 2026: 10 of 11 parts green; test-8: apps/client/test/import-reasons.test.ts, no text for `oauth_refresh_held`, a code S01b added). The save message 10aa269335 "verified." is wrong: it was written before the result was read. S01b is repaired and reviewed again (in the patch); the second whole run began on 30 December 2026.
- The count baseline is repaired in it, with the texts of finding 4 of reports/TPO1merge6.review.md.
- **Written ahead**: `group-2.patch` (S07d, built and reviewed), on group 1; on it `group-3.patch` (S07 and S07e, each built and reviewed, their gate commands green with the database; joined, and the joined tree not tested yet); on S07e `s12-unfinished.patch` (S12, build and first half of its review; two new database cases and the gate commands owed), to go on top of group 3. The review of S07 also repaired `posts/accounts.ts` of S07d. Owed: S12's review, the count baselines of groups 2 and 3, the full verifies of groups 1, 2 and 3. S07b (group 4) is being written on group 3.
- **Next step:** what the last save message says; then RUN.md.
- **Fresh machine:** `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`; complete the history with `git fetch --unshallow` (frozen.mjs --reviewed needs it).
- **Open findings, by number:** TPO1-F1 to F8 in `autobuild/FINDINGS.md`; TPO1-F3 is repaired.
