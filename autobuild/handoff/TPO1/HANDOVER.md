# HANDOVER, track TPO1 (chain C, on the copy claude/final-build-tpo1-c), 29 December 2026

Read `README.md` beside this file and `autobuild/RUN.md`, "One full verify for a group", first. Chain F's session and check-in no longer count.

- **State:** 6 of 34 steps done and reviewed (S01, S02, S03, S04, S04b, S05). `main` 4117a9995 is merged and its merge reviewed (reports/TPO1merge5.md and .review.md); the briefs are fitted to it (reports/TPO1briefs5.md). Full verify and browser suite have not run on the merge: the run of group 1 is the first.
- **Group 1** (S14, S10, S01b) is built, reviewed, on `main` 287ac68c80 (merged, review in reports/TPO1merge6.review.md): `group-1.patch`. **Its first full verify was RED** (30 December 2026: 10 of 11 parts green; test-8: apps/client/test/import-reasons.test.ts, no text for `oauth_refresh_held`, a code S01b added). The save message 10aa269335 "verified." is wrong: it was written before the result was read. S01b is being repaired, then the whole run again.
- **After its hand-through**: the count baseline is repaired in a commit (its totals are wrong, two files of `isolation` lack entries: reports/TPO1merge6.review.md, 1 and 2), with the texts of finding 4.
- **Written ahead, beside the verify, without a database run**: `group-2.patch` (S07d, built and reviewed), on group 1; then on group 2: `s07e-unfinished.patch` (S07e, built and reviewed), and on S07e `s12-unfinished.patch` (S12, first half); on group 2 also `s07-unfinished.patch` (S07, first half). Owed for each: the step's gate commands with the database, S07's and S12's reviews, the full verifies of groups 2 and 3. Order in group 3: S07, S07e, S12.
- **Next step:** what the last save message says; then RUN.md.
- **Fresh machine:** `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`; complete the history with `git fetch --unshallow` (frozen.mjs --reviewed needs it).
- **Open findings, by number:** TPO1-F1 to F8 in `autobuild/FINDINGS.md`; TPO1-F3 is repaired.
