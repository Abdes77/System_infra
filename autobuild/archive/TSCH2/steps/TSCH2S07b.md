# TSCH2S07b · Restore swap takes the booking lock before it replaces rows

> **Reviewer, before your first command:** the step's commit holds the builder's report. Read the diff with `-- . ':!autobuild'` and open
> nothing in `autobuild/reports/` until your own findings are written down.

## Outcome

A tenant restore can no longer leave a hold beside the restored ones: the swap takes the lock every hold writer takes before
it deletes and re-inserts the tenant's rows, so a booking being written either finishes before the swap (and is rewound
with everything else) or waits and runs after it against the restored rows (`autobuild/SPEC.md` Q37.57, added by the plan;
the finding of TSCH's close in `autobuild/FINDINGS.md`: "the part-38 restore writes `schedule_holds` outside the booking
lock"; still so on main of 22 December 2026). Repair it by its cause, with a test that fails without the repair.

**The cause, as the code stands.** Every writer of a live hold calls `writeHold` (`packages/server/src/schedule/holds.ts`), which
first locks the tenant's `tenant.schedule_settings` row (`LOCK`: `select bindings … for update`), then runs its overlap query and
inserts (`INSERT`) (`docs/ARCHITECTURE.md` "The booking flow"). The restore swap (`packages/server-admin/src/restore/swap.ts`,
`swappingPhase` → `swapChange` → `apply`) runs in one `commitChange` on the tenant's database: an advisory lock of the run, the
applied-row check, the live config, the staged tables, then `RESTORE_SWAP_SQL` (`packages/db/src/restore.ts`) =
`tenant_fn.restore_swap` (`packages/db/migrations/tenant/3810_restore_stage.sql`), which deletes and re-inserts the tenant's rows
of every `restore` table one after another (`schedule_holds` and `schedule_settings` are both `restore` in
`packages/db/src/tenant-tables.ts`); then the built-in replay steps `config.republish` and `records.imports.stop`, the outbox and
the replay hooks. It never takes the settings row lock first. A `writeHold` that commits while the swap is between its delete of
`tenant.schedule_holds` (whose snapshot does not see the new hold) and its delete of `tenant.schedule_settings` (which then waits
for that writer's lock) leaves its hold in the restored tenant: an orphan beside the snapshot's holds, which can overlap one of
them (a double booking).

**The repair.** Before step 3 of the swap (before `RESTORE_SWAP_SQL`, after the applied-row check and the `records_copying`
refusal), the swap locks, `for update`, the tenant's rows of every manifest table that declares a new optional member of
`TenantTableInfo`, `lockBeforeSwap?: true` ("writers of this tenant serialize on its rows; a restore swap locks them before it
replaces any row"), set on `schedule_settings` only, with its comment. Names come from the manifest only (`ctx.manifest`), quoted
as identifiers; a flagged table that does not exist live is skipped. Lock order stays one way for every party (the settings row
first, then `schedule_calendars`, then holds): `writeHold`, the sweep, the Calendly events and the swap take the settings row
first; so does `chooseCalendar` (`schedule/calendars/link.ts`), which then takes the `schedule_calendars` row and then the holds.
`setHoldState` takes only a hold, and the calendar job (`writeHoldEvent` in `schedule/calendars/sync.ts`) the `schedule_calendars`
row `for share` and then a hold: both take no settings lock and may wait for a hold row the swap deleted, but nothing they hold
meanwhile is wanted by the swap, because `schedule_calendars` is `keep` and never touched by it, so there is no deadlock (they
then find no row to update). The CSV import job, whose rows `records.imports.stop` closes, takes no settings lock either. A
`writeHold` that waited for the swap finds the settings row replaced and fails closed (`schedule_not_bound`), as written today:
keep that, and say in a comment of `holds.ts` that a retry then works on the restored rows. Change nothing else of the swap
(steps, counts, audit detail, built-in replays, replay hooks). `docs/HOWTO.md` "Add a tenant table": one added sentence on
`lockBeforeSwap`. A dated line in `autobuild/FINDINGS.md`: the finding is repaired by TSCH2S07b (id `TSCH2-07b-1`, added; the old
lines stay).

**Tests** in `packages/server-admin/test/restore/swap.test.ts`, titled with `TSCH2S07b`, sharing **one added tenant** (seeded
beside the file's others before the capture, with a `tenant.schedule_settings` row whose `bindings` is not empty and one
hold, written directly) and **one dry run**: each case makes its real run with `realRun(tenant, previewId)`, takes it to
`swapping` with `stepUntil`, tests the swapping step (`step(runId)`), and lets the run finish (`runToEnd`), so the tenant's
next run may start and its stage is empty. The writer is the real `writeHold` of `packages/server/src/schedule/holds.ts`,
imported as this file already imports `../../../server/src/feed/*.ts`: no copy of its statements (add to the end of
`docs/DECISIONS.md`: `TSCH2S07b: reuse existing writeHold in the swap test instead of a copy of its lock and insert`).
1. a writer holds the settings row lock (an open `commitChange` whose `apply` calls `writeHold`, then waits on a
   promise) while the swap starts: the swap waits (a not-granted lock of its backend in `pg_locks`, or its promise not
   settling while the writer is held, with no timer); after the writer commits, the swap finishes and the tenant's holds
   equal the snapshot's: the concurrent hold is gone. Without the repair this case fails (try it);
2. a writer that starts while the swap is inside its transaction (paused in a replay hook registered with
   `registerRestoreReplay`, which runs after the rows are loaded) waits, and after the swap commits `writeHold`
   throws `schedule_not_bound` (its lock finds the old row gone) or runs against the restored rows, and no live hold
   overlaps a restored hold;
3. a `lockBeforeSwap` flag on a manifest table that does not exist live (the `manifest` option of `advanceRun`, given to the
   swapping step only) is skipped and the swap succeeds.

Measure the file's duration before and after (vitest JSON reporter) and put `Swap file time: before <n> s, after <m> s` in your
report; the growth must be at most 20 s (a check reads it).

Something else of the restore found broken (a record without its hold after a swap that cut a booking between its hold
and its record, for example) goes into your report under `For the chain session:`, not repaired here (`autobuild/CHAIN.md`
rule 7).

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `packages/server-admin/src/restore/swap.ts` lines 1–50 and 279–448; `restore/replay.ts` lines 1–60 and 73–147
- `packages/db/src/restore.ts` lines 60–80; `packages/db/migrations/tenant/3810_restore_stage.sql` lines 143–357
- `packages/db/src/tenant-tables.ts` lines 1–25 and 80–155; `packages/server/src/schedule/holds.ts` lines 1–130; `schedule/calendars/link.ts` lines 225–280 and `schedule/calendars/sync.ts` lines 135–160 (their locks)
- `packages/server-admin/test/restore/swap.test.ts` lines 1–245, 368–472 and 994–1084, and `swap-support.ts`

## Owns

- `packages/server-admin/src/restore/swap.ts` (the lock step), `packages/db/src/tenant-tables.ts` (the member and the flag), a comment in `packages/server/src/schedule/holds.ts`
- `packages/server-admin/test/restore/swap.test.ts`, `swap-support.ts` (additions)
- `docs/HOWTO.md` (one sentence), `docs/DECISIONS.md` (one line at the end), `autobuild/FINDINGS.md` (one dated line)

## Do not change

- Every frozen file; applied migrations (`3810` included: the repair is in TypeScript); the tests of TSCH, TINB3, TOAU and TSCH2S01–TSCH2S07a (`packages/server/test/isolation/schedule.test.ts` included); every other file of `packages/server-admin/test/restore/` (`imports.test.ts` included); `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm test packages/server-admin/test/restore packages/db/test/tenant-tables.test.ts packages/server/test/schedule` passes, with the `TSCH2S07b` cases of `swap.test.ts`
- `pnpm check:db-access` passes
- your report has `Swap file time: before <n> s, after <m> s` with `m − n` at most 20

## Out of scope

- Other restore findings; the booking flow itself.

## For the reviewer (independent: you did not see the work)

Check that the lock is taken before any row is replaced, in the swap's own transaction, from the manifest only; that lock
order cannot deadlock with `writeHold`, the sweep, the Calendly events, `chooseCalendar`, `setHoldState` or the calendar job; that case 1 fails
with the lock step removed (try it); that the cases share one tenant and one dry run and use the real `writeHold`. A duplicate of existing
code (a second lock, or a schedule-specific branch inside the generic swap) is a MUST finding: replace it with the existing
code. Do not read `autobuild/reports/TSCH2S07b.md` before you have formed your own findings. Write only your review report.

## Second attempt (23 December 2026)

The first attempt finished everything and stopped at `packages/db/test/schedule-tables.test.ts`, which this brief wrongly protected: it
compares the manifest entry with an exact object. Its work is in the tree: keep it (its report is copied to
`autobuild/logs/TSCH2S07b.attempt1.md`). Change exactly one line of that file, `schedule_settings: { restore: 'restore' }` to
`schedule_settings: { restore: 'restore', lockBeforeSwap: true }`; the gate checks that one line was replaced and no other. A
`TSCH2S07b:` line in `docs/DECISIONS.md` says so. Then run one full `pnpm verify` to its end. The two points under "For the chain
session" also go into `autobuild/FINDINGS.md` (ids `TSCH2-07b-<n>`).
