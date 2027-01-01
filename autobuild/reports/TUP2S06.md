STATUS: DONE

## Done when

1. `pnpm test packages/server/test/personal/person.test.ts packages/server/test/personal/makers.test.ts packages/server-admin/test/personal-data.test.ts tools/checks/test/personal-tables.test.ts packages/api-contract-admin/test`: `Test Files 7 passed (7)`, `Tests 270 passed (270)`, exit 0. `node autobuild/steps/tup2-checks.mjs cases ...`: `57 cases of packages/server/test/personal/person.test.ts, packages/server-admin/test/personal-data.test.ts passed; person=20, personal data=20` (29 cases `person <n>:`, 28 cases `personal data <n>:`).
2. `pnpm test packages/server-admin/test/gate packages/server-admin/test/overrides/no-record-data.test.ts packages/server-admin/test/tenant-access packages/server-admin/test/boundary packages/server-admin/test/coverage.test.ts packages/server-admin/test/personal-switch.test.ts`: `Test Files 11 passed (11)`, `Tests 183 passed (183)`, exit 0.
3. `node tools/checks/personal-tables.mjs`: `personal-tables ok: 9149 files`. Its changes are the importer of `exportUser` and the rule on the three functions of person.ts (see Deviations for its size).
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another: `verify: pnpm typecheck ok in 87.0 s`, `verify: pnpm lint ok in 22.2 s`, `verify: pnpm check ok in 134.5 s`. The first lint run was red on the format of one import in `packages/server-admin/test/personal-data.test.ts`; it was put on one line after typecheck and check had run. Lint was run again then, and `tsc --noEmit -p packages/server-admin` (which covers the tests) is clean.

Run besides: `pnpm test packages/server/test/personal packages/records/test/personal packages/records/test/contract packages/server-admin/test/export-delete/personal-layer.test.ts packages/server-admin/test/settings-presets tools/checks/test/frozen`: `Test Files 30 passed (30)`, `Tests 1453 passed (1453)`. `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`.

Verify: shared run of TUP2S06, not run yet

Rule 14: platform code (isolation, logs, our own tables), nothing generic, so no registry was searched. Reused: `lockOwnValues`, the form of `personalBatch`, `commitChange`, `ownRows`, `staffTenantDb`, the checks of `tenants.export`, and in the tests `own-support.ts` and the staff test app.

Makers: `exportUser` has one importer, `packages/server/src/personal/export.ts`. Of person.ts, `personalOnRecord` has one, `packages/server-admin/src/procedures/personal-data.ts`; `erasePersonalOnRecord` and `erasePersonalOnRecordIn` have none (T12I will add its own). `packages/records/src/index.ts` passes the three on by name. The case `person 27` turns red once a table of the layer that holds content (`personal_layouts` of TUP1, `personal_pages` of TUP3) is in the database and its part has no `export`.

Staff answers: the workspace's log gets its row `staff_access.export` before anything is read, on every page, with the procedure and the staff member. The staff log gets one row for each page with the workspace and the ids asked for. Neither holds a count, a content, the cursor, or whether there was anything. What is left: several rows close together can mean an answer of several pages, or that staff asked several times; whose or about whom they do not say (written in `docs/DECISIONS.md` for TUP2S10 to put into the threat model).

Exception: `personalData.export` is the third named exception of `packages/server-admin/test/overrides/no-record-data.test.ts`. Reason: the admins of a workspace cannot see members' own notes, so nobody but staff can give them to the person who asks. The test plants a sentinel in an own value and finds it in this answer and in no other; the sentinel of the record itself is not in this answer.

Frozen file changed: `docs/contracts/records.md`, §6.18 alone, with its CONTRACT line in `docs/DECISIONS.md` and the new hash in `tools/contract-frozen.json`. The reviewer names it by full path.

Planted by me and taken back; the files have the same hash as before. Planted together, so a red case is not always of one fault alone:

- lock taken shared, byte limit out, `for update` gone: cases `person` 6, 7, 9, 12, 18, 19, 26 red.
- lock left out, `>=` for `>`, `fields` without `export`: `person` 6, 7, 12, 16 to 19, 21, 23, 25 to 27, 29 red.
- tenant left out of the erasure's reading, cursor kept in the staff log: `person` 22; `personal data` 13, 14, 15 red.
- a size in the staff log, alone: `personal data` 10 to 14 red.
- the workspace's row on the first page only, alone: `personal data` 13, 14, 18, 24 red.
- reading before the workspace's row, alone: `personal data` 17 red.
- a record without anything as `NOT_FOUND`, alone: `personal data` 7, 11, 12, 13 red.
- a second importer of `exportUser` and of each function of person.ts: not planted in the source; the four new fixtures of the check hold it.

Deviations: listed here.

- `packages/server-admin/src/audit.ts` is outside "Owns" and was changed: `UNKEPT_INPUT` leaves the cursor of this one procedure out of the staff log. Without it a row would say that there was a second page, so that there was something.
- `personalOnRecord` takes the opened `TenantDb`, not the workspace's id as the spec writes: `staffTenantDb` alone opens a workspace on the staff side.
- The rule on person.ts in the check is a small function with its list, not one line: it also refuses a renamed import, a namespace and passing a function on.
- The 500 rows are counted for each table, so a page can end one table and hold 500 rows of the next; the bytes are counted for the whole answer.
- A malformed cursor is refused after the workspace's row was written; malformed ids are refused before it.
- §6.18 now also names the daily sweep and what handles a whole workspace, which it had left out.
- An own value whose field has no row is answered with `label` and `type` null.

Skipped: nothing; no live check belongs to this step. There is no screen: a staff page for this is named in the spec's "Screens for later".
