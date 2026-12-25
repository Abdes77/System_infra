# TIMPS1 · Hand-over (chain F, 25 December 2026, 20:20 UTC; replaces chain D's)

Branch `claude/final-build-timps1-f`, pull request 269 (draft). Session of chain F; report to `session_016RdqYhGuzd8qWTWriut11c`.

## Where it stands

- All 22 steps are done and reviewed (81d9c932eb: whole `pnpm verify` exit 0). The run is archived in `autobuild/archive/TIMPS1/`. The Fable review of the track and its repairs: no must (`reports/TIMPS1-isolation.review.md`).
- Main 44bf6a0d1 is merged (796893e25). Its independent reading found three MUST and three SHOULD (`reports/TIMPS1-merge-44bf6a0d1.review.md`); a builder repairs all six in the working tree. They are finished only when `reports/TIMPS1-merge-repairs.md` exists **and** a commit "TIMPS1: repairs after the merge" is on the branch.

## What comes next

1. The repairs reviewed by an agent that did not see the work (Opus, high), committed, pushed.
2. K1 and K2 with `--gate`, the tests of `packages/server/test/intake`, `packages/server-admin/test/restore`, `packages/server/test/export`, `isolation/intake.test.ts`, the three `--only` phases. No whole `pnpm verify` and no `pnpm test:e2e` here on the join: the chain session leaves them to GitHub.
3. Merge the ONE branch `claude/final-build-timpva` at the head the chain session names: it holds main c235e15c79 (267 with 260), 266 (Jobber) and 264. Both sides stay everywhere; `autobuild/kpi.json` and `docs/acceptance/suites.json` take main's side.
4. After that merge: each `intake.*` procedure needs its rule row for the assistant (new in main; `docs/HOWTO.md`, `pnpm check`); one independent reading of the conflicted code and of what our runner and the restore mean for the two new sources; tests of the sources (jobber, the kit), connectors, isolation; frozen and e2e-gate `--reviewed`; one push; then "ready" with the `Deploy:` line and the reading of deleted files.
5. The chain session merges. At "merged": delete the check-in `trig_013xx149kPgh6jAFDxLFS949`.

## Traps

- Merge with `git -c merge.renames=false -c merge.directoryRenames=false merge --no-commit <head>`.
- Migration 4000 was changed in place on 25 December; a local database that ran the old one is made anew.
- Every push cancels the browser jobs of the run before it.
- All feature keys stay off.

GitHub on 796893e25, `tests (2)` red: `packages/server/test/shell/registration.test.ts` (new in main) read `procedures/` as files only, and ours has the folder `intake/`. Repaired in the test, which now reads folders too.
The rest of GitHub's run on 796893e25 is green but for `tests (6)`, the hook list of `tools/tenant-restore/test/cli.test.ts` (MUST 1).
