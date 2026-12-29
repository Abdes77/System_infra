# HANDOVER, track TPO1 (chain C, on the copy claude/final-build-tpo1-c), 29 December 2026

Read `README.md` beside this file and `autobuild/RUN.md`, "One full verify for a group", first. Chain F's session and check-in no longer count.

- **State:** 6 of 34 steps done and reviewed (S01, S02, S03, S04, S04b, S05). `main` 4117a9995 is merged and its merge reviewed (reports/TPO1merge5.md and .review.md); the briefs are fitted to it (reports/TPO1briefs5.md). Full verify and browser suite have not run on the merge: the run of group 1 is the first.
- **Open: group 1** (S14, S10, S01b), begun anew on the merged branch. `group-1.patch` is the old build of S14 until the first save message "TPO1 group 1: TPO1S14 build" dated after this merge; its brief, last section, says how it goes in.
- **Next step:** what the last save message of group 1 says; then RUN.md.
- **Fresh machine:** `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`; complete the history with `git fetch --unshallow` (frozen.mjs --reviewed needs it).
- **Open findings, by number:** TPO1-F1 to F8 in `autobuild/FINDINGS.md`; TPO1-F3 is repaired.
