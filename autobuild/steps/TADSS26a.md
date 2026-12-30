# TADSS26a · Staff: tenant and limits

- Mark: needs TADK and TADH. Exactly: `advertising.read`, `advertising.manage`, `advertising.money` in `STAFF_PERMISSIONS`; the router
  `advertisingManagers` and migration 4101 (TADH). Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the
  specs") first; the merged code wins over this brief.
- Requirements: Q41.1118, Q41.1187, Q41.1188. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1118 Q41.1187
  Q41.1188`

## Outcome

Staff see a tenant's advertising, set mode, limits and ceiling, stop and
start it, each with its own permission and two audit rows, and never wait for a platform.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/SPEC.md: Q41.1118 and the table of Q41.1187
- packages/api-contract-admin/src/roles.ts and the cases of 3901 and 4101 in packages/db/test/platform/staff-roles.test.ts (nothing to change there)
- packages/api-contract-admin/src/advertising/{schemas,tenant,managers}.ts, contract.ts (end); packages/server-admin/src/procedures/{tenant-config,advertising/managers,index}.ts; packages/server-admin/src/audit.ts
- packages/server-admin/test/staff-roles/matrix.test.ts, test/coverage.test.ts, test/gate/gate.test.ts

## Owns

- packages/api-contract-admin/test/contract.test.ts (the new groups)
- packages/api-contract-admin/src/contract.ts (mounting `advertising/tenant.ts` of TADSS25a);
  packages/server-admin/src/procedures/advertising/tenant.ts, procedures/index.ts, audit.ts (added lines)
- packages/server-admin/test/advertising/tenant.test.ts; rows in the matrix, coverage and gate tests; packages/server/src/index.ts
  (exports)
- packages/server-admin/src/auth/names.ts, index.ts: `staffDisplayNames`; packages/server-admin/test/auth/staff-display-names.test.ts

## Do not change

- TADH's and TADY's handlers; `STAFF_ROLES.support`.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- **The permission exists.** `advertising.manage` came with `main` (migration 3901, track TLFC): the row `owner` holds it, `support` does not, its label is "Manage
  advertising". It is held for lead finding too. No migration, no role and no text is changed here; it does not give `advertising.money`.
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

- The forms are settled by TADSS25a (`limits.setCeiling` with its currency among them): this step changes none.


**Replan of 25 December 2026** (it wins over the lines above):

- (TADSS25d adds what the customer paid of them.) `tenant.get` shows **what the platforms' own fees cost us** (`platformFees`, TADSS22d): per month the sum and the part that rests on
  the dearest rate, null when nobody can say; it is staff's to see and no tenant's.
- Every member of TADSS25a's form of `tenant.get` is filled whole, `funds` from the port's `summary`, so that the screen "One tenant"
  needs no second call.
- **Names beside staff ids** (TADSS25a): `staffNames` answers the **email address** when a name is blank, so it is not used. New in packages/server-admin/src/auth/names.ts: `staffDisplayNames(ids: readonly string[]): Promise<Map<string, string | null>>`, the rule of `staffDisplayName` (trimmed; null when blank or holding an address, by the file's own `EMAIL`; null for an unknown id), one query, read once per answer. The two functions there stay word for word. Only for ids the answer holds anyway.
- **The money is mounted as `funds`**, `{ ...advertisingFunds.funds, fees: advertisingFunds.fees }`, the old name stays (TADSS25a). Without TADY in `main`: a line under `Open points:` with this very text.
- **From 25a:** the forms and contracts are exported already (`advertisingTenant`, `advertisingLimits`, `advertisingForms`). The table holds only the kind of who set a limit (`ads_limits.set_by`) and nobody for a mode: `setBy` and `modeSetBy` come from the audit rows, else null. Mount: `admin.advertising = { tenant, limits, plans, changes, managers, funds: { ...advertisingFunds.funds, fees: advertisingFunds.fees } }`.

**From the real code of TADY (30 December 2026)** (it wins over the lines above; contract section 17):

- TADY's router is `advertisingFunds` with `fees.{list,setPlan,setTenant}` and `funds.{get,list,adjust,refund,compare}`: the mount above fits as it stands.
- `funds` of `tenant.get` comes from the real `summary`; what its members mean stands in contract section 17, 4. Null means that no fee is set, not that there is no money.

## Done when

- with TADY in `main`: each procedure of `advertisingFunds` answers under both names, with the same permission and the same audit rows; `tenant.get` of a workspace without a fee, and of one that never paid
- `tenant.get` shows staff the protection of each managed account, from `protectionOf`
- a stop, a limit and a mode set by two staff members: each name beside its id for the role `support`, which may not list staff; a blank name, a name that is an address, one that contains one, an unknown id: null, and no address anywhere in the answer; and: `tenant.get` with fees of two platforms, with a month without a reading (null), without the funds port
- a change of mode of the tenant and of an account: one event each in the same commit; the same mode again: none
- `support` can read and do nothing else; a staff member with `advertising.manage` alone changes no limit and no ceiling

- the matrix rows first; each procedure without its permission
- an account of tenant B under tenant A's id: not found
- the tenant's audit row and the staff audit row of each change
- `node autobuild/steps/tads-checks.mjs tests packages/server-admin/test/advertising/tenant.test.ts
  packages/server-admin/test/staff-roles/matrix.test.ts packages/api-contract-admin/test/contract.test.ts packages/server-admin/test/auth/staff-display-names.test.ts
  packages/db/test/platform/staff-roles.test.ts tools/seed/platform.test.ts` passes, and so do the other commands of the plan for
  this step: `pnpm db:migrate`, `pnpm test packages/server-admin packages/api-contract-admin packages/db/test/platform`, `pnpm
  kpi:k2 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS26a` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Plans and changes (TADSS26b); lists over all tenants, `platforms.*`, `exposure.set` (TADO); screens.

## Review

By an agent that did not see the work, on Fable at high effort. Permissions: use each procedure one right short, and across tenants;
who holds `advertising.manage` because of lead finding and gets more than before. A reviewer does not run
the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the staff procedures for tenant and limits, and what `advertising.manage` opens (permissions). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS26a | second look at `advertising.manage` and the staff procedures for tenant and limits (permissions) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS26a'` |
```
