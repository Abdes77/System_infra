# HANDOVER, track TPO1 (chain F), 25 December 2026, 21:00 UTC

The account's weekly limit ended the work; it opens again on Thursday 31 December, 13:00 UTC. The check-in is set to 31 December, 13:42 to 23:42 UTC, hourly; **the first one that runs sets it back to `42 * * * *`** (trig_01CsjmBANKM9ytEaGXa2YzMc). Read `README.md` beside this file and `autobuild/RUN.md`, "One full verify for a group", first.

- **State:** 6 of 34 steps done and reviewed (S01, S02, S03, S04, S04b, S05). `main` 44bf6a0d12 is merged, its merge reviewed (no fault in the code), check exit 0, 531 files with 17,318 tests passed. The new plan with joined steps and groups is in force.
- **Open: group 1** (S14, S10, S01b), paused by its own rule, not by a wish to stop. S14 is **built, not reviewed**: `group-1.patch`, one commit "TPO1S14: build". Its commands are green (33 files, 1,216 tests; typecheck, lint, check 0). S10 and S01b are not begun.
- **Not run for S14:** the other tests of `packages/server`, and the full verify (shared by the group). For its reviewer: a key of 2,000 characters cannot be stored (the box ends at 2,048 bytes), so that row of the table is held by a refusal and by a key of 1,000 characters.
- **Next step:**
  1. **Merge `main` first**: 9786017356 (or newer) holds chain F's repairs 26 (`oauth/{refresh,store,flow}.ts`, tenant migration 3744), T15D and TAS8. Remove the worktree and the local branch of the group (its patch is complete: `git am` gave the same tree), merge into the track branch, and mind: our eight feature keys need their lines in `packages/config/src/feature-keys.ts`, in the order of `features.ts`; a new procedure needs its rule row for the assistant (docs/HOWTO.md); the counts of `tenant-tables.test.ts`; `tools/contract-frozen.json` is made anew. Test and review the merge as the one before, set `BEFORE`, compare the briefs of S01b, S06, S08, S08c, S09 and S09d with the new `oauth/`. Then begin group 1 anew on it: `git am --3way --keep-cr` of the patch, S14's commands again.
  2. When the container is new: `ab.mjs takeover`, then build the branch from the patch as RUN.md says ("A session that takes over").
  3. The independent review of S14 (it changes the sign-in), its commands, `TPO1S14: review`, save the group; then S10 and S01b; then the shared full verify.
- **Fresh machine:** `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`.
- **Open findings, by number:** TPO1-F1 to F8 in `autobuild/FINDINGS.md`; TPO1-F3 is repaired in `main` 67c333883b.
