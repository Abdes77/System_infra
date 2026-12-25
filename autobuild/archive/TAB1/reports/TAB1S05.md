STATUS: DONE

Built `packages/server/src/experiments/{moves,row}.ts` (the rules and the row of both homes) with their lines in `index.ts`,
`packages/server-admin/src/experiments/{store,index}.ts` (the platform home), and the tests
`packages/server-admin/test/experiments/{platform-home.ts,platform-stories.test.ts,store.test.ts}`.

Done when:

- `node autobuild/steps/tab1-checks.mjs told platform life packages/server-admin/test/experiments/platform-stories.test.ts`: `tab1-checks: 20 stories passed for platform`.
- `store.test.ts` (38 tests) covers: a start without a `rev` by staff, the AI and a kind; each code of `create` (`unknown_kind`, `wrong_home`, `invalid`); a caller's transaction that goes on and commits after `subject_busy`, alone and beside another start (see Deviations: without a savepoint); the audit rows of `ai` and `watch`, none for staff and a kind; a planted mark that is in no event and no audit row; a repeated stage; every stored time of start, stage and stop is the given `now`; `row.ts` written and read back with every field filled and with every field empty that can be. Also: a replace during a start, two stages, a stop during a stage, a row that moved on without the lock (`changed_since`).
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`: `Test Files 5 passed (5)`, `Tests 146 passed (146)`, three runs in a row.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- One full `pnpm verify` through `tab1-verify.sh`: `VERIFY-END exit 0 in 1614 s`.

Verify: exit 0 in 1614 s
Rule 14: nothing generic (rules and SQL of this product), so no search; used what is here: `checkTest`, `nextState`, `testKind`, the two gates, `staffAudit`, `AUTO_AUDIT`, `newId`.

Settled details:
- Every move locks the test's row (`for update`) and also writes with `where id and rev`. So a stop waits for a stage and then stands, and two stages at once get two numbers.
- `create` checks the input before it looks at the `key`. The watch as creator is `invalid` (path `origin`, code `watch`).
- Text with a NUL character or half a surrogate pair is `invalid` (code `characters`, path of the field): PostgreSQL would refuse or change it. Unknown fields of a goal are not stored.
- `start` takes delivery and watcher anew from the registered kind; a kind that is gone is `unknown_kind`. Order: `rev` missing, `wrong_state`, `changed_since`, the check, the gate, `subject_busy`.
- Dropping: only a version that loses a share it has is dropped; one that had 0 from the start may still get a share. `a` must grow by at least the dropped part, else `invalid` (`shares.a`, `dropped_part`).
- The code of a stop must match `^[a-z][a-z0-9_.:]{0,79}$` (`invalid`, path `code`), because it goes into the event.
- A replaced draft loses its `forecast`; `key`, `origin` and `staff_id` stay. An id that is no UUID is `not_found`.
- Events `created`, `replaced`, `started`, `stage`, `stopped`; `at` is the `now` of the move, so the order of writing is the order of `id`. `waived` is a count in the event, the codes are on the row.
- Audit rows of `ai` and `watch`: `experiments.create`, `.replace`, `.start`, `.setShares`, `.stop`, target `experiment:<id>`.

Deviations:
- No savepoint. I built it first and the test failed: the driver (postgres 4.2) remembers a failed statement and refuses to commit the outer transaction, also after `rollback to savepoint` sent as SQL. Its own `savepoint()` is not on `SqlRunner`, the type this brief fixes. Instead a start takes an advisory lock per kind and subject and looks for an open test, so no statement fails and the caller's transaction commits. The unique index stays the last word: its refusal (a repeatable-read caller with an old snapshot) is also `subject_busy`, but that transaction is lost. A run without the advisory lock failed the test for it, as it should.
- `replacePlatformDraft` may change the kind. The brief says the kind stays, but the frozen story ST04 replaces a draft with an input of another kind and expects that kind. Delivery and watcher follow the new kind; `key` stays.
- Outside "Owns": the list of exported names in `packages/server/test/experiments/kinds.test.ts` got the 13 new names, because it compares the whole list.

Skipped: none.

For later steps:
- TAB1S06 reuses from `@erp/server/experiments`: `createMove(scope, id, input, by, now)`, `replaceMove(row, scope, rev, input, by, now)`, `startQuestion(row, scope, confirm)` then `startGate` then `startMove(row, question, answer, by, now)`, `sharesQuestion(row, scope, shares)` (`repeated` is the stage number when nothing is to be written) then `stageGate` then `sharesMove(row, shares, answer, by, now)`, `stopMove(row, why, hasApply, by, now)`. Each answers `{ set, event }`; `set` holds the new `rev`.
- From row.ts: `TEST_COLUMNS` and `testRowOf` for a select, `columnsOf(values, used)` for an insert or update, `isTestId` before any SQL, `isOpen`, `openTestOf`.
- The tenant home needs no advisory lock when `commitChange` rolls back on `subject_busy` anyway: SQLSTATE 23505 on the update of a start can only be `experiments_open_idx`.
- Nobody may catch a failed statement in a transaction of `authDb` and expect it to commit; `savepoint` as SQL text does not help.
- TAB3: `hasApply` in store.ts answers false; `waived_by` and `waived_rev` are not written yet; `returnWanted` is null in `openTestOf`. `setPlatformShares` always gives a dropped part to `a`, so the stage of an applied winner needs a move of its own.
- No fault found in the tables or functions of TAB1S03 and TAB1S04; no migration added.
