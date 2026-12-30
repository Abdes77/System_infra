# Review of TADSS01

Two problems found, neither in code. One is corrected in docs/ARCHITECTURE.md; the other is a line of the builder's report that no longer holds, corrected here.

1. **Small: docs/ARCHITECTURE.md, "One order of locks", said how a deletion goes on after a deadlock, and it was not right.** "Can be run again from where it stopped" does not fit the code: the tick tries the operation again by itself after its lease, from the last checkpoint, at most five attempts in a row; one that ended `failed` and is asked for again is a new operation and begins at `check` (`lifecycle/tick.ts`, `procedures/delete.ts`). The sentence says so now. The rest of the new text is right: checked against migrations 1135 and 0090, `lifecycle/delete.ts`, and migrations 4110 to 4114 (no foreign key).
2. **To know: "In main: none" is out of date.** `main` moved three times after `fccd63fb6`: 03:11 (#225), 04:09 (#208, track T15K) and 05:02 UTC (#189, track TIMPL1). The first two were in `main` before the step was committed at 04:47, so the line was already wrong then.
   - In the paths the brief names, `git diff fccd63fb6 origin/main` (`8bd90d915`) shows only added lines, but for one joined line in `packages/db/src/contract.ts`. Nothing changed below `packages/ads*`, `advertising/`, `packages/jobs/src` and `packages/server/src/connectors`. No name the briefs use is changed, so no brief needs a correction for it.
   - `packages/server-admin/src/lifecycle/delete.ts` changed as well. It merges without a conflict, but our four deletes there and the paragraph of point 1 should be read again after the merge.
   - By `git merge-tree` the next merge has conflicts in nine files outside docs/ and autobuild/: `packages/db/src/contract.ts`, `packages/db/src/platform-api.ts`, `packages/db/src/schema/platform.ts`, `packages/db/test/client-role.extras.json`, `packages/db/test/tenant-tables.test.ts`, `packages/server-admin/src/restore/outside.ts`, `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/platform-api.test.ts`, `packages/server/test/isolation/world.ts`. The counts in `tenant-tables.test.ts` then have to be added up again: `main` alone has 58 `restore` and 65 `keep`, and our 12 `keep` come on top.

## Checked and found right

- **The shared lists**, with a script of my own: every line of the 34 files both sides changed (those below autobuild/ left out), counted in the merge base `5048d9d74`, `b302a2a51`, `fccd63fb6` and `HEAD`. Every count that differs from "ours + main - base" was read. Each is a joined line, a line both sides had added alike, or text this step or the merge wrote on purpose. No line of either side is lost; the comment the builder put back was the only one.
- **Read as a diff against `fccd63fb6`**, so also for the place a line stands in: `client-role.extras.json` (the permissions; 234 entries, none twice), `isolation/world.ts`, `isolation/platform-api.test.ts`, `tenant-tables.ts` and its test, `base-tables.test.ts`, `restore/outside.ts`, `lifecycle/delete.ts`, `packages/jobs/src/{registry,schedules}.ts`, `connectors/uses.ts`, `vitest.config.ts`. The inputs of `isolation-inputs/platform-api.ts` were compared by the script only.
- **Deletion of a tenant**: our four platform tables are deleted under `lockTenant`, before the tenant's row.
- **Names**: imported again by a script of my own (deleted): the functions and constants of `@erp/ads`, `@erp/ads-text`, `@erp/money` and the transport, and the eight feature keys. Nothing missing. `spendEffect`, `isLowering` and `fundsNeeded` are not exported, as the DECISIONS lines say. Not repeated: `@erp/ads/simulate`, the files of `test/kad1` and the types.
- **The new difference** holds: `fundsNeededMinor` is a member of `WorstCase`, null without managed accounts, and `GuardVerdict.worstCase` can be null (`packages/ads/src/guard.ts`). TADSS15c needs the correction the builder names.
- `wire.ts`, lines 1 to 86, is the same text as `transport/wire-types.ts`, as the report says; TADSS07b ends it.
- The changed line of autobuild/SPEC.md (path of `deleteTenant`) is right.

## Checks run

- `pnpm test packages/server/test/advertising packages/server/test/connectors packages/server/test/isolation`: exit 0, 135 files, 6,508 tests.
- `node autobuild/steps/phases.mjs pnpm test packages/db packages/api-contract packages/api-contract-admin packages/server-admin`: exit 0; 336 files passed and 3 skipped, 6,806 tests passed and 8 skipped; typecheck, lint and check exit 0. Run after the change in docs/ARCHITECTURE.md.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 3,941 cases, 142 of 142 tables, 306 of 306 procedures, 69 of 69 jobs.
- `pnpm test packages/db/test/ads-platform-state.test.ts packages/db/test/ads-routes.test.ts`, alone: exit 0, 88 tests.
- `tads-checks.mjs needs tadk tadh`, `scope`, `report TADSS01 …`, `verified TADSS01`: ok.

Not run: the full `pnpm verify` (contract section 1), and the two migrations on databases made anew; for those I rely on the builder's report.

No code, test, frozen contract file or protected path was changed, so the builder's full run still counts.
