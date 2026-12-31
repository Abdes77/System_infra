# TS9BS12 · Stored totals end with their records

## Outcome

Members and stored rows are copies of record data. This step makes sure, and proves, that they never outlive or contradict it:
after a restore of the tenant, a deleted tenant, a deleted or erased record and a removed field or type, no stored total shows what is gone.

## Read

- autobuild/steps/TS9B-common.md (all of it; section 2 items 9 and 10)
- packages/server-admin/src/restore/swap.ts (whole), replay.ts (`BUILT_IN_REPLAYS`), packages/db/src/tenant-tables.ts
- packages/server-admin/test/restore/swap.test.ts, swap-support.ts, other-tenants.test.ts (how a swap is run in tests), imports.test.ts (a built-in replay step)
- packages/server-admin/src/procedures/export.ts (`TRANSIENT_TABLES`), delete.ts; packages/db/migrations/tenant/0090_functions_search_path_pg_temp.sql (`purge_tenant` reads the table list)
- `grep -n "^\*\*T12I\|2.33" docs/design/part-12.md` and the section around it (the coming erasure of one record: it changes values in place through a narrow function)
- packages/records/src/store/rollup/sync.ts (`rebuildRollups`), maintain.ts

## Owns

- packages/server-admin/src/restore/swap.ts, replay.ts (one built-in step), packages/server-admin/test/totals-lifecycle.test.ts
- the lists of built-in steps in the restore tests, if a test names them

## Do not change

- the other steps of the swap and their order, packages/db/src, contract tests

## Interfaces

- Built-in replay step `records.totals.rebuild`, inside the swap's transaction, after the rows were replaced and the configuration republished, before the registered hooks: take `lockTotals(tx, 'wait')`, then `rebuildRollups` for every `building` and `live` rollup of the tenant with reason `restore`. From that commit on every answer is live
  until the new rollups are built from the restored records; the old members are purged by `totals.sync` or, without the key, by `totals.check`. The step's name joins `BUILT_IN_REPLAYS` and the audit detail says how many were marked.
- A batch of the upkeep job that runs at the same moment either commits before the mark (and its rollup is replaced) or waits for the lock and then finds the rollup disabled. It must not leave a row of the new rollup computed from records of before the swap: the new rollup exists only after the swap.
- Look for other ways record rows change without a change-log row (`grep -rn "records_v2" packages/db/src packages/server-admin/src tools/db`; the split and its revert keep versions and values). Whatever can change a value or remove a row must end in `rebuildRollups` or be listed in the report with the reason why it is safe.
- Nothing on this branch deletes a single record for good, holds it for a legal case, or removes it by age: a delete keeps the row (`deleted_at`). The erasure of part 12 (track T12I) is not built. Its hook is ready with this step: `rebuildRollups(tx, ids, 'erasure')`; one line in `docs/DECISIONS.md` tells track T12I to call it for the
  rollups of the erased record's type in the same change, because its redaction writes no change-log row.

## Tests: `totals-lifecycle.test.ts`, names with these tags

- `restore-rebuilds:` records changed after the snapshot, a real swap as the restore tests run it: each rollup is replaced, `totals.sync` builds the new one, and stored equals live over the restored records
- `restore-never-stale:` right after the swap, before any job: the answer is live (no `computedAt`) and equals the restored records; also with the change log showing nothing pending
- `restore-loop-race:` an upkeep change waits on the lock during the swap; afterwards nothing of the undone time is in an active rollup
- `tenant-deleted:` after `purge_tenant` no row of the three tables is left for the tenant, and another tenant's stay
- `export-without:` the tenant's export archive holds no members and no stored rows
- `record-deleted:` a soft-deleted record: after the next pass no member, and its values stand in no stored row (a unique marker text as a dimension)
- `record-erased:` a value changed in place without version or change-log row, as the coming redaction does, followed by `rebuildRollups(..., 'erasure')`: after the next runs the marker is in none of the tables
- `type-removed:` a publish without the type, or without a field of the rollup: no answer uses it, no replacement is made, its data is purged

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s12` passes
- `pnpm test packages/server-admin/test/restore packages/server-admin/test/export-delete packages/db/test/tenant-tables.test.ts` passes
- `node --test` or `pnpm test tools/rehearse` passes where it names the restore tables
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`, and the list of the ways found with their reasons

## Out of scope

- Building the erasure or a retention rule.
