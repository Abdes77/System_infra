# Review of the second merge of main into T08A (commit d90b646)

Independent review; the reviewer did not see the merge being made. Reviewed: commit `d90b646`
(`3bd6fa1` of T08A with `a06f002` of main, which carries track T12A: staff roles and users), and
the commit after it (`52fd980`, the measurements).

Verdict: the resolution is correct and loses nothing from either side. No repair of code was
needed. One guard test and one line of `docs/DECISIONS.md` were added.

## How it was checked

1. The automatic merge was computed again without a working tree
   (`git merge-tree --write-tree d90b646^1 d90b646^2`) and compared with the commit. The commit
   differs from it in eight files only: the seven files that had conflicts, and
   `apps/admin/src/views/shell.test.tsx` (main's new test, which had to learn the Connectors
   entry). Every other file is what git merged on its own, and no conflict marker is left in the
   tree.
2. `git diff d90b646^2 d90b646` for `packages/server-admin`, `apps/admin` and
   `packages/api-contract-admin` was read in full. Against main the merge adds only T08A's work:
   - `connectorTypes.list` (contract, handler, its entry in `READ_ONLY_PROCEDURES`, tests);
   - `adminKeysProblem` (`auth/secret.ts`, its exports, `start()` and `hostedFetch` of
     `apps/admin/server/index.ts`, `apps/admin/api/index.ts`, tests and the child fixture);
   - the Connectors page, its route and its sidebar entry.
   Every other file of these packages is identical to main: `gate.ts`, `app.ts`,
   `staff-roles.ts`, `staff-rules.ts`, `auth/managers.ts`, `auth/role-rows.ts`,
   `auth/role-store.ts`, `auth/user-store.ts`, `auth/users.ts`, `procedures/staff-roles.ts`,
   `procedures/staff-users.ts` and all tests of T12A. No permission check, audit row, lock of
   staff changes or end of sessions of T12A was dropped or changed.
3. The eight hand-resolved files, one by one:

| File | Resolution | Finding |
| --- | --- | --- |
| `packages/server-admin/src/auth/index.ts` | main's file plus `adminKeysProblem` in the export of `./secret.ts` | Correct. All exports of T12A are there (`managers.ts`, `role-rows.ts`, `role-store.ts`, `user-store.ts`); the one line of T08A is kept. |
| `apps/admin/src/views/shell.tsx` | Connectors after Upgrades; Operations with main's condition on `jobs.read`; Service credits and Staff as on main | Correct. T08A's side had Operations without a condition; main's condition won, as it must. |
| `apps/admin/src/views/shell.test.tsx` | `/connectors` joins the entries that are always there; "six" became "seven" | Correct, see "Connectors" below. No assertion of main was removed or loosened. |
| `apps/admin/src/router.tsx` | header comment names the routes of both sides | Correct. The route tree itself merged without a conflict and holds `/connectors`, `/operations`, `/credits`, `/staff/*`. |
| `packages/api-contract-admin/test/contract.test.ts` | test title names the groups of both sides | Correct. The list it asserts holds both `connectorTypes` and `staffRoles`, `staffUsers`. |
| `docs/KPI_LOG.md` | rows of both sides kept | Correct. |
| `autobuild/kpi.json`, `docs/acceptance/suites.json` | taken from main, measured again in `52fd980` | Correct at `52fd980`: K1 reads 14 of 14 tables and 42 of 42 procedures again, and the records of `egress:attacks`, `connectors:leak` (T08A) and `staff-roles` (T12A) are all present, as are their definitions in `tools/accept/suites.json`. At `d90b646` itself T08A's two records were missing for one commit. |

4. Files both sides changed that git merged alone were read too: `audit.ts` (the read-only list
   holds `staffRoles.list`, `staffUsers.list` and `connectorTypes.list`; every changing procedure
   of T12A stays audited), `procedures/index.ts`, `src/index.ts`, `contract.ts`,
   `test/gate/gate.test.ts`, `test/overrides/no-record-data.test.ts`, `package.json`
   (`secrets:key` and `staff:owner`), the two catalogs (valid JSON, no key twice, `admin.connectors`
   and `admin.staff` both there) and `docs/DECISIONS.md` (36 lines of T08A and 28 of T12A, as
   before the merge).

## connectorTypes.list and the gate of T12A

T12A did not change how a procedure is checked, only where a role's permissions come from: the
gate still refuses by the permission the procedure's `meta` names, and `createAdminApp` now reads
the role from its row of `staff.roles` (`tableRolePermissions`) instead of the fixed list.
`connectorTypes.list` is an `adminProcedure('tenants.read')` like every other read, has no check
of its own and needs none, so it follows T12A's change without an edit. Proof that was run:
`packages/server-admin/test/staff-roles/matrix.test.ts` walks the contract with the table-driven
reader, and its cases `connectorTypes.list as owner`, `as support` (both pass the gate) and
`as usage-only` (a custom role without `tenants.read`: 403, no audit row) pass. T08A's own test
(`test/connector-types/connector-types.test.ts`) signs in for real as `owner` and `support` and
gets 401 without a session.

## Connectors in the sidebar (low; no behaviour changed, guard test added)

The entry has no condition, while main's reviewer gave Operations one because "an entry whose
page would only answer 'not allowed' is not offered". For Connectors no condition is right, but
only for a reason no test held: `connectorTypes.list` names `tenants.read`, the permission
`staff.me` names, and the router loads `staff.me` before the shell, so a role without it never
gets a sidebar (decision T12AS08). A condition on `tenants.read` would never be false.

Added: one test in `apps/admin/src/views/shell.test.tsx` that the two procedures name the same
permission. It passes today; it fails when `connectorTypes.list` gets a permission of its own,
which is the moment the entry needs a condition. Recorded in `docs/DECISIONS.md` (last line).

## Seen, not changed

- Templates and Upgrades have no condition either, although a role as a row can lack
  `templates.read` or `upgrades.run`. That is main's state, left on purpose by the review of
  T12A's merge ("stay as both sides had them"), and not part of what this merge resolved.
- The comment above `adminKeysProblem` (`packages/server-admin/src/auth/secret.ts`) says only
  `start()` checks it; `hostedFetch` checks it too. Text of T08A from before the merge; the code
  and its tests are right.
- The commit trailer of the review commit names the model that did the review (the session's
  attribution rule), not the name the task text gave.

## Frozen contract files

None changed: the merge differs from neither parent under `packages/*/test/contract/**` or
`docs/contracts/**`.

## Third-party code

The merge copied nothing. `THIRD_PARTY.md` holds the rows of both sides.

## Commands run

- `pnpm test packages/server-admin/test/connector-types packages/server-admin/test/staff-roles/matrix.test.ts packages/server-admin/test/gate packages/server-admin/test/coverage.test.ts apps/admin/src/views/shell.test.tsx packages/api-contract-admin`:
  8 files, 222 tests passed (before the added test).
- `pnpm exec vitest run apps/admin/src/views/shell.test.tsx`: 8 tests passed (with the added test).
- `pnpm verify` with the added test and the decision line: `verify: ok`, 388 files passed and 9
  skipped, 11399 tests passed and 17 skipped (the live checks, which need accounts).
- The browser suites were not run again: no file a browser loads was changed by this review.

## Files changed by this review

- `apps/admin/src/views/shell.test.tsx` (one test, one helper, one import)
- `docs/DECISIONS.md` (one line at the end)
- `autobuild/archive/T08A/reports/merge-main-2.review.md` (this report)
