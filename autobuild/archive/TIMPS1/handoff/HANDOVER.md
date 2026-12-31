# TIMPS1 · Closed (chain F, 31 December 2026)

**Merged on 25 December 2026: pull request 269, main bc26938457, with 264 (Airtable) and 266 (Jobber).** GitHub's run 51852640517 on the merged head 5b86d86d2e was green. The track owes nothing.

For others (as it stood on 25 December): preview, load and undo are TIMPS and TIMPS2; TIMPS also owes the start's question about a column left out by mistake and the findings TIMPS1-F3, F5 and F7 (`autobuild/FINDINGS.md`, with F4 and F6); the webhook fan-out must ask `isQuiet` before an import can write. All feature keys are off. Below: the record as it stood before the merge.

## Where it stood

- All 22 steps are done and reviewed (81d9c932eb: whole `pnpm verify` exit 0). The run is archived in `autobuild/archive/TIMPS1/`. The Fable review of the track and its repairs: no must (`reports/TIMPS1-isolation.review.md`).
- Main 44bf6a0d1 is merged (796893e25). Its independent reading found three MUST and three SHOULD (`reports/TIMPS1-merge-44bf6a0d1.review.md`); all six are repaired and read independently, no must and no should (`reports/TIMPS1-merge-repairs.md`), in the commit "TIMPS1: repairs after the merge".

## What was done

1. Done: the repairs after the merge of 44bf6a0d1 (b24c3e96e5), read independently; K1 0 of 4,438 and K2 24,356 of 24,356 there.
2. Done: `claude/final-build-timpva` 00bf0adce (main c235e15c7, Airtable, Jobber) is merged in 54c47459f. Five conflicts, both sides kept. Exit 0: typecheck, lint, check, frozen and e2e-gate `--reviewed`. No file of main is deleted.
3. Done: the independent reading of that join (`reports/TIMPS1-merge-54c47459f.review.md`): one MUST (the words of our AI setting in the assistant's card) and one SHOULD (fields only the system writes, in the import targets), both repaired; so are the parity test's form for a table key, the order of `recordTables()`, and the third list of `alert-rules.test.ts`. K1 0 leaks of 4,506 and K2 24,383 of 24,383 at 18b24318b.
   Done: main 978601735 (pull request 270) and 98a974319c merged in 320d9d51a, conflicts only in two documents, our keys in `feature-keys.ts`. Exit 0: typecheck, lint, check, frozen and e2e-gate `--reviewed`; 177 test files.
   Done: K1 0 leaks of 4,506 and K2 24,383 of 24,383 on 84363a697f; the chain session read the repairs after the reading.
   Done: `isolation/hosting.test.ts` ran into its 5 s limit once on GitHub (run 51847121615). Here a part takes 0.6 s and no `intake` call is slow; its slices are 32 instead of 64 now, for margin. The cause is not proven.
   Done: GitHub green on 5b86d86d2e.
4. Done: the body of pull request 269.
5. Done: merged by the chain session.

## Traps

- Merge with `git -c merge.renames=false -c merge.directoryRenames=false merge --no-commit <head>`.
- Migration 4000 was changed in place on 25 December; a local database that ran the old one is made anew.
- Every push cancels the browser jobs of the run before it.
- All feature keys stay off.

GitHub on 796893e25 was red in two tests only, `registration.test.ts` and `tools/tenant-restore/test/cli.test.ts`; both are repaired and green here.
