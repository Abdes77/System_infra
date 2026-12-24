STATUS: DONE

Built `packages/server/src/experiments/{units,tenant-units,unit-name,open}.ts` with their lines in `index.ts`, the import rule `experiment-units-only-guard` with its fixture, `note` and `unitRow` in both story homes, and `packages/server/test/experiments/{units,tenant-units,open}.test.ts` with the helper `platform-tests.ts`.

Done when:

- `node autobuild/steps/tab1-checks.mjs told platform life,units packages/server-admin/test/experiments/platform-stories.test.ts`: `tab1-checks: 28 stories passed for platform`.
- `node autobuild/steps/tab1-checks.mjs told tenant life,index,units packages/server-admin/test/experiments/tenant-stories.test.ts`: `tab1-checks: 28 stories passed for tenant`.
- `units.test.ts` and `tenant-units.test.ts` (15 tests each) cover: 500 rows and 501 (`too_many`); `stored` for a unit that had another version; an e-mail address and 121 characters in both homes; `before` without `userId`; a test of another tenant, in the same database and in the furthest one; `share` read from the stage although the caller hands in another.
- `open.test.ts` (21 tests) covers: 50 callers at once make one read; nothing is read for 10 seconds; a failed read answers the old list with its old `readAt`; `fresh` throws; two tenants never mix; the list and all it holds are frozen.
- `pnpm check:imports` (run as `node tools/checks/imports.mjs`): exits 0. With a file planted in `packages/server/src/experiments` it failed: `packages/server/src/experiments/planted.ts -> packages/server/src/experiments/units.ts: experiment-units-only-guard`. The same file named `arm.ts` passed. Both were removed. The fixture `tools/checks/fixtures/imports/experiment-units-only-guard` is run by the selftest (`selftest ok: 204 fixtures of 37 checks`).
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`: `Test Files 10 passed (10)`, `Tests 257 passed (257)`. One test of `tenant-units.test.ts` was rewritten after that run; the file alone passed again (15), and the full verify ran the final code.
- `pnpm test:split packages/server/test/experiments`: `Tests 123 passed (123)`, before the same rewrite.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- One full `pnpm verify` through `tab1-verify.sh`: `VERIFY-END exit 0 in 1738 s`, 1,620 test files (1,594 passed, 26 skipped); 62,894 tests passed, 48 skipped. This step added no skipped test.
- The tests bite. Each of these changes made a test fail and was taken back: one cache key for all tenants; an older read that replaces a newer one; no check of `before` without `userId`; rows inserted in the order of the caller (`deadlock detected`).

Verify: exit 0 in 1738 s
Rule 14: nothing generic (rules, SQL and a small cache of this product), so no search. Used what is here: `drawArm`, `platformApi`, `openTestOf`, `testRowOf`, `unstorableText`, `freezeDeep`, `throttledReport`, `reportableError`.

Settled details:
- `noteTenantUnits`: "not later than now" is decided by the clock of the process, with an optional fourth argument `{ now }`. The database's `now()` is the start of the transaction, so it would leave out a unit seen while the change runs.
- `noteTenantUnits`: the insert is one statement. Before it the test is read, and after it the units that had a row already are read in a statement of their own, because the insert does not see the row of a change it waited for. Rows go in by the order of their units, so two calls do not deadlock.
- `noteTenantUnits`: of two rows for one unit in a call, the first that holds counts. An unreadable `seenAt` or an unknown version only leaves its row out. The test's row is not locked, as in the platform function. `due_at` is never later than the year 9999, because `afterHours` has no upper limit.
- `stored` also answers units of a test that has ended, in the order of the call, each once.
- `drawUnit` takes `now` as the interface says and does not use it: the database's clock decides whether the test still takes units.
- `checkUnit` counts code points and also refuses half a surrogate pair, since two such units would be stored as one. No message repeats the name.
- `openTests`: the 10 seconds count from the begin of a read, and a clock set back leads to a new read. A running read is shared only in its first 10 seconds. Each `fresh` call reads for itself, and callers without `fresh` may share that read. A read that began earlier never replaces a later one.
- `openTenantTests`: the tenant asked for longest ago goes first when there are more than 1,000.
- A failed read is reported once per home and error code in ten minutes, the fixed window of `throttledReport`, so less often than the "once a minute at most" of the brief. The error's own message is not in it.
- The import rule lets through `arm.ts`, `packages/*/test/`, `apps/*/test/` and `tools/kpi/`.

Tenant ids in SQL (for the review of TAB1S11), always `$1::uuid`:
- `tenant-units.ts`: `tx.tenantId` in the select of the test, the insert and the select of the stored units.
- `open.ts`: `db.tenantId` in the select of the open tests, and as the key of the cache.

Deviations:
- `noteTenantUnits` has the optional fourth argument named above.
- Outside "Owns": `freezeDeep` moved from `packages/server/src/binding/by-keys.ts` to `packages/server/src/freeze-deep.ts`, re-exported at its old place, so that this module does not load the configuration. `index-row.ts` exports its `codeOf`. `errors.ts` names the code `too_many`. The list of exported names in `packages/server/test/experiments/kinds.test.ts` got the four new names.
- "However many processes" was tested with calls at once on several connections, and with callers holding an older and a newer copy of the test, not with separate operating system processes.

Skipped: none.

For later steps:
- `EXPERIMENT_TABLE_RIGHTS` in `packages/db/test/experiments-functions.test.ts`: one line per table `platform.experiment*` with the rights of `erp_client` expected on it, `[]` for today's five. A new table without a line fails the case, and so does a line without its table. Tried with the entry of `experiment_switches` removed: the case failed; put back, all 36 tests of the file passed. The refused select and delete are still tried on all five; a table whose line grants one of them is not tried for that one.
- TAB3: `drawUnit` is in `units.ts` and may be imported only by `arm.ts`. The refusal of a version without a share is a `PlatformApiError` with the code `INVALID_DRAW`.
- TAB3: a caller that hands in a copy of the test from before the newest stage gets the version of that older stage noted; the platform function accepts any stage with its exact share. So the guard must look at `readAt`.
- TAB3: the caller of `noteTenantUnits` must go on with `stored`. A unit that is missing there was not noted.
- Later software tests: `openSeamForTests` in `open.ts` replaces the clock and the reads and empties the kept lists; it answers its undo.
- `packages/server/tsconfig.json` includes `src` only, so `pnpm typecheck` does not see the tests of `packages/server`. The new test files were checked with `tsc` by hand, without an error.
- No fault found in the tables or functions of TAB1S03 and TAB1S04; no migration added.
