# HANDOVER, track TPO1 (chain F), 25 December 2026, 20:45 UTC

The account's weekly limit ended the work; it opens again on Thursday 31 December, 13:00 UTC. The hourly check-in (minute 42) goes on from here. Read `README.md` beside this file and `autobuild/RUN.md`, "One full verify for a group", first.

- **State:** 6 of 34 steps done and reviewed (S01, S02, S03, S04, S04b, S05). `main` 44bf6a0d12 is merged, its merge reviewed (no fault in the code), check exit 0, 531 files with 17,318 tests passed. The new plan with joined steps and groups is in force.
- **Open: group 1** (S14, S10, S01b), paused by its own rule, not by a wish to stop. S14's **build is unfinished work, not reviewed**: `group-1.patch`, one commit "WIP, not reviewed: TPO1S14 build". S10 and S01b are not begun.
- **Next step:**
  1. `ab.mjs takeover` when a new session does this, then build the branch from the patch as RUN.md says ("A session that takes over").
  2. `git reset --soft HEAD~1`: the WIP commit is no build commit. Start the S14 builder again (prompt of `ab.mjs`, the sentence on the shared verify, "the work so far is in the working tree"). When `autobuild/handoff/TPO1/S14-wip.md` is in the patch, it says how far the first builder came; delete it before the build commit.
  3. Its commands, the commit `TPO1S14: build`, save the group, the independent review, then S10 and S01b.
- **Before that, look at `main`:** chain F's repairs 26 (`oauth/{refresh,store,flow}.ts`) may be in. S14 and S01b touch the same folder. No merge while a group is open; as nothing of group 1 is reviewed yet, it is simplest to merge first and begin the group on the merged tree.
- **Fresh machine:** `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`.
- **Open findings, by number:** TPO1-F1 to F8 in `autobuild/FINDINGS.md`; TPO1-F3 is repaired in `main` 67c333883b.
