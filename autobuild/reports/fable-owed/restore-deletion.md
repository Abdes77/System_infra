# restore-deletion: second look (Fable) at main 2efc83bb8

The number in square brackets is the row's line in `autobuild/FABLE_OWED.md` of main 2efc83bb8. Findings that are
still open carry no steps here (order 685); chain E's chain session has them.


Verdict: the isolation, sign-in and permission rules of the restore and of the deletion hold as the code stands, with two
open findings: one medium, one low. Neither lets a row of one
company reach another. Nothing of severity high.

## Verdict per row
- [120] sound (snapshot reads as the admin role, read only, tenant set; host rule; fake source local only, its refs checked)
- [121] finding RD-2 (low; reproduced at unit level); key, outside calls, host check and sweep sound
- [122] sound (usage on `meta`, select on two tables only; nothing for the client role; checked in the test database)
- [123] finding RD-1 (medium; reproduced); owner functions, applied-entry check, republish, set-aside, replay hooks, pointers sound
- [125] sound (handlers, feature by the run's tenant, job reads its own tenant's run only)
- [126] sound (staff, permission and feature on preview, start, resume, cancel; audit row first)
- [127] sound (K1 cases; 5 planted faults, 5 red)
- [128] sound for the fixes named (request audit, access review at start and again in the swap, command feature check); the earlier finding on role definitions is repaired; RD-1 belongs to this row too
- [129] sound (records_copying guard, layout recheck, split counts, manifest kinds against the rule of the functions)
- [130] sound (guard and recheck; the recheck after the swap is also held by the owner function itself)
- [720] stays owed for the rest of the merge; sound for what was read: the deletion's line and its look at open restore runs, the closing of writes, the sign-in rows of a deletion, the one quota rule; the merge's other files not judged (see below)

## Open findings
- RD-1: restore; medium; reproduced.
- RD-2: restore; low; reproduced at unit level.

## Read
docs/contracts/tenancy.md 1.4, 1.5, 1.7, 2.5; docs/design/part-38.md 2 to 6; the functions `tenant_fn.restore_stage_put`,
`restore_stage_clear`, `restore_swap`, `rule_of_restore`, `close_tenant_writes` and their grants as the test database holds
them; packages/db/src: tenant-tables.ts, restore.ts, snapshot.ts, snapshot-fake.ts (head), migrate.ts (`ensureMetaTables`),
tenant-db.ts (write entry, locks, transaction limit); packages/server-admin/src/restore: engine.ts, swap.ts, stage.ts,
source.ts, fake.ts, neon.ts, access.ts, review.ts, roles.ts, replay.ts, point.ts, feature.ts, voice.ts, knowledge-replay.ts,
intake.ts (part), count.ts (part), deleted.ts (head), versions.ts (part); auth/tenant-restore.ts, auth/tenant-data.ts
(`deleteAuthRows`); procedures/tenant-restore.ts; jobs/tenant-restore.ts; lifecycle/delete.ts (`deleteTenant`, `mayDelete`,
`beginRemoval`, open-run checks), lifecycle/operations.ts (guard), tenant-lock.ts; tools/tenant-restore/cli.ts, capture.ts;
packages/server/src/limits/quota.ts; the K1 file of the restore and the restore tests named below.

## Run (local PostgreSQL, through the lock)
- As they stand: packages/server/test/isolation/tenant-restore.test.ts (11 passed);
  packages/server-admin/test/restore/one-at-a-time, procedures, other-tenants (21 passed).
- Under planted faults (all other cases green): swap.test.ts (33), confirmed-access, role-definitions, access-review (14),
  neon.test.ts (19), packages/db/test/snapshot.test.ts (12), tools/tenant-restore/test/cli.test.ts (24),
  lifecycle/line.test.ts with one-at-a-time (128), lifecycle/delete.test.ts, guards with request-audit (23),
  server/test/limits beyond and quota (99), export-delete.test.ts (31), layouts with dry-run (15).
- Three throw-away tests of my own (4 cases), removed.

## Planted faults
28 planted, 25 turned a test red. 3 stayed green: each is a first check in the server code whose refusal the database
function (or the consumed stage) gives again, so the outcome did not change; no test pins the first check alone.

## Not looked at
- The functions were not changed to plant faults in them (shared database); their refusals rest on the K1 file and my reading.
- lifecycle: archive, export, retained files, documents, refunds, the tick; count.ts, deleted.ts, outcomes.ts, links.ts,
  versions.ts beyond their heads; the admin app's pages; the browser suites.
- Bundle E1's merge as a whole (25 joined files): only the deletion's line, the quota rule and the sign-in rows of a deletion.
- No hosted Neon, no object store, no Stripe: only the local stand-ins.
- A move of a company between databases: no mover exists in main, so nothing to run against.
