# TS9BS11 · Staff procedures

## Outcome

Staff can see which stored totals a tenant has and how they are doing, add one by hand, rebuild one and switch one off or on, by API. Every
change is audited, and no answer holds a record value.

## Start here

The step was built before and stopped at one line: tools/seed/platform.test.ts was protected by mistake. That work is in
autobuild/failed/TS9BS11.patch, its report in `git show HEAD:autobuild/reports/TS9BS11.md` (or the file itself, if it is there). Apply the patch with
`git apply autobuild/failed/TS9BS11.patch`, read it against this brief as you would your own work, add the one missing name, then run every check
and the full verify on the result. Its lines in docs/DECISIONS.md are in the tree already: do not add them twice. Do not change the patch file.

## Read

- autobuild/steps/TS9B-common.md (all of it)
- the "Staff" table of design 4.3: `grep -n "totalsRollups.tenant" docs/design/part-32.md`, then the lines around it
- packages/server-admin/src/procedures/record-storage.ts (reads one tenant), jobs.ts lines 330 to 400 (writes in a tenant as the admin role, `actorOf`, the audit), index.ts, base.ts, packages/server-admin/src/audit.ts
- packages/api-contract-admin/src/contract.ts (`recordStorage`), roles.ts; docs/HOWTO.md "Add a staff permission"
- packages/server-admin/test/record-storage.test.ts; the lists that name every procedure: packages/api-contract-admin/test/contract.test.ts, packages/server-admin/test/gate/gate.test.ts, packages/server-admin/test/overrides/no-record-data.test.ts, packages/server/test/isolation/staff.test.ts
- packages/records/src/store/rollup/index.ts

## Owns

- packages/server-admin/src/procedures/totals-rollups.ts and its wiring; the contract group `totalsRollups`; permission `totals.manage`
- its label and description in packages/i18n/locales/en.json (`admin`, `permissions`), then `pnpm i18n:test-language`
- packages/server-admin/test/totals.test.ts, the added lines in the lists above
- `OWNER_BY_DEFINITION` in packages/db/test/platform/staff-roles.test.ts and in tools/seed/platform.test.ts: the name `totals.manage`, nothing else
  in the two files (docs/HOWTO.md "Add a staff permission": `owner` holds a new name by definition, not in its row)

## Do not change

- packages/records/src, apps, packages/blocks-staff, contract tests, any other file of tools/seed

## Interfaces

Feature `admin.core`. Input and output as the design's table, **without `generation`**; `feature` says whether the tenant has the key.

- `totalsRollups.tenant` (`tenants.read`): one read transaction of that tenant; `typeKey` from its published configuration, null when gone; ids, counts, states, times. No bucket, no dimension value, no sum.
- `totalsRollups.create` (`totals.manage`): checks the definition with `definitionAllowed` and `defHash` of `@erp/records/rollup-plan` (computed fields, groupable dimensions, totalable measures, the date field's type, limits per type and tenant); the first wrong member is `VALIDATION { path, code: 'invalid' }`; an active
  equal definition is `CONFLICT`. Inserts with source `staff`.
- `totalsRollups.rebuild`, `totalsRollups.setEnabled`: an id that is not a rollup **of that tenant** is `NOT_FOUND`. Off: `disabled`, reason `staff`. On: a rebuild with a new id.
- Each write is one `commitChange` as the admin role with the staff member as actor, under `lockTotals(tx, 'wait')`, queues `totals.sync` by `jobEvent` in the same change, and writes the staff audit row (`context.audit.record`) with ids only. A tenant without the key may be prepared: its rollups stay `building`
  unused, and the daily check purges them (say so in the comment).
- `totals.manage` is held by `owner` only. No new role, no migration.

## Tests, names with these tags

- `staff-list:`, `staff-create:`, `staff-create-refused:` (fields of another type, a computed field, five dimensions, the limits, a duplicate), `staff-rebuild:`, `staff-switch:`
- `staff-other-tenant:` tenant A with a rollup id of B: `NOT_FOUND`, and nothing of A or B changed
- `staff-support-refused:` support may read, not write; no session, nothing
- `staff-audit:` the tenant's and the staff audit row of each write; `staff-no-values:` a tenant whose record values are marker texts: no answer, audit row or event holds one

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s11` passes
- `pnpm test packages/server-admin/test/gate packages/server-admin/test/overrides packages/server-admin/test/staff-roles packages/api-contract-admin/test packages/server/test/isolation/staff.test.ts packages/i18n/test tools/seed/platform.test.ts` passes
- `pnpm check` passes; the staff matrix covers the four procedures for owner, support and no session
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`

## Out of scope

- The section "Pre-computed totals" on the tenant page (deferred). The restore (TS9BS12).
