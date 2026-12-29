# TAB1S09a · The record that staff looked at a tenant's tests

## Outcome

`noteStaffRead` leaves, before staff see a tenant's own test, a row in the tenant's audit log, a notification to its admins and a row in the staff audit: once per staff member, tenant and UTC day, also with twenty reads at once. When a part of it cannot be written it throws, and the caller (TAB1S09) then answers nothing.

## Read

- autobuild/steps/TAB1-common.md
- docs/HOWTO.md: "How to add a notification kind"
- packages/server/src/notifications/{kinds,notify}.ts, locales/en.json, packages/server/test/notifications/kinds.test.ts; packages/server/src/tenant-admins.ts; packages/server/src/connectors/oauth/store.ts lines 395 to 450 (`notify` to the admins inside a change)
- packages/db/src/logs.ts lines 60 to 110 (`AUDIT_LOG_SOURCE`); packages/server-admin/src/audit.ts lines 60 to 135 (`staffAudit`); packages/server-admin/src/credits/audit.ts
- packages/server-admin/src/testing.ts; packages/server/src/experiments/index.ts

## Owns

- packages/server/src/experiments/staff-read.ts with its index line; packages/server-admin/src/experiments/staff-read.ts with its index line; the kind in notifications/kinds.ts and its texts in locales/en.json
- packages/server-admin/test/experiments/staff-read.test.ts (new); the added kind in tests that list the kinds

## Interfaces

```ts
// packages/server: the tenant's half, one commitChange
export function commitStaffRead(db: TenantDb, staff: { staffId: string; requestId: string }, now: Date): Promise<{ added: boolean }>;
// packages/server-admin
export function noteStaffRead(tenantId: string, staff: { staffId: string; requestId: string }, now?: Date): Promise<void>;
```

1. **`commitStaffRead`**: action `experiments.staff_read`, object `{ kind: 'staff', id: staffId }`, actor with the staff id, one event `experiments.staff_read` with the day only, and `notify` of the new kind to `tenantAdmins(tenantId)` (read before the change) with `dedupeKey` `staff.read_tests:<staffId>:<UTC day>`. At most once a day: under an advisory transaction lock on tenant, staff and day it looks in `AUDIT_LOG_SOURCE` for the row of that day and, when there is one, leaves the change by a private exception caught outside, so nothing is written twice and `added` is false.
2. **`noteStaffRead`** calls it and then writes one row of `platform.staff_audit` (`experiments.staff_read`, target `tenant:<id>`), also at most once a day, under a lock of its own. A process killed between the two writes the second one at the next read, because each half looks for itself. Two databases, so two transactions, never one statement.

The kind `staff.read_tests`: feature `notifications.inbox` (so the admins also hear of it when the tenant no longer has `experiments.core`), inbox on, email `digest`, push off, no link. The text says that a member of the platform's staff looked at the tests of the workspace, without a name or an id. A tenant without admins or without that feature is still recorded in both logs. `tenant.staff_access` is not used: its rows are sign-ins as one of the tenant's users.

It runs in the staff process (`setDbRole('admin')`): prove with a call through the admin role that `tenantAdmins`, `notify` and the queueing of the delivery work there.

## Done when

- `pnpm test packages/server-admin/test/experiments/staff-read.test.ts packages/server/test/notifications` passes, with: two reads on one day leave one row each and one notification per admin; the next UTC day a new one; 20 at once; another staff member; another tenant; a tenant without admins; a failure of the tenant's half (nothing in the staff audit, it throws) and of the staff audit (it throws; the next call writes only what is missing); a time one minute before and after midnight UTC
- no name, e-mail address or reason of the staff member is in what the tenant can read; the audit row holds the staff id as every staff action does
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Procedures and permissions (TAB1S09). No review follows this step: TAB1S11 reviews it.
