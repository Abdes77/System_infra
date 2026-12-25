# TADMS05e · Export, deletion, documents: review

One medium problem and three low ones found and repaired. No frozen file (`packages/*/test/contract/**`, `docs/contracts/**`) was
changed by the step or by this review. No full `pnpm verify` was run (lane 3); the full run after the join covers these changes.

Changed: `packages/server-admin/src/lifecycle/delete.ts`, `packages/server-admin/test/export-delete/ads-lifecycle.test.ts`, `packages/server-admin/test/tenant-access/logged.test.ts`, `docs/RUNBOOK.md`

Changed after the full run: none (there was no full run yet)

## Found and changed

1. **Medium, new with this step: the deletion could run under an export.** Before this step a deletion was only put back to `queued`
   in the phase `check`, which also waits for a running export. The second look at the money puts an automatic deletion back to
   `queued` in the phase `objects` too, for a day at a time. While it is `queued` staff may start an export, and `objects` did not
   ask for one: it removed the export files and the rows while the export still ran, so the export could end with half a tenant, or
   leave a file of a tenant that is gone. `objects` now waits a minute for a running export, as `check` does, before it looks at
   the money. New test: `an export that staff start while the deletion waits before the first removal is waited for`; without the
   repair it fails (`done` where `queued` is expected).
2. **Low: the reason of the new entry in `logged.test.ts` was not true for a deletion that stops.** It said that the log goes with
   the tenant and that `platform.staff_audit` keeps the record. A deletion refused with `ads_money` leaves the tenant, and a refused
   request writes no row in `staff_audit`. The reason now names what does keep it: `platform.tenant_operations` (who, when, code).
3. **Low: the runbook did not say how staff see an automatic deletion that waits for ever.** The only alert is `deletion_due`
   (info, not mailed), whose text says that the tenant goes the next day, and that day moves on. The runbook now says what a moving
   day means and where the reason stands; the phases `check` and `objects` name the money and the export.
4. **Low: no test showed that staff are told while it waits.** The test of the six looks now evaluates the rule `deletion_due`
   after each look.

## The four questions

(a) `logged.test.ts`: justified, and not a loosened check. It follows the rule of the others: one file, one exact expression, a
reason, and the guard demands exactly one use of each entry, so a second line like it is reported. The query answers yes or no, no
row leaves the function, and an automatic deletion has no staff member to log. `staffTenantDb` cannot be used there: it refuses
while the deletion runs. As with every entry, the guard sees the line that opens the database, not the query behind it.

(b) Can a deletion still pass money? Not through the two looks, but in two narrow places, both low, neither repaired:
- A deposit written after the look in `objects`, while the files are removed, is purged; no lock is held. Nothing writes a deposit
  yet. A deletion killed inside `objects` asks again when it goes on.
- A deletion that had reached `purge` before this code runs to its end. One in `check`, `retain` or `objects` is stopped.

`force` does not exist yet (TADMS23b). In production only the runner calls `deleteTenant`; the others are tests,
`tools/db/prune-test-tenants.mjs` and `tools/rehearse/restore.mjs`. `deleteTenant` itself does not ask, and says so in the architecture.

(c) A deletion that waits holds up nobody: it gives its lease back, is not due for a day, and costs one short slice of one tick a day.
It is no attempt, so it never ends as failed. It can wait for ever, as the brief wants until TADMS23b; see 3 for what staff see.

(d) The second look is right and needed; its one fault is number 1. After a wait of days there the other parts hold: audit rows
written meanwhile go to the `-tail` files, `RETAINED_ON_DELETION` is empty, a restore is refused while the deletion is `queued`,
Stripe is asked again in `deleteTenant`, and a tenant that was reopened, or closed again, ends it `cancelled`.

A second way for the note to leave: none today. The tenant's audit log is exported and kept, so the steps that write a note
(TADMS22, TADMS26) must not put its text into the detail of their audit row or event.

## Not repaired

- One finding (older than this track, in `main`): tenant export, low.
- The time limit finding (older than this track): the test "archives the record table of the tenant’s layout only" went over its 5 s twice in my runs
  beside other work. Alone: 2.1 to 2.4 s with this step, 2.2 to 2.6 s with the code from before it, so the step did not slow it.

## Faults planted

Eleven, one at a time, each caught, all taken out (both files compared with the copy from before): no export check in `objects`; no
look at the money in `objects`; none in `check`; `tenants.closed_at` left out; only balances above 0 stop; every `failed` deposit
passes; an automatic deletion fails; one by staff waits; `waitsFor` never cleared; the note's entry removed; `lockTenant` removed (the
race tests of `export-delete/` fail with deadlocks, so they do prove the one lock).

Ran:
- `tadm-checks.mjs tests` over the four paths of the brief: 11 files, 123 tests, exit 0
- `pnpm test packages/server-admin` beside `phases.sh`: 2138 passed, 8 skipped, 1 failed: the time limit named under "Not repaired"; that file alone: 22 of 22, three times
- `autobuild/steps/phases.sh` (typecheck, lint, check): exit 0 each
- `tadm-checks.mjs` `needs tadh`, `apart`, `contract`, `scope TADMS05e`, `report TADMS05e 'Rule 14:' 'Provides:'`: ok
- `lifecycle/alert-rules.test.ts`, `tenant-access/`, `packages/db/test/ads-managed-tables.test.ts`: green
- `lifecycle/delete-all.slow.test.ts` with `ERP_SLOW_TESTS=1`: exit 0; not run: `export-full.slow`, `stack.slow` (its two failing cases are in the builder's findings)

Read:
- the brief, the builder's report, contract section 3, the whole diff
- `lifecycle/{delete,export,operations,tick,auto,alert-rules}.ts`, `procedures/{delete,export}.ts`, `audit.ts`, `fleet/ads-task-rules.ts`
- migrations 4120, 4121 and 4126 (the parts used here), Q41.1202, Q41.1253, the lines of TADMS23b on the deletion
- every caller of `deleteTenant`, `createDeleteRunner`, `tableShape`, `purgeTenantBatch` and `purge_tenant`
