# HANDOVER, track TPO1 (chain C, on the copy claude/final-build-tpo1-c), 29 December 2026

Read `README.md` beside this file and `autobuild/RUN.md`, "One full verify for a group", first. Chain F's session and check-in no longer count.

- **State:** 9 of 35 steps done and reviewed (S01, S02, S03, S04, S04b, S05, S14, S10, S01b); group 1 was verified (run 2, 150,757 tests) and handed through. `main` c504fa1d67 is merged, the merges reviewed (reports/TPO1merge7.review.md, TPO1merge8.review.md), the briefs fitted to it (reports/TPO1briefs7.md): a new step TPO1S07f enters the wire of Facebook and Instagram, in group 4.
- **Written ahead**, each patch on the one before, group 2 on dfce5a09b3: `group-2.patch` (S07d), `group-3.patch` (S07, S07e, S12), `group-4.patch` (S07b, S07c, S07f), `group-5.patch` (S06; S06c and S06b, built and with the first half of their reviews, their database tests owed; on it `s08-unfinished.patch`, S08, build and first half of its review, database tests owed; on it, beside each other, `s12b-unfinished.patch`, S12b, build only, database tests owed, and `s08c-unfinished.patch`, S08c, build only, database tests owed). Reviewed with the database: S07d, S07, S07e, S12, S07b, S07f, S06, S07c (with the browser files of `gallery`: 90 passed). The count baseline after the merge is in group 2 (62 files, 5,716 tests run with the database, green). Owed too: the full verifies of groups 2 to 5.
- **Before S07f is issued** (pause, change, validate, replan): in plan.json its `protect` entry `packages/posts-wire-meta/test/recorded` becomes the files of that folder without `requests.ts`, and the brief's Owns names the entry `data.0.name` of `accounts.needs` there.
- Lines in docs/DECISIONS.md go at the end of our own section (`## Final build, track TPO1`), not at the end of the file, which is another track's section.
- **Next step:** what the last save message says; then RUN.md.
- **Fresh machine:** `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`; complete the history with `git fetch --unshallow` (frozen.mjs --reviewed needs it).
- **Open findings, by number:** TPO1-F1 to F8 in `autobuild/FINDINGS.md`; TPO1-F3 is repaired.
