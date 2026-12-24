# TADSS26a · Staff: the permission, tenant and limits

- Mark: needs TADK and TADH. Exactly: `advertising.read`, `advertising.money` in `STAFF_PERMISSIONS`; the router
  `advertisingManagers` and migration 4101 (TADH). Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the
  specs") first; the merged code wins over this brief.
- Requirements: Q41.1118, Q41.1187, Q41.1188. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1118 Q41.1187
  Q41.1188`

## Outcome

Staff can hold the right to manage a tenant's advertising; they see a tenant's advertising, set mode, limits and ceiling, stop and
start it, each with its own permission and two audit rows, and never wait for a platform.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/SPEC.md: Q41.1118 and the table of Q41.1187
- docs/HOWTO.md, "Add a staff permission"; packages/db/migrations/platform/1205_fleet_staff_permissions.sql;
  packages/api-contract-admin/src/roles.ts; packages/db/test/platform/staff-roles.test.ts lines 1 to 60 and the cases of 1201, 1205
  and 4101
- packages/api-contract-admin/src/advertising/{schemas,managers}.ts, contract.ts (end);
  packages/server-admin/src/procedures/tenant-config.ts, advertising/managers.ts, index.ts; packages/server-admin/src/audit.ts
- packages/server-admin/test/staff-roles/matrix.test.ts, test/coverage.test.ts, test/gate/gate.test.ts

## Owns

- packages/db/migrations/platform/4116_ads_staff_permission.sql; packages/api-contract-admin/src/roles.ts, test/contract.test.ts;
  packages/db/test/platform/staff-roles.test.ts; packages/i18n/locales/en.json and ar-XB.json (`permissions`)
- packages/api-contract-admin/src/advertising/tenant.ts, contract.ts, index.ts (added lines);
  packages/server-admin/src/procedures/advertising/tenant.ts, procedures/index.ts, audit.ts (added lines)
- packages/server-admin/test/advertising/tenant.test.ts; rows in the matrix, coverage and gate tests; packages/server/src/index.ts
  (exports)

## Do not change

- TADH's and TADY's handlers; `STAFF_ROLES.support`.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- **The permission.** `advertising.manage` stands in `STAFF_PERMISSIONS` before TADH's `advertising.read` and `advertising.money`,
  which its test wants last. `4116` writes it into the row `owner` only, once and repeatable, as 1205; numbered below 4117 and 4118,
  it runs after them, which the migrator allows. Label "Manage advertising", description "Plan, start, stop and undo a workspace's
  advertising. Does not change limits or money." It does not give `advertising.money`.
- Router `advertising` with `tenant.get`, `.setMode`, `.stop`, `.start`, `limits.set`, `.setCeiling`, and `managers` and (when
  merged) `funds` mounted; the old router names stay as aliases until no caller is left. `plans` and `changes` are TADSS26b's.
- A staff procedure writes rows and queues a job. The staff side holds no key and never waits for a platform; a test proves no
  import of the door.
- Every `accountId` is looked up under the **named** tenant. `limits.*` need `advertising.money`, not `manage`.
- `tenant.start` ends a staff stop or a `changed_outside`; it accepts no terms and sets no budget.
- Reads go into `READ_ONLY_PROCEDURES`.
- `tenant.setMode`, for the tenant or one account, writes `advertising.settings.changed { accountId | null, mode }` in the same
  commit, ids and the new mode only: TADA waits for it. The mode it already has: no event.

**From the finished steps (23 December 2026, chain C):**

- `limits.setCeiling` has no currency in the table, but `setCeiling` needs one (TADSS25b): the input names it, or it is the account's currency; settle it with a test. The answers of the staff procedures and the inputs of `plans.*`, `changes.decide` and `.undo` in packages/api-contract-admin/src/advertising/schemas.ts were made from the design, not from a table: correct them where this step needs it.
- Owns also packages/api-contract-admin/src/advertising/schemas.ts: limits.setCeiling takes { tenantId, ceiling: { amountMinor, currency } | null }; null gives back the ceiling every tenant has. (Review of TADSS00.)

## Done when

- a change of mode of the tenant and of an account: one event each in the same commit; the same mode again: none
- `owner` holds the right in row and code, `support` in neither; `4116` twice changes nothing; an edit of staff stays
- the matrix rows first; each procedure without its permission
- an account of tenant B under tenant A's id: not found
- the tenant's audit row and the staff audit row of each change
- `node autobuild/steps/tads-checks.mjs tests packages/server-admin/test/advertising/tenant.test.ts
  packages/server-admin/test/staff-roles/matrix.test.ts packages/api-contract-admin/test/contract.test.ts
  packages/db/test/platform/staff-roles.test.ts tools/seed/platform.test.ts` passes, and so do the other commands of the plan for
  this step: `pnpm db:migrate`, `pnpm test packages/server-admin packages/api-contract-admin packages/db/test/platform`, `pnpm
  kpi:k2 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS26a` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS26a` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Plans and changes (TADSS26b); lists over all tenants, `platforms.*`, `exposure.set` (TADO); screens.

## Review

By an agent that did not see the work, on Opus at high effort. Permissions: use each procedure one right short, and across tenants;
who holds the new name in a fresh database, in one of `main` before the track, and after an edit by staff. A reviewer does not run
the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS26a | second look at `advertising.manage` and the staff procedures for tenant and limits (permissions) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS26a'` |
```
