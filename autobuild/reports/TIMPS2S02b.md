STATUS: DONE

Verify: exit 0 in 5398 s (tenants 48 before, 48 after; run of TIMPS2S02b, tree 05b27dcb9b97)

# TIMPS2S02b · The mark of an undo's own write, and the index on the ledger

Built by chain D, carried on by chain F on `claude/final-build-timps2-f` after a merge of main ac70546ee. The code of chain D's patch is unchanged; one repair was added ("Added by chain F").

Made: the rule for `undo_command_id` in `importMarkOf` (`packages/server/src/intake/mark.ts`): the write counts only as the first version with the id among those of the project's owner, asked with `versionOfCommand` after the ledger and only when the undo half matched. Migration `4007_intake_writes_record.sql` with its entries in `packages/db/src/schema/tenant.ts` and `packages/db/test/intake-tables.test.ts`. New cases in `packages/server/test/intake/mark.test.ts`; `undo-mark` is out of `WAITING` in `packages/server/test/isolation/intake.test.ts`. Two lines in `docs/DECISIONS.md`.

## The two whole runs of chain D

First run:

The whole run of attempt 1 (tree 66de0d1bccb5) had one red test of 173,588: `packages/records/test/owner/callers.test.ts`, "only the files of the list name owner_id". It was a true finding, not chance. The query of `importMarkOf` gave `intake_projects.owner_user_id` the alias `owner_id`, which is the name of the column that holds a record's owner, and that test keeps a closed list of the files that name it.

The alias is now `owner_user_id`, the column's own name. The list of the test was not touched: `mark.ts` reads the owner of a project and never the owner of a record, so it does not belong there.

Second run (tree f174bf59): 173,491 passed, 5 red, all in `apps/client/test/inbox-setup/routes.test.tsx`, which this step does not touch: the first case ran out of the 1,000 ms of `vi.waitFor`, the four after it found the router still on `/`. Alone 10 of 10 green. Told to the keeper; not repaired here. Main was merged since, so the whole run is a new one on new files.

## Added by chain F

`packages/db/test/migrate/online.test.ts`, "loads the step files of packages/db/online in order", is part of this step's own check and went over its 5 s in 2 of 2 runs of `beside`, while it takes 2.2 s alone. It is the open finding of 23 December in `autobuild/FINDINGS.md` (track T09F), whose repair is to make the case cheaper. Cause, measured: `loadSteps` gave each of the ten files a module world of its own, so what they share was loaded ten times (1,788 ms; in one world 329 ms). `packages/db/src/online.ts` now registers one world per call. The case takes 0.3 to 0.4 s; no test and no limit changed. A step that keeps state in a module now shares it with the other steps of the same call; the ten steps ran in order once on a local database.

## Done when

1. `node autobuild/steps/timps2-gate.mjs beside packages/server/test/intake/mark.test.ts packages/db/test/intake-tables.test.ts packages/db/test/migrate packages/records/test/owner/callers.test.ts` exits 0 (the command of the brief with the test that was red added):

       Test Files  15 passed (15)
            Tests  220 passed (220)
       timps2-gate beside: ok

2. `node autobuild/steps/timps2-gate.mjs green mark` exits 0: `timps2-gate green: ok`. `node autobuild/steps/timps2-gate.mjs red case matrix` exits 0:

       expected red, case: 18
       expected red, matrix: 54
       timps2-gate red: ok

3. `node autobuild/steps/timps2-gate.mjs fences` exits 0: `timps2-gate fences: ok`.

The whole run of chain F (tree 05b27dcb9b97, 5,398 s): exit 0, 174,095 passed, 0 red, 92 skipped, tenants 48 before and after.

The gate was red once all the same, on the comparison with `tools/test/count-baseline.json` alone: 182 titles of the baseline were gone, in 8 files (the gate's log shows only the last 22). All 8 are byte for byte those of main and passed whole; main renamed or split the titles (`packages/market/test/hostile.test.ts` 147, `speed.test.ts` 26, `packages/inbox-widget-client/test/attacks.test.ts` 4, one each in `shell.test.tsx`, `personal-switch.test.tsx`, `chat.test.tsx`, `ai/actions.test.ts`, `e2e-shards.test.ts`). The baseline was written again from this run: 172,652 tests before, 174,187 now. `timps2-gate.mjs verify TIMPS2S02b`: ok.

## Notes

- One case stays quiet that is not the undo's: the owner writes the record with the undo's id before the undo does. The history does not tell that write from the undo's (first line of this step in `docs/DECISIONS.md`).
- Not tried: taking conditions out of the code to see a test fail. That is left to the reviewer.
- `origin/main` as fetched here has no migration 4007.
- Rule 14: nothing searched; this is platform code of our own. No screen, no feature key.

Deviations: `packages/db/src/online.ts` is outside "Owns" (above). Comments in `packages/db/src/contract.ts`, `tools/search/backfill.ts` and `packages/server/test/search/search.test.ts` still name `tsImport`; what they say (a copy of its own, apart from the caller's) still holds.

Skipped: none.
