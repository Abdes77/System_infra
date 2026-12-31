STATUS: DONE

New: `packages/server-admin/src/procedures/databases.ts` (`databases.list`, `databases.update`) and `packages/server-admin/test/databases.test.ts` (22 tests); the group `databases` and two staff permissions in the staff contract, with their catalog texts. Six lines in `docs/DECISIONS.md`.

Done when:

1. `pnpm verify` exits 0 (one full run to its end, in the background, output in `.tmp/ts6bs13-verify2.log`, `NEON_API_KEY` unset; 1813 files and 72676 tests passed, 28 files and 51 tests skipped by the suite). No code, test or document changed after it, except this report and `autobuild/kpi.json` (written by K2).

Verify: exit 0 in 1713 s

   This was the second full run. The first ended with exit 1 after 1751 s: one test, `tools/seed/platform.test.ts`, keeps its own list of the names only `owner` holds by definition, and it lacked the two new ones. See Deviations.

2. `node autobuild/steps/ts6b-checks.mjs tests packages/server-admin/test/databases.test.ts:16 packages/server-admin/test/coverage.test.ts packages/server-admin/test/staff-roles/matrix.test.ts packages/server-admin/test/staff-roles/roles.test.ts packages/server-admin/test/staff-roles/main-permissions.test.ts packages/db/test/platform/staff-roles.test.ts packages/api-contract-admin/test/contract.test.ts packages/server-admin/test/tenant-access/logged.test.ts`
   -> `ts6b tests: ok, 485 test(s) of 8 file(s) passed, none skipped` (`logged.test.ts` is unchanged)

3. `pnpm kpi:k2 --gate` exits 0
   -> `K2: 100% (18996 of 18996 matrix cases pass, 0 fail ...)`

4. `docs/DECISIONS.md` has the lines `- TS6BS13: ...` for the verdict under T12G's rule, the status compared between rows, `preparing` to `disabled`, `DATABASE_NOT_READY` and `DATABASE_BEHIND`, and one more for the audit row (only values that differ).

5. The deferred page (its line is already in `autobuild/UI_DEFERRED.md`):
   | TS6B | TS6BS09 | Admin `/databases` with the columns and edit form of design 2.13, a menu entry; `e2e/admin/databases.spec.ts` (list, stop accepting new tenants, refused disable while tenants exist); the page in the accessibility scan | admin `databases.list`, `databases.update` |
   `git status --short` names nothing under `apps/`.

How the review point of TS6BS10a is held: every state change, and `acceptsNew: true`, is refused for a `retired` row and for any row with the mark `removing`. The row is locked `for update` first, and the UPDATE itself repeats the state it was judged on and `not (provider_ref ? 'removing')`. Tests: a retired row with and without the mark, the mark on a `disabled` and a `preparing` row, and a race in which another transaction retires and marks the row while the update waits for its lock.

Deviations:
- Four test files outside "Owns" got the new names, because each holds a complete list that the step makes longer. No check was loosened:
  - `packages/db/test/platform/staff-roles.test.ts` and `tools/seed/platform.test.ts`: the two names join `tenants.restore` and `design.manage` in `OWNER_BY_DEFINITION` (names `owner` holds without a migration, docs/HOWTO.md "Add a staff permission").
  - `packages/server-admin/test/gate/gate.test.ts`: the list of procedures with a handler.
  - `packages/server-admin/test/overrides/no-record-data.test.ts`: an input for each new procedure (the update with an unknown id, so it writes nothing).
- The lists in `packages/server-admin/test/staff-roles/**` follow the contract by themselves and needed no change.
- An input outside the contract's bounds (no change named, `maxTenants` 0, a note over 500 characters) answers 400 `BAD_REQUEST`, as the staff API does for every contract input; only an unknown id is `VALIDATION` (422).
- A call whose values all equal the stored ones answers `ok`, leaves the row alone and still has its audit row, with an empty `before` and `after`.
- The brief names the mark `removing` for a `retired` row; the code refuses it in any state.

To know: the status compares databases with each other, not with the build. When all of them lack the same new file they all say `ok`; `pnpm db:versions --gate` finds that.

Rule 14: no search (the brief excludes it).

Skipped: none.
