# T15D (document foundations): hand-over

Written 31 December 2026. Branch `claude/final-build-t15d-f`, chain F. This replaces the older text of this file.

## In main

- Steps T15DS01 to T15DS14 and S4: pull request 267, merge `c235e15c7`, together with TAS8. Readings: `autobuild/archive/T15D/reports/T15DS13.md`, last section.
- **S5a**, the posted documents of an account are kept before anything of it is removed, and **the two cards of the assistant** (T15Dmerge9-S1, S2, M1 in FINDINGS.md): pull requests 267 and 272. What S5a decided in place of the brief's D9 and D13: `docs/DECISIONS.md`, the lines "T15D S5a". `s5afaults.py` beside this file plants its faults.

## S5b, the last step: its own pull request

**S5b** (`S5.brief.md`, part S5b), staff's way on when a stored file is lost for good. Reviewed twice and approved (`autobuild/reports/T15DS5b.review.md`); report: `autobuild/reports/T15DS5b.md`. `s5bfaults.py` beside this file plants its faults (`check` first). Ten patterns of `s5afaults.py` no longer fit the code of today; two of them (the comparison of size and hash) are faults 0 and 1 of the new file.

- Whole `pnpm verify` on `f7b7dd0720`: exit 0, 173,845 passed, 0 failed, 92 skipped. After it only the readings, this file and main `833fdb67bb`; GitHub's run on the pull request covers those.
- `pnpm kpi:k1 --gate` (0 leaks, 4,909 cases) and `pnpm kpi:k4 --gate` (0 of 5,105 requests failed) on `3a38e861c0`: targets met.
- The slow files of the lifecycle: `stack.slow.test.ts` is TS6B's file (TS6B-F18) letter for letter; `delete-all.slow.test.ts` joins both repairs, so at a conflict with TS6B take this one.

With it the track is finished. The owner's 90 days for a cancelled workspace (order 976) are track TUI26. Left for others: T15Dcards-S2 (TAS1), T15Dcards-M1 to M3, TS6B-F30.

No migration, no frozen contract test changed.

## Agreements

- `lifecycle.auto_delete` stays off for every account until its check is reviewed (`docs/HUMAN_TODO.md`, 12.T11F-2).
- T15I may switch on posting only when S5a runs on every server. The condition stands in `autobuild/specs/T15I/SPEC.md` ("Where the track starts"), `docs/design/part-15.md` (section on T11F) and `docs/RUNBOOK.md`.
- The order of the steps in `lifecycle/delete.ts` stays: `check`, `retain`, `documents`, `objects`, `purge`, `platform`; one transaction (`endWritesUnless`) asks everything there is to ask before the first removal.
- T15IS16b adds an option to `writeSystemRows` in `packages/records/src/store/documents.ts`; a change there is told to T15I and the chain session.
- One PostgreSQL serves all worktrees of a container: drop and rebuild the test databases before testing a worktree with other migrations.
- The screen for `acceptLostFiles` waits with the section "Data lifecycle" (`autobuild/UI_DEFERRED.md`, row T11FS10).
