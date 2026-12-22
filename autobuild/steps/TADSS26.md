# TADSS26 · Staff procedures

- Mark: needs TADK and TADH. Exactly: `advertising.read`, `advertising.money` in `STAFF_PERMISSIONS`; the router
  `advertisingManagers` (TADH). Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the
  merged code wins over this brief.
- Beside: one step at a time, unless the chain session decides otherwise.
- Requirements: Q41.1187, Q41.1188. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1187 Q41.1188`

## Outcome

Staff can see a tenant's advertising, set mode, limits and ceiling, stop and start it, handle plans and changes, each with its own
permission and two audit rows, and never wait for a platform.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/SPEC.md: the table of Q41.1187
- packages/api-contract-admin/src/advertising/{schemas,managers}.ts, contract.ts (end);
  packages/server-admin/src/procedures/tenant-config.ts, advertising/managers.ts, index.ts; packages/server-admin/src/audit.ts
- packages/server-admin/test/staff-roles/matrix.test.ts, test/coverage.test.ts, test/gate/gate.test.ts

## Owns

- packages/api-contract-admin/src/advertising/tenant.ts, contract.ts, index.ts (added lines);
  packages/server-admin/src/procedures/advertising/tenant.ts, procedures/index.ts, audit.ts (added lines)
- packages/server-admin/test/advertising/tenant.test.ts; rows in the matrix, coverage and gate tests; packages/server/src/index.ts
  (exports)

## Do not change

- TADH's and TADY's handlers.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Router `advertising` with `tenant`, `limits`, `plans`, `changes`, and `managers` and (when merged) `funds` mounted; the old router
  names stay as aliases until no caller is left.
- A staff procedure writes rows and queues a job. The staff side holds no key and never waits for a platform; a test proves no
  import of the door.
- Every `accountId`, `planId`, change id is looked up under the **named** tenant. `limits.*` need `advertising.money`, not `manage`.
- `tenant.start` ends a staff stop or a `changed_outside`; it accepts no terms and sets no budget.
- `changes.list` shows `month_turn` as its own state "waits for the month to turn", with `next_at`. Lead values never appear.
- Reads go into `READ_ONLY_PROCEDURES`; plans in an audit row are summarised, not stored.

## Done when

- the matrix rows first; each procedure without its permission
- an account of tenant B under tenant A's id: not found
- the tenant's audit row and the staff audit row of each change
- `pnpm test packages/server-admin packages/api-contract-admin` and `pnpm kpi:k2 --gate` pass
- `node autobuild/steps/tads-checks.mjs tests packages/server-admin/test/advertising packages/server-admin/test/staff-roles
  packages/api-contract-admin` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS26` (the full `pnpm verify`; contract section 1) ends with
  exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Lists over all tenants, `platforms.*`, `exposure.set` (TADO); screens.

## Review

By an agent that did not see the work, on Opus at high effort. Permissions: use each procedure one right short, and across tenants.
A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS26 | second look at the staff procedures (permissions) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS26'` |
```
