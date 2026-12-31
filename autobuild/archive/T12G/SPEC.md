# Spec of track T12G: staff access is logged, and tenants read their audit log

Part 12 of `docs/plan/BUILD_ORDER.md`, work group F12, as the owner re-scoped it on 9 December 2026
(`docs/DECISIONS.md`, last `OWNER` lines; `docs/REQUIREMENTS.md` section 9, B5): the owner's staff
do not need a customer's permission to enter that customer's workspace. Dropped from this track:
the time-limited access grant with a reason and a level, every approval step, the HMAC-signed
tenant decisions, the read-only grant and the "require approval" option (design sections 2.24 to
2.27, `platform/1201_staff_grants.sql` of 3.1, the grant rows of 4.2 to 4.4, the grant cases of
5.2 and 5.4). Kept: every staff access recorded in the audit log (GDPR, SOC 2), readable by the
tenant's admins through the API; the email to the tenant's admins at each staff sign-in (B5, built
by T01A, unchanged until the owner says otherwise); staff permissions by staff role (T12A, merged).
What remains here: the staff lock of `support.start` and the re-check of the staff member when the
tenant redeems a support hand-off (the medium finding of `autobuild/FINDINGS.md`, T12A closing);
staff touches of tenant data that cannot skip the tenant's audit log; and the tenant's own read and
export of its audit log. The design is `docs/design/part-12.md` sections 2.28, 3.2 (`1220`, the
audit grant only), 4.3 (`audit.list`, the export route), 5 and 6 (rows T12G); where the design
names a grant, this spec wins. Step ids `T12GS01` to `T12GS07`. Migrations
`platform/1204_handoff_staff_allowed.sql` (`1201` is taken by T12A's
`1201_staff_roles_main_permissions.sql`; `1202` and `1203` are named by T12H and T12I) and
`tenant/1220_audit_client_read.sql`; no online step. Branch `claude/final-build-t12g`.

## Where the track starts

Merged before it: T00; T01A (`tenant.staff_access` written first by `redeemSupport`, the email
to the tenant's admins on `staff_access.started`, `staffAccess.list`, `effect` in procedure meta,
`tenantAdmins`, `platform_api.handoff_staff`); T04 (`ctx.grants`); T11A (the dated audit table
`tenant.audit_log_v2`, `AUDIT_LOG_SOURCE` in `packages/db/src/logs.ts`, the `log-tables` check);
T12A (staff permissions are rows of `staff.roles`; `owner` holds every name, design 2.2;
`lockStaffChanges`, `editorRights` and `endSupportAccess` in `packages/server-admin/src/auth/`).
The planner compares design section 10 with the code first.

What is true before it: `support.start` (staff permission `support.signin`,
`packages/server-admin/src/procedures/support.ts`) makes a 60-second support hand-off into a
member's session in one transaction that takes no staff lock, so a request already in flight when
a disable or a role change commits can still create a hand-off after `endSupportAccess` removed
the unredeemed ones (`docs/THREAT_MODEL.md`, "Accepted until track T12G"); the tenant's redeem
route (`packages/server/src/routes/handoff.ts`, `redeemSupport`) checks the hand-off's staff id
and name but not whether that staff member is still enabled and still holds `support.signin`.
The tenant learns of each support sign-in (`tenant.staff_access`, audit `staff_access.start`, the
email of item 1.13), and every change made in a support session is audited with both identities.
Staff API procedures that read a tenant database during a request (`tenants.export`,
`audit.list`, the reads of `tenantConfig.*`) leave a row in `platform.staff_audit` only, none in
the tenant's audit log. `erp_client` cannot read `tenant.audit_log` (tenancy §5.3); only the staff
API serves it (`audit.list`).

## Requirements

- **Q12.73 Data (re-scoped).** `platform/1204_handoff_staff_allowed.sql`:
  `platform_api.handoff_staff_allowed(p_handoff_id uuid) returns boolean`, `SECURITY DEFINER`,
  conventions of tenancy §3 (search path ending in `pg_temp`, every type schema-qualified), changes
  nothing, `EXECUTE` for `erp_client` and `erp_admin`: true only when the hand-off exists, is of
  kind `support`, and its staff user exists, is not `banned`, and has role `owner` or a role whose
  `permissions` hold `support.signin`; false otherwise (no other detail). `platformApi()` wrapper
  `handoffStaffAllowed`. `tenant/1220_audit_client_read.sql`: `grant select on tenant.audit_log`
  and on T11A's `tenant.audit_log_v2` (the parent; its parts are read through it) to `erp_client`;
  still no `UPDATE` or `DELETE`. Tenancy §3 (one row) and `client-role.allow.json` with record
  lines; `pnpm db:migrate` twice; migration check. No `staff_grants`, `tenant_staff_policy`,
  `grant_id`, `reason` or `level` column anywhere.
- **Q12.74 Staff permissions.** Dropped (owner, 9 December 2026: staff need no customer
  permission). No `grants.open` or `grants.write`; `support.signin` stays the permission to enter.
- **Q12.75 Opening.** Dropped (owner, 9 December 2026: staff need no customer permission).
- **Q12.76 Signed decisions.** Dropped (owner, 9 December 2026: staff need no customer
  permission). No `GRANT_DECISION_SECRET`.
- **Q12.77 Starting (re-scoped): the staff lock of `support.start`.** The transaction of
  `support.start` takes the staff-change lock before it writes the hand-off (the advisory lock of
  `lockStaffChanges`, or a shared form of it on the same key, `pg_advisory_xact_lock_shared`, so
  support starts do not wait for each other while staff changes keep the exclusive lock), then
  reads the caller's rights inside the transaction with `editorRights` (never the gate's cache);
  a banned caller or one without `support.signin` gets `FORBIDDEN` and no hand-off. Input, output
  and the 60-second hand-off are unchanged. Test
  (`packages/server-admin/test/support/start-lock.test.ts`): a disable and a role change that drops
  `support.signin` each race a `support.start`; after both commit, no unredeemed support hand-off
  of that staff member exists, in every interleaving the test forces.
- **Q12.78 The redeem re-checks the staff member (re-scoped).** `redeemSupport` calls
  `handoffStaffAllowed(handoff.id)` before it writes `tenant.staff_access`; false gives the same
  `404` as every other refusal, with no row, no session and no cookie. Tests
  (`packages/server/test/support/redeem-staff-check.test.ts`): a hand-off whose staff member was
  disabled, or lost `support.signin`, after it was made (written directly, bypassing the staff
  API) is refused; an `owner` without the name in its row is accepted; a `self` hand-off is
  unaffected.
- **Q12.79 Read-only grants.** Dropped (owner, 9 December 2026: staff need no customer
  permission).
- **Q12.80 The tenant decides.** Dropped (owner, 9 December 2026: staff need no customer
  permission). No `staffAccess.pending`, `decide`, `end`, `policyGet`, `policySet`; no feature
  `staffaccess.approval`.
- **Q12.81 People are told.** Dropped (owner, 9 December 2026: staff need no customer
  permission). There is no request to announce; the email of item 1.13 at each support sign-in
  (T01A) stays exactly as built.
- **Q12.82 The staff access page.** Dropped (owner, 9 December 2026: staff need no customer
  permission). T01A's `staffAccess.list` and its page stay as they are.
- **Q12.83 Staff screens.** Dropped (owner, 9 December 2026: staff need no customer permission).
- **Q12.84 Tenants read the audit log.** With the grant of `1220`, the readers use
  `AUDIT_LOG_SOURCE` (no table name outside `packages/db`); `audit.list` and
  `GET /api/audit/export` (design 4.3) with grant `manageMembers` and feature `audit.log` (added,
  starting off), keyset paging on `(at, id)`, filters (`from`, `to`, `actorUserId`, `action`,
  `objectKind`, and `staffOnly` for rows with a staff actor), at most 366 days per export, CSV and
  JSON lines; each row carries the staff id and display name when a staff member acted; a record's
  detail cut to the fields the reader may see now (2.28); each export writes an `audit.export`
  row. Tenancy §1.4, §1.5, §5.3 and `write-path.test.ts` with record lines.
- **Q12.85 The audit log page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for
  the screens built later: `views/settings/audit-log.tsx` with filters, paging and export; text
  from the catalogs; accessibility scan; `e2e/audit-log.spec.ts`.
- **Q12.86 Isolation (re-scoped).** K1 cases: a support hand-off of B redeemed on A's host (as
  today, still refused); `handoff_staff_allowed` with another tenant's or an unknown hand-off id
  says false and reveals nothing else; `audit.list` and the export in A never return B's rows;
  hidden fields cut from audit details; the staff-access rows of Q12.119 written for A never
  appear in B's log; the new procedure and route in the census.
- **Q12.87 Frozen clauses (re-scoped).** Design section 6 rows T12G, without the grant
  functions: tenancy §1.4, §1.5, §5.3 (the audit read), §3 (the one new function, not six), §6.3
  only if it lists the redeem's checks; `packages/db/test/contract/write-path.test.ts`;
  `packages/db/test/contract/client-role.allow.json`. Each changed in the step named below, with
  its record line and an independent review.
- **Q12.88 Documents (re-scoped).** Added lines: `docs/ARCHITECTURE.md` sections 11 and 13 (no
  grant; the lock, the redeem re-check, the logged staff touches, the tenant's audit read),
  `docs/THREAT_MODEL.md` (the "Accepted until track T12G" line replaced by what now holds; the
  logged staff touches), `docs/HUMAN_TODO.md` (which plans hold `audit.log`). No secret, no
  `.env.example` line.
- **Q12.119 Staff touches of tenant data cannot skip the tenant's audit log (new).** Every staff
  API request that opens a tenant database goes through one helper,
  `packages/server-admin/src/tenant-access.ts` (`staffTenantDb(context, tenantId, access)`), which
  first writes one row of that tenant's audit log through `commitChange` (actor `{ userId: null,
  staffId, requestId }`, action `staff_access.<access>` with `access` one of `export`,
  `audit_read`, `config_read`, `config_write`, `upgrade`, `job_retry`, object
  `{ kind: 'tenant', id: tenantId }`, detail `{ procedure }` and never a record value), and only
  then returns the tenant handle; when the row cannot be written the procedure answers an error
  and has read nothing (fail closed). `tenants.export`, the staff `audit.list`, `tenantConfig.*`,
  `upgrades.plan`, `apply` and `rollback`, and the job retry use it (a write that already commits
  its own tenant change with the staff id may log through that change instead, proven by a test
  reading the tenant row). Exempt, each named in the test with its reason: the reads of a
  published version and its pins only (`tenants.get`'s summary, template usage,
  `upgrades.candidates`; T12H moves them to the platform) and `tenants.delete` (the tenant's log
  goes with it; `platform.staff_audit` keeps the record). Test
  `packages/server-admin/test/tenant-access/logged.test.ts`: reads the sources of
  `packages/server-admin/src/` (request paths, not the tick modules part 11 adds) and fails when
  `getTenantDb`, `snapshotTenantDb` or `purgeTenantData` appears outside the helper and the exempt
  list; and calls each listed procedure and finds its row in the tenant's log.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; the cases of Q12.86 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 (two migrations) | `pnpm kpi:k4 --gate` |
| KA browser suite | 100 % pass (existing suites) | `pnpm test:e2e` |

## What changes for people using the app

Staff enter a workspace as before, without asking. A staff member who was disabled or lost
`support.signin` can no longer enter through a link made just before. Every staff touch of a
workspace's data is in that workspace's audit log; with `audit.log`, the tenant's admins read and
export the log through the API, with record values they may not see left out.

## Frozen clauses changed

Tenancy.md §1.4, §1.5, §3 (one function row), §5.3, and §6.3 only if it lists the redeem's checks;
`packages/db/test/contract/write-path.test.ts`; `packages/db/test/contract/client-role.allow.json`.

## Out of scope

Everything dropped above (grants, reasons shown to the tenant, levels, approvals, signatures,
read-only sessions). Removing `erp_admin`'s tenant reach and the staff `audit.list` and
`tenantConfig.*` procedures (T12H); the audit chain (T12I); changing the email of item 1.13.

## Decisions taken by default

- The staff lock is taken in its shared form by `support.start` when the planner adds that form;
  otherwise the exclusive `lockStaffChanges` (support starts are rare).
- The redeem re-check is a boolean platform function; the client role learns nothing else about
  staff.
- Staff touches are logged per request, not per row read; a support session is logged at its
  start (T01A) and by each change made in it.
- Tenants read the audit log with `manageMembers`, cut to visible fields (2.28).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screen below was taken out of this track and is listed in
`autobuild/UI_DEFERRED.md`; the data, logic and procedures it calls stay in the steps above.
Existing screens keep working and their tests stay as they are. The staff access page with grant
controls (old T12GS09) and the admin `tenants/access` page (old T12GS11) are dropped with the
grants, not deferred.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T12GS10 | Client `settings/audit-log` with filters, paging and export; `e2e/audit-log.spec.ts` | `audit.list`, `audit.export` |
| old T12GS13 | Accessibility scan and whole browser suite with the screen above | as above |

Step ids were renumbered when the grants were dropped (owner, 9 December 2026); the earlier ids
`T12GS01` to `T12GS13` no longer apply.

## Step outline

"Fable": independent review of a change to sign-in, isolation or permissions (`fable`,
`high`). No step is built by Fable.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T12GS01 | Staff lock and redeem re-check | build | `platform/1204`, the `platformApi()` wrapper, tenancy §3 and `client-role.allow.json` with record lines; the lock and rights re-read in `support.start`; the re-check in `redeemSupport`; `start-lock.test.ts`, `redeem-staff-check.test.ts`. Proven by `pnpm db:migrate` (twice), `pnpm test packages/server-admin/test/support packages/server/test/support packages/server/test/handoff.test.ts`, `pnpm test:contract`, `pnpm kpi:k1 --gate` | opus, high | Fable | Q12.73, Q12.77, Q12.78 |
| T12GS02 | Staff touches are logged | build | `tenant-access.ts`, every request-path call site moved to it, `tenant-access/logged.test.ts`. Proven by `pnpm test packages/server-admin` | opus, high | Fable | Q12.119 |
| T12GS03 | The audit log for tenants | build | `tenant/1220`; `audit.list`, the export route, masking, the feature key; tenancy §1.4, §1.5, §5.3 and `write-path.test.ts` with record lines; `packages/server/test/procedures/audit.test.ts`. Proven by `pnpm db:migrate` (twice), the test, `pnpm test:contract`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | Fable | Q12.73, Q12.84, Q12.87 |
| T12GS04 | Isolation cases | test | The cases of Q12.86. Proven by `pnpm kpi:k1 --gate` | sonnet, high | opus | Q12.86 |
| T12GS05 | Harden and integrate | integrate | Through the API: a support sign-in (row, audit, email in the outbox), a staff export and a staff configuration read (their tenant rows), a tenant admin reading all of them through `audit.list` and the export; a disabled staff member's link refused; repairs of what the reviews left open; `docs/THREAT_MODEL.md` lines. Proven by `pnpm verify`, `pnpm test:e2e` (existing suites), `node tools/checks/frozen.mjs --reviewed` | opus, high | Fable | Q12.73 to Q12.88, Q12.119 |
| T12GS06 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; suites registered; `--floor --raise` | sonnet, medium | none | all |
| T12GS07 | Documents | docs | The added lines of Q12.88 | sonnet, medium | sonnet | Q12.88 |

Order: S01; S02 and S03 after S01, in either order; S04 after S02 and S03; then S05 to S07.
