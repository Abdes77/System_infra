# TIMPS1 · Hand-over (chain F, 25 December 2026, 21:40 UTC; replaces chain D's)

Branch `claude/final-build-timps1-f`, pull request 269 (draft). Session of chain F; report to `session_016RdqYhGuzd8qWTWriut11c`.

## Where it stands

- All 22 steps are done and reviewed (81d9c932eb: whole `pnpm verify` exit 0). The run is archived in `autobuild/archive/TIMPS1/`. The Fable review of the track and its repairs: no must (`reports/TIMPS1-isolation.review.md`).
- Main 44bf6a0d1 is merged (796893e25). Its independent reading found three MUST and three SHOULD (`reports/TIMPS1-merge-44bf6a0d1.review.md`); all six are repaired and read independently, no must and no should (`reports/TIMPS1-merge-repairs.md`), in the commit "TIMPS1: repairs after the merge".

## What comes next

1. Done: the repairs after the merge of 44bf6a0d1 (b24c3e96e5), read independently; K1 0 of 4,438 and K2 24,356 of 24,356 there.
2. Done: `claude/final-build-timpva` 00bf0adce (main c235e15c7, Airtable, Jobber) is merged in 54c47459f. Five conflicts, both sides kept. Exit 0: typecheck, lint, check, frozen and e2e-gate `--reviewed`. No file of main is deleted.
3. Done: the independent reading of that join (`reports/TIMPS1-merge-54c47459f.review.md`): one MUST (the words of our AI setting in the assistant's card) and one SHOULD (fields only the system writes, in the import targets), both repaired; so are the parity test's form for a table key, the order of `recordTables()`, and the third list of `alert-rules.test.ts`. K1 0 leaks of 4,506 and K2 24,383 of 24,383 at 18b24318b.
   Done: main 978601735 (pull request 270) and 98a974319c merged in 320d9d51a, conflicts only in two documents, our keys in `feature-keys.ts`. Exit 0: typecheck, lint, check, frozen and e2e-gate `--reviewed`; 177 test files.
   **Owed before "ready":** GitHub green on the pushed head; K1 and K2 on it.
4. Then the body of pull request 269 (repairs, join, `Deploy:` line: tenant migrations 4000 to 4006 before the new build, additive; optional variables `INTAKE_FILE_MAX_CELLS`, `INTAKE_FILE_MAX_ROWS`; Airtable and Jobber need nothing), mark it ready, and "ready" to the chain session. The chain session said to start no new agent before the weekly reset, Thursday 31 December 13:00 UTC.
5. The chain session merges. At "merged": delete the check-in `trig_013xx149kPgh6jAFDxLFS949`.

## Traps

- Merge with `git -c merge.renames=false -c merge.directoryRenames=false merge --no-commit <head>`.
- Migration 4000 was changed in place on 25 December; a local database that ran the old one is made anew.
- Every push cancels the browser jobs of the run before it.
- All feature keys stay off.

GitHub on 796893e25 was red in two tests only, `registration.test.ts` and `tools/tenant-restore/test/cli.test.ts`; both are repaired and green here.
