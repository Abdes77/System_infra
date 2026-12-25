# TIMPS1 · Hand-over (chain F, 25 December 2026, 20:47 UTC; replaces chain D's)

Branch `claude/final-build-timps1-f`, pull request 269 (draft). Session of chain F; report to `session_016RdqYhGuzd8qWTWriut11c`.

## Where it stands

- All 22 steps are done and reviewed (81d9c932eb: whole `pnpm verify` exit 0). The run is archived in `autobuild/archive/TIMPS1/`. The Fable review of the track and its repairs: no must (`reports/TIMPS1-isolation.review.md`).
- Main 44bf6a0d1 is merged (796893e25). Its independent reading found three MUST and three SHOULD (`reports/TIMPS1-merge-44bf6a0d1.review.md`); all six are repaired and read independently, no must and no should (`reports/TIMPS1-merge-repairs.md`), in the commit "TIMPS1: repairs after the merge".

## What comes next

**Order of the chain session, 25 December 20:45 UTC:** when TIMPVA's head comes before about 21:05 UTC, do point 3 at once; else nothing more is started, no agent either, until Thursday 31 December 13:00 UTC (weekly limit), and point 3 is the first thing then. Do not merge main alone. A check-in before that time answers with one line.

1. Done: the repairs are reviewed, committed and pushed (b24c3e96e5). **GitHub did not run on that commit**: main moved on, the pull request conflicts, and GitHub starts nothing for a conflicting one. Its first run on the repairs comes with the push of point 3.
2. Done on b24c3e96e5: K1 0 leaks of 4,438, K2 24,356 of 24,356 (`--gate`, both exit 0; `kpi.json` not committed, it takes main's side); intake, restore, isolation and matrix 4,648 tests; registration, export, closed account, accounts and the restore command 58; the three `--only` phases exit 0. No whole `pnpm verify` and no `pnpm test:e2e` here on the join: the chain session leaves them to GitHub.
3. Merge the ONE branch `claude/final-build-timpva` at the head the chain session names: it holds main c235e15c79 (267 with 260), 266 (Jobber) and 264. Both sides stay everywhere; `autobuild/kpi.json` and `docs/acceptance/suites.json` take main's side.
4. After that merge: each `intake.*` procedure needs its rule row for the assistant (new in main; `docs/HOWTO.md`, `pnpm check`); one independent reading of the conflicted code and of what our runner and the restore mean for the two new sources; tests of the sources (jobber, the kit), connectors, isolation; frozen and e2e-gate `--reviewed`; one push; then "ready" with the `Deploy:` line and the reading of deleted files.
5. The chain session merges. At "merged": delete the check-in `trig_013xx149kPgh6jAFDxLFS949`.

## Traps

- Merge with `git -c merge.renames=false -c merge.directoryRenames=false merge --no-commit <head>`.
- Migration 4000 was changed in place on 25 December; a local database that ran the old one is made anew.
- Every push cancels the browser jobs of the run before it.
- All feature keys stay off.

GitHub on 796893e25 was red in two tests only, `registration.test.ts` and `tools/tenant-restore/test/cli.test.ts`; both are repaired and green here.
