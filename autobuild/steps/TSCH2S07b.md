# TSCH2S07b · Restore swap takes the booking lock before it replaces rows

## Outcome

A tenant restore can no longer leave a hold beside the restored ones: the swap takes the lock every hold writer takes before
it deletes and re-inserts the tenant's rows, so a booking being written either finishes before the swap (and is rewound
with everything else) or waits and runs after it against the restored rows (`autobuild/SPEC.md` Q37.57, added by the plan;
the finding of TSCH's close in `autobuild/FINDINGS.md`: "the part-38 restore writes `schedule_holds` outside the booking
lock"). Repair it by its cause, with a test that fails without the repair.

**The cause, as the code stands.** Every writer of a live hold calls `writeHold` (`packages/server/src/schedule/holds.ts`),
which first locks the tenant's `tenant.schedule_settings` row (`LOCK`: `select bindings … for update`), then runs its overlap
query and inserts (`INSERT`) (`docs/ARCHITECTURE.md` "The booking flow"). The restore swap
(`packages/server-admin/src/restore/swap.ts`, `swappingPhase` → `swapChange` → `apply`) runs in one `commitChange` on the
tenant's database: an advisory lock of the run, the applied-row check, the live config, then `RESTORE_SWAP_SQL`
(`packages/db/src/restore.ts`) = `tenant_fn.restore_swap` (`packages/db/migrations/tenant/3810_restore_stage.sql`), which
deletes and re-inserts the tenant's rows of every `restore` table one after another (`schedule_holds` and
`schedule_settings` are both `restore` in `packages/db/src/tenant-tables.ts`). It never takes the settings row lock first.
A `writeHold` that commits while the swap is between its delete of `tenant.schedule_holds` (whose snapshot does not see the
new hold) and its delete of `tenant.schedule_settings` (which then waits for that writer's lock) leaves its hold in the
restored tenant: an orphan beside the snapshot's holds, which can overlap one of them (a double booking).

**The repair.** Before step 3 of the swap (before `RESTORE_SWAP_SQL`, after the applied-row check), the swap locks, `for
update`, the tenant's rows of every manifest table that declares a new optional member of `TenantTableInfo`,
`lockBeforeSwap?: true` ("writers of this tenant serialize on its rows; a restore swap locks them before it replaces any
row"), set on `schedule_settings` only, with its comment. Names come from the manifest only (`ctx.manifest`), quoted as
identifiers; a flagged table that does not exist live is skipped. Lock order stays one way for every party (the settings row
first, then holds): `writeHold`, the sweep, the Calendly events and the swap take the settings row first; `setHoldState` and
the calendar job's `calendar_event_id` update take no settings lock and wait for nothing the swap holds. A `writeHold` that
waited for the swap finds the settings row replaced and fails closed (`schedule_not_bound`), as written today: keep that, and
say in a comment of `holds.ts` that a retry then works on the restored rows. Change nothing else of the swap (steps, counts,
audit detail, replay hooks). `docs/HOWTO.md` "Add a tenant table": one added sentence on `lockBeforeSwap`. A dated line in
`autobuild/FINDINGS.md`: the finding is repaired by TSCH2S07b (added; the old line stays).

**Tests** in `packages/server-admin/test/restore/swap.test.ts`, titled with `TSCH2S07b`, sharing **one added tenant, staged
once** (`stagePages` and the other helpers of `swap-support.ts`), each running **only the swapping phase** (`swappingPhase`),
not a whole restore run. No server-admin test imports from `packages/server/src` (they use `@erp/server/adapters` and
`@erp/server/testing`), so do not: write `tenant.schedule_settings` with a non-empty `bindings` row and holds directly, and
play the writer with `writeHold`'s own two statements in its order (`LOCK`, then `INSERT`, copied from `holds.ts` with a
comment naming it):
1. a writer holds the settings row lock (an open `commitChange` whose `apply` runs `LOCK` and `INSERT`, then waits on a
   promise) while the swap starts: the swap waits (a not-granted lock of its backend in `pg_locks`, or its promise not
   settling while the writer is held, with no timer); after the writer commits, the swap finishes and the tenant's holds
   equal the snapshot's: the concurrent hold is gone. Without the repair this case fails (try it);
2. a writer that starts while the swap is inside its transaction (paused in a replay hook registered with
   `registerRestoreReplay`, which runs after the rows are loaded) waits, and after the swap commits its `LOCK` finds no row
   (what makes `writeHold` answer `schedule_not_bound`) or the restored row, and no live hold overlaps a restored hold;
3. a `lockBeforeSwap` flag on a manifest table that does not exist live (injected through `ctx.manifest`) is skipped and the
   swap succeeds.
Measure the file's duration before and after (vitest JSON reporter) and put `Swap file time: before <n> s, after <m> s` in
your report; the growth must be at most about 20 s (a check reads it).

Something else of the restore found broken (a record without its hold after a swap that cut a booking between its hold
and its record, for example) goes into your report under `For the chain session:`, not repaired here (`autobuild/CHAIN.md`
rule 7).

## Read

- `packages/server-admin/src/restore/swap.ts` lines 1–40 and 240–397; `restore/replay.ts` lines 1–60 and 105–140
- `packages/db/src/restore.ts` lines 60–80; `packages/db/migrations/tenant/3810_restore_stage.sql` lines 140–310
- `packages/db/src/tenant-tables.ts` lines 1–30 and 80–130; `packages/server/src/schedule/holds.ts` lines 1–130
- `packages/server-admin/test/restore/swap.test.ts` lines 1–140 and `swap-support.ts`

## Owns

- `packages/server-admin/src/restore/swap.ts` (the lock step), `packages/db/src/tenant-tables.ts` (the member and the flag), a comment in `packages/server/src/schedule/holds.ts`
- `packages/server-admin/test/restore/swap.test.ts`, `swap-support.ts` (additions)
- `docs/HOWTO.md` (one sentence), `autobuild/FINDINGS.md` (one dated line)

## Do not change

- Every frozen file; applied migrations (`3810` included: the repair is in TypeScript); TSCH's tests; every other file of `packages/server-admin/test/restore/`; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server-admin/test/restore/swap.test.ts packages/db/test/tenant-tables.test.ts` passes, with the `TSCH2S07b` cases
- `pnpm check:db-access` passes
- your report has `Swap file time: before <n> s, after <m> s` with `m − n` at most 20

## Out of scope

- Other restore findings; the booking flow itself.

## For the reviewer (independent: you did not see the work)

Check that the lock is taken before any row is replaced, in the swap's own transaction, from the manifest only; that lock
order cannot deadlock with `writeHold`, the sweep, the Calendly events, `setHoldState` or the calendar job; that case 1 fails
with the lock step removed (try it); that the cases run only the swapping phase on one staged tenant. A duplicate of existing
code (a second lock, or a schedule-specific branch inside the generic swap) is a MUST finding: replace it with the existing
code. Do not read `autobuild/reports/TSCH2S07b.md` before you have formed your own findings. Write only your review report:
TSCH2S08b records this review's row in `autobuild/FABLE_OWED.md`.
