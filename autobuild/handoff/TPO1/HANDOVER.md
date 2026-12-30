# HANDOVER, track TPO1 (chain C, on the copy claude/final-build-tpo1-c), 29 December 2026

Read `README.md` beside this file and `autobuild/RUN.md`, "One full verify for a group", first. Chain F's session and check-in no longer count.

- **State:** 9 of 35 steps done and reviewed (S01, S02, S03, S04, S04b, S05, S14, S10, S01b); group 1 was verified (run 2, 150,757 tests) and handed through. `main` 5656e4d24a is merged, the merge reviewed (reports/TPO1merge7.review.md), the briefs fitted to it (reports/TPO1briefs7.md): a new step TPO1S07f enters the wire of Facebook and Instagram, in group 4.
- **Written ahead**, each patch on the one before, group 2 on 6b674be276: `group-2.patch` (S07d), `group-3.patch` (S07, S07e, S12), `group-4.patch` (S07b, S07c; on it `s07f-unfinished.patch`, S07f, build and first half of its review, database tests owed; and on that `s06-unfinished.patch`, S06, build and first half of its review, database tests owed; still to repair there: a fact the list does not know must not wipe the stored one). Reviewed: S07d, S07, S07e, S12. Reviewed in their first half, database tests owed: S07b, S07c (with the seed, the reset and the browser files of `gallery`). The count baseline after the merge is in group 2 (62 files, 5,716 tests run with the database, green). Owed too: the full verifies of groups 2, 3 and 4.
- **Before S07f is issued** (pause, change, validate, replan): in plan.json its `protect` entry `packages/posts-wire-meta/test/recorded` becomes the files of that folder without `requests.ts`, and the brief's Owns names the entry `data.0.name` of `accounts.needs` there.
- **Next step:** what the last save message says; then RUN.md.
- **Fresh machine:** `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`; complete the history with `git fetch --unshallow` (frozen.mjs --reviewed needs it).
- **Open findings, by number:** TPO1-F1 to F8 in `autobuild/FINDINGS.md`; TPO1-F3 is repaired.
