STATUS: DONE

# TS9CS06 · Staff see the reporting copy (`reporting.status`)

Built: the staff procedure `reporting.status` (`jobs.read`, no input): contract group `reporting` with
`reportingStatusSchema`, the handler `packages/server-admin/src/procedures/reporting.ts`, its line in
`procedures/index.ts` and in `READ_ONLY_PROCEDURES`, the test `packages/server-admin/test/reporting-status.test.ts`,
and the added lines in the gate, no-record-data and contract lists.

## Done when

1. `pnpm test packages/server-admin/test/reporting-status.test.ts packages/server-admin/test/gate packages/server-admin/test/overrides packages/server-admin/test/staff-roles packages/api-contract-admin/test packages/server/test/isolation/staff.test.ts`
   (run with `--reporter=verbose`): exit 0, `Test Files 16 passed (16)`, `Tests 873 passed (873)`.
   - `status-none:`, `status-usable:`, `status-lag:`, `status-error:` (2), `status-roles:`, `status-holds-nothing:` (4): all pass.
   - `staff.test.ts > the staff boundary > staff procedure reporting.status: a session of the client app is refused (401)`: ran and passed.
   - `matrix.test.ts` ran `reporting.status` as owner, support and usage-only: passed.
2. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
3. Full `pnpm verify`: `Test Files 2624 passed | 34 skipped (2658)`, `Tests 114223 passed | 63 skipped (114286)`,
   `verify: ok in 3470.6 s`, `TS9C-EXIT 0`. It was the second full run. The first stopped after 168 s at `pnpm check`:
   `db-access` refuses a `*_DATABASE_URL` name outside `packages/db`, and the new test named one. The test now takes
   every variable name from `reportingStandInEnv`; no check was changed. No file of the step changed after the green run.

Verify: exit 0

Reused: `reportingState` (`@erp/db`), `platformDatabaseIds` (`lifecycle/parts-tick.ts`), `adminProcedure`, `impl`; in the tests
`reportingStandInEnv`, `setReportingProbeForTests`, `endReportingPools`, `withConn`, `staffApp`, `adminTestApp`, `signInStaff`, and
`crmWorkspace` of `test/overrides/support.ts`. Nothing generic was needed, so no package search was made.

Deviations:
- `.env.example` (not under "Owns") got one comment line: the staff process needs the reporting URL and `CLIENT_TENANT_DATABASE_URL`
  to tell the state of a copy (builder rule 8). No variable was added.
- `status-error:` has a second test: a further database with a reporting URL but no client URL in the process says `error`, while
  `main` stays usable. `status-holds-nothing:` covers `error` twice: the admin role's URL, and a host that does not exist.
- The test registers one database id of its own in `platform.databases` (sorted before `main`, deleted at the end) to prove that `main`
  comes first. Other files register databases at the same time, so the whole list is compared only for ids there before and after the call.
- The documents (ARCHITECTURE, RUNBOOK) are left to TS9CS12, as its brief says.

Skipped: none. The tests use the stand-in and the probe; no real standby was asked through `reporting.status`, and the brief asks for none.
