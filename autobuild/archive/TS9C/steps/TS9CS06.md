# TS9CS06 · Staff see the reporting copy

## Outcome

A staff member with `jobs.read` can ask by API, for each tenant database, whether a reporting copy is configured and usable, how far it is behind and why it
is not used. The answer holds database ids, numbers and times, nothing of a tenant. The section on the Operations page is deferred.

## Read

- autobuild/steps/TS9C-common.md, sections 1, 2 (item 8) and 3
- packages/server-admin/src/procedures/record-storage.ts (the exemplar) and index.ts; packages/server-admin/src/audit.ts lines 1 to 55 (`READ_ONLY_PROCEDURES`)
- packages/api-contract-admin/src/contract.ts: `recordStorage`, `totalsRollups` (TS9B's group, the newest), `jobs` and the object `adminContract`; its exports in index.ts
- `reportingState` and `ReportingState` in packages/db/src/reporting.ts (exported by `@erp/db`); `platformDatabaseIds()` in packages/server-admin/src/lifecycle/parts-tick.ts (the ids of `platform.databases`, by id; exported, no argument)
- packages/server-admin/test/record-storage.test.ts (form of the test); packages/server/test/csv/csv-reporting.test.ts (stand-in and probe). A server that is not in recovery is a copy only when it is the database itself, so a promoted standby says `error`
- the lists that name every procedure: `grep -rnE "recordStorage|totalsRollups|jobs.overview" packages/server-admin/test/gate/gate.test.ts packages/server-admin/test/overrides/no-record-data.test.ts packages/api-contract-admin/test/contract.test.ts packages/server/test/isolation/staff.test.ts`

## Owns

- packages/api-contract-admin/src/{contract,index}.ts, packages/server-admin/src/procedures/reporting.ts (new) and its line in index.ts, packages/server-admin/src/audit.ts (one line)
- packages/server-admin/test/reporting-status.test.ts (new), the added lines in the lists above: gate.test.ts (sorted: after `recordStorage.tenant`), no-record-data.test.ts (its inputs), contract.test.ts (the title and the list of groups; a group of its own). staff.test.ts makes its refusals from the contract, so it needs no line for that

## Do not change

- packages/db, staff roles and permissions, apps, packages/blocks-staff, contract tests, any existing expectation but those lists

## Interfaces

- `reporting.status`: `adminProcedure('jobs.read')` (feature `admin.core` comes with it), no input, output `{ databases: [{ id: string, configured: boolean, usable: boolean, lagSeconds: number | null, asOf: string | null, reason: 'not_configured' | 'lag' | 'error' | null }] }`.
- One entry per row of `platform.databases`, `main` first, then by id. Use `platformDatabaseIds()` and move `main` to the front; do not write a second query (alert-rules.ts has a private `databasesOf` that takes an alert context: leave it).
- `configured` is `reason !== 'not_configured'`; `asOf` is null when `lagSeconds` is null (the copy's state is then not known: `reportingState` always gives an `asOf`, and under `not_configured`, `error` and sometimes `lag` it is only the time of the check). `reportingState` never rejects and is limited to 2 s: ask all at once.
- It is a read: listed in `READ_ONLY_PROCEDURES`, no audit row.
- Nothing of a URL, a host or an error text in the answer. No start-up check for the variables.

## Tests, names with these tags

- `status-none:` no variable: every database `configured: false`, `usable: false`, `asOf: null`
- `status-usable:` the stand-in for `main`: usable, lag 0, `asOf` an ISO instant; `status-lag:` the probe itself returns `{ usable: false, lagSeconds: 400, reason: 'lag', asOf }` (`reportingState` gives a probe's state as it is and does not judge its lag): not usable, `reason: 'lag'`, the 400 and that very time; `status-error:` a URL that is not `erp_client` on that database: `error`, `asOf: null`
- `status-roles:` owner and support get it; a role without `jobs.read` 403; no session 401. A 200 leaves no row of `reporting.status` in `platform.staff_audit` (asked by `staff_id` and `action`, as in record-storage.test.ts)
- `status-holds-nothing:` with tenants, records and a password in the URL, in each of the states usable, lag and error: the answer has the six members only, and no tenant id, host, user or password
- in staff.test.ts: a session of the client app is refused, as for the other staff procedures (exists: the case is made for every procedure of the contract; show in the report that it ran for `reporting.status`)

## Done when

- `pnpm test packages/server-admin/test/reporting-status.test.ts packages/server-admin/test/gate packages/server-admin/test/overrides packages/server-admin/test/staff-roles packages/api-contract-admin/test packages/server/test/isolation/staff.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` pass
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`

## Out of scope

- The section on the Operations page (autobuild/UI_DEFERRED.md). Configuring a copy (TS9A).
