STATUS: DONE

TS9BS12 "Stored totals end with their records": the swap of a tenant restore has a third built-in step,
`records.totals.rebuild`, and `packages/server-admin/test/totals-lifecycle.test.ts` (12 tests, the eight tags) proves that
members and stored rows end with a restore, a deleted tenant, a deleted or erased record and a removed field or type.

## Done when

1. `node autobuild/steps/ts9b-checks.mjs cases s12` prints `ts9b-checks cases s12: ok`; with `legacy` too.
   The restore tests were also run against changed product code, put back after each: without the step 4 of them fail,
   without the lock 1, without the second reading (see Deviations) 1.
2. `pnpm test packages/server-admin/test/restore packages/server-admin/test/export-delete packages/db/test/tenant-tables.test.ts tools/rehearse`:
   `Test Files  26 passed (26)`, `Tests  234 passed (234)`.
3. `pnpm test tools/rehearse` alone: `Test Files  10 passed (10)`, `Tests  82 passed (82)`. No file there names the
   built-in steps. The rehearsals themselves (`tools/rehearse/tenant-restore.ts`, `restore.mjs`) were not run.
4. The full `pnpm verify`: four starts. The first stopped after 11 s at a type error in my new test, now repaired. The next two
   ran to the end with one failed test each, a different one, in files this step does not touch; the fourth is green:
   `Test Files  1513 passed | 26 skipped (1539)`, `Tests  57956 passed | 48 skipped (58004)`, `verify: ok`, `TS9B-EXIT 0`.
   After it only the counts in two lines of `autobuild/FINDINGS.md` changed.
   - Run 2: `packages/server/test/background/totals-sync.test.ts`, "a transaction with more changes than a slice holds"
     (the shared database's horizon was held back). Passes alone. Finding TS9B-12-1.
   - Run 3: `packages/records/test/rollup/store-answer.test.ts`, "stale-live:" (timed out in 5 s). Passes alone.
     Finding TS9B-12-2.
   - The new test file had ended before either of them began (65 s before the first) or began after it, so its
     transactions did not hold them up.

Verify: exit 0

## The ways a record changes without a change-log row

Searched: `records_v2` in the folders of the brief, and every `update`, `insert`, `delete` and `truncate` of a record table in
`packages/*/src`, `packages/db/migrations`, `packages/db/online`, `templates` and `tools`.

| Way | Why it is safe |
|---|---|
| Swap of a tenant restore (`tenant_fn.restore_swap`) | Ends in `rebuildRollups(..., 'restore')`: this step |
| Computed fields (`writeComputed`, also its copy to `records_v2` while `copying`) | A definition with a computed field is refused; `switchOffRollupsOf` switches off a rollup that names a changed field, in the same transaction |
| Links, automatic numbers and ordinary saves (`store/links.ts`, `numbering.ts`, `write.ts`) | Not such a way: new version and a `record.*` event, so a change-log row |
| The split of the record tables: copy, repair, flip | Copies rows with their version and values |
| Revert of a tenant with a state row `split` | The old tables get exactly the rows, versions and values of the split ones |
| Adoption of a tenant without a state row, or its revert (`ADOPT_ROWS`, `REVERT_RECORDS`) | Not covered at once: rows only the old tables held become visible without a change-log row. See "Left open" |
| `tenant_fn.purge_tenant` (tenant deletion) | Deletes the rows of all three tables (test `tenant-deleted:`) |
| Restore of a whole database | The feed epoch and the horizon: `rebuildReasonOf` gives `epoch`, and the answer is live until then |
| `tools/perf`, `tools/db/prune-test-tenants`, `putRecords` in tests | Development and test databases only |
| Erasure of one record (T12I, not built) | `rebuildRollups(tx, ids, 'erasure')` is ready and tested; the line for T12I is in `docs/DECISIONS.md` |

Reused:
- `lockTotals`, `storedRollups`, `rebuildRollups`, `TotalsBusy` (`@erp/records/rollup-maintenance`); `swap.ts` was already on
  the list of allowed importers.
- In tests: `restoreKit`, `seedRestoreTenant`, `appliedEntries`, `onTenant` (restore tests), the helpers of
  `packages/records/test/rollup/support.ts` and `store-support.ts`, `purgeTenantData`, `exportTenant`, the real jobs.
- No outside code: nothing generic to search for.

Deviations:
- The step runs before the outbox step of the swap, not only before the hooks: an upkeep change started by an event holds that
  event's row and the lock together, so a swap that held the outbox rows while waiting for the lock could deadlock with it.
- `rebuildRollups` throws `TotalsBusy` when a save has switched off every active rollup since they were read
  (`switchOffRollupsOf` takes no lock). That would have ended the restore `failed`; the step reads again instead. Tested.
- No schema is given to `rebuildRollups` in the swap: a definition the restored configuration no longer allows gets a new
  rollup that never answers, and the next `totals.sync` switches it off (`config`).
- `packages/server-admin/test/restore/swap.test.ts`, besides the list of steps: it expected every row of a `keep` table
  unchanged after the swap. For `totals_rollups` that is no longer the design, so that one table is now checked on its own: each
  definition is there exactly once, in a new `building` row, and the audit detail says how many. Other tables as before.
- `restore-loop-race:` has three tests: upkeep waits for the swap, the swap waits for upkeep, and the save above.
- Two findings of unrelated tests in `autobuild/FINDINGS.md`, as `TS9B-common.md` asks.

Skipped:
- none

## Left open

- Adoption, or the revert of a tenant not yet adopted: a tenant with stored totals would show too few records in them until
  `totals.check` finds it (it compares 2,000 records a day) or staff rebuild them (`totalsRollups.rebuild`). It needs a tenant
  without a state row whose database default is already `split`, which the online step `0250_records_split` ends; the feature
  starts off. `packages/db/src` is frozen for this step and may not import `@erp/records`. Suggested for the runbook of TS9BS19:
  finish 0250 before the feature is switched on, and rebuild a tenant's totals after a revert.
- A swap that waits for the lock longer than its transaction limit ends in `needs_command`, as any slow swap does: nothing is
  changed and `pnpm tenant:restore resume` finishes it.
- Totals computed live may still come from the 60-second totals memory after a restore, as before this step; the swap's new
  configuration version is part of its key, so a request that sees the new version does not get an older total.
