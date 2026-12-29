# TWS5S09 · A tenant restore never widens who may know a fact

## Outcome

A tenant restore puts `knowledge_items` and `module_settings` back as they were. An administrator who marked a fact internal, or set `ai.sends` to
`off`, after the restore point would silently lose that: the fact would go into public texts again, the facts to a model again.
`docs/HOWTO.md` ("Add a tenant table") says that a restore must never weaken a privacy setting; both stand in tables of kind `restore`,
so a replay hook repairs them inside the swap: of what was in force before and what the snapshot holds, the stricter stays.

1. **The repair** `keepStricterAfterRestore(tx: TenantWriteTx, at: Date)`, new `packages/server/src/knowledge/restore.ts` (all SQL on the facts and the setting stays in that folder), exported from
   `packages/server/src/index.ts`. **The hook** `knowledge.audience`, new `packages/server-admin/src/restore/knowledge-replay.ts`: it only registers with `registerRestoreReplay` and calls the
   function with the swap's transaction and `ctx.at`. `restore/engine.ts` loads it with `import './knowledge-replay.ts'`: the staff worker reaches the engine through
   `jobs/tenant-restore.ts`, the command line through `tools/tenant-restore/cli.ts`, which imports `engine.ts` directly and never the package's index. Not in
   `packages/server-admin/src/index.ts` (the command would run without it, and TKNW2 edits that file). It runs after the rows are loaded, for the swap's tenant only:
   - **Facts.** From the audit log (`AUDIT_LOG_SOURCE`; kind `keep`, never rewound), entries after `ctx.at` with `object_kind = 'knowledge_item'` whose detail has the key
     `audience`: the last one per fact. `internal` there and `public` in the restored row: the row becomes `internal`, `version + 1`, `updated_at` now.
     Internal in the snapshot stays internal, also when it was made public since: only the stricter side is certain.
   - **Setting.** The last entry after `ctx.at` with `object_kind = 'module_setting'`, `object_id = 'knowledge.ai.sends'` (`settings.module.set`: `detail.after`; `settings.module.reset`: the default):
     the value in force before the swap; without an entry the restored one was in force. Order: `off`, `public`, `all`. When it is stricter than the restored value, it is written with
     the version one above both. The snapshot may have no row of the setting (it was first set after the point): then the row is inserted.
   - No text of a fact is read or logged. Rows that do not exist after the restore are left out. A second run in the same swap changes nothing.
2. A snapshot from before migration 4540 has no column `audience`: the swap inserts by the snapshot's columns, so such facts come back with the default `public`; the hook
   then applies. Prove it with a staged row without the column.
3. Three existing assertions name the registered hooks. They get exactly these values, nothing else in those files changes but the comments beside them (the titles stay):
   - `packages/server-admin/test/restore/imports.test.ts` line 158: `expect(restoreReplays().map((h) => h.name)).toEqual(['knowledge.audience']);`
   - the same file, line 198: `expect(detail?.replays).toEqual(['config.republish', IMPORTS_STOP, 'knowledge.audience']);`
   - `swap.test.ts` line 925: `expect(detail.replays).toEqual(['config.republish', 'records.imports.stop', 'knowledge.audience']);`
   KR2 of `swap.test.ts` (restored tables equal the snapshot row by row) passes unchanged: its tenant has no such entries.

## Read

- `autobuild/steps/TWS5-common.md`
- `packages/server-admin/src/restore/replay.ts` lines 1 to 160; `swap.ts` lines 1 to 45, 85 to 135 and 330 to 372; `packages/server-admin/src/restore/engine.ts` lines 1 to 65 (imports), `tools/tenant-restore/cli.ts` lines 24 to 55
- `packages/server-admin/test/restore/{swap-support,support}.ts` and `swap.test.ts` lines 480 to 600; `packages/db/src/logs.ts` lines 60 to 100
- `packages/server/src/knowledge/{items,settings}.ts`; `packages/server/src/settings-module/store.ts` (the audit details)

## Owns

- the two new files, one import in `engine.ts`, one export in `packages/server/src/index.ts`, the three assertions of item 3, a case in `tools/tenant-restore/test/cli.test.ts`, new test `packages/server-admin/test/restore/knowledge-replay.test.ts`; a line in `docs/HOWTO.md` "Add a tenant table" naming the hook as an example

## Do not change

- The swap's order and its built-in steps; `REPLAY_REQUIRED` (it names tables a run is refused without; the case that holds its value stays); the kinds in `TENANT_TABLES`; every frozen file.

## Interfaces

- Consumes the audit detail `audience` of TWS5S02 and the setting of TWS5S04.

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm test packages/server-admin/test/restore tools/tenant-restore/test` passes with cases: marked internal after the point → internal; internal in the snapshot, public since → internal; no entry → as in the snapshot; `off` set after the point → `off`, also when the snapshot has no row of the setting; `all` in the snapshot, `public` since → `public`; `all` since, `public` in the snapshot → `public`; a reset; the other tenant's rows untouched; a row staged without the column
- two cases on who has the hook: a process that loads only what `cli.ts` imports, and one that loads the staff jobs, each find `knowledge.audience` in `restoreReplays()` exactly once

## For the reviewer

The change writes tenant rows as the admin role inside another feature's transaction: check that every statement is bound to the swap's tenant and that a
throw here rolls the swap back and nothing worse.

## Out of scope

- Other settings and tables with the same question: name those you notice in the report under `For the chain session:`.
