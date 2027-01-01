STATUS: DONE

Built `packages/server/src/experiments/{tenant-store,index-row}.ts` (the tenant home and its index row) with their lines in `index.ts`, and the tests
`packages/server-admin/test/experiments/{tenant-home.ts,tenant-stories.test.ts}` and `packages/server/test/experiments/{tenant-store.test.ts,faulty-db.ts}`.

Done when:

- `node autobuild/steps/tab1-checks.mjs told tenant life,index packages/server-admin/test/experiments/tenant-stories.test.ts`: `tab1-checks: 22 stories passed for tenant`.
- `tenant-store.test.ts` (23 tests) covers: a start without a `rev` by staff and by the system (`invalid`, path `rev`); one event, one audit row and one outbox entry per move, and nothing at all after a refusal or a kill (every table of the tenant and the index compared before and after); an id of another tenant is `not_found` for replace, start, shares and stop and null for the read, and both tenants stay as they were, in one database and in the furthest one of the run; a person of the tenant is refused by create and every move, also with a key that exists; the platform away after the commit; `resendIndexRows` page by page.
- `pnpm test:split packages/server/test/experiments`: `Test Files 3 passed (3)`, `Tests 72 passed (72)`; platform, tenants and the furthest tenant in three databases.
- Marks planted in key, subject, name, refs, contents, a goal and in the message, code and detail of the failed index write are in the stored test and in no event, audit row, outbox entry, index row or report.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. The check phase ran before the last edit (`resendIndexRows` selects five columns instead of all); the full verify covers it.
- One full `pnpm verify` through `tab1-verify.sh`: `VERIFY-END exit 0 in 1675 s`, 1617 test files.
- The tests bite: without `for update` the lock test failed, and without the check before the look at a key the test of the person failed. Both changes were taken back.

Verify: exit 0 in 1675 s
Rule 14: nothing generic (rules and SQL of this product), so no search; used what is here: `moves.ts`, `row.ts`, `byOfActor`, the two gates, `commitChange`, `platformApi`, `throttledReport`, `reportableError`, `newId`.

Settled details:
- A move locks and decides in `validate` and writes in `apply`: first the test's row, then its event. Insert and update answer the stored row, and the outbox payload, the audit row's `state` and the index row come from it.
- `subject_busy` comes from the unique index (SQLSTATE 23505 on the update of a start); no advisory lock, since the change is rolled back anyway.
- `create`: actor, then input, then key. A key that exists is found by a read before the change; the loser of two calls at once is found by the unique violation and reads the first test.
- Shares the test has already are answered with their stage and leave no change. `commitChange` always writes an audit row, so the change is ended with an internal error that `setTenantShares` catches.
- Audit row: the detail of the event (rev, stage, shares, dropped keys, outcome, stop code, `limitsRev`, count of `waived`) and the state.
- `mustBeAllowed` in `tenant-store.ts` is the one place of the check; `authorize` calls it, and `create` also before its look at the key.
- `resendIndexRows`: in the order of ids; `sent` also counts rows the platform had already; a `TEST_TAKEN` is reported and left out, any other failure is thrown; a limit below 1 is a `RangeError`.
- The report of a failed index row names tenant id, test id and the error's code (`unknown` when it is no plain code), never its message; at most one per code in ten minutes and process.

Tenant ids in SQL (for the review of TAB1S11). All come from `db.tenantId`, never from an input, and are always `$1::uuid`:
- `tenant-store.ts`: `find` (select, also `for update`), `insert`, `update`, `addEvent`, `testOfKey`.
- `index-row.ts`: the select of `resendIndexRows`; `put` hands `db.tenantId` to `platformApi().experiment_index_put`.

Deviations:
- The fault switches (`dying`, a failing `experiment_index_put`) are in the new `packages/server/test/experiments/faulty-db.ts`, because both test files need them. `tenant-stories.test.ts` still does the `vi.mock('@erp/db', …)` itself.
- Outside "Owns": `packages/server-admin/test/experiments/platform-home.ts` now shares `dying`, `tamperWith` and `storedTestOf` with the tenant home instead of a second copy (its 20 stories still pass); the list of exported names in `packages/server/test/experiments/kinds.test.ts` got the 7 new names.
- "An unreachable platform" is a mocked `ECONNREFUSED`. A first version with a real call to a closed port passed too, but the check `db-access` forbids a connection variable's name in that file.

Skipped: none.

For later steps:
- Names and signatures are those of the brief; all are exported from `@erp/server/experiments`.
- TAB1S08: `resendIndexRows` compares `since` with `updated_at`, which is the `now` a move was given, before its commit. Let `since` overlap the last tick by some minutes, and give moves the real time. It throws when the platform is away, so the tick needs to go on with the next tenant.
- TAB1S08: an actor without a staff id is the origin `kind` (`byOfActor`), so stops by the watch or by the closing are recorded as `kind`, not `watch`. If the event shall say `watch`, the functions need one more argument.
- TAB3: `stopTenantTest` passes `false` for "was applied"; `waived_by` and `waived_rev` are not written yet; the start passes no confirmed codes.
- `packages/server/tsconfig.json` includes `src` only, so `pnpm typecheck` does not see the tests of `packages/server`; I checked the two new test files with `tsc` by hand.
- No fault found in the tables or functions of TAB1S03 and TAB1S04; no migration added.
