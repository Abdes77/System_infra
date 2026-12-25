STATUS: DONE

# TS9BS02 · Which definitions stored totals may have

A computed field can no longer be part of stored totals, a definition that failed on bad data is not planned again, and a
recalculation switches off the rollups that name a field it changed.

The first gate of this step was refused for a reason outside the step (per the orchestrator: it took its own commit of
notes, 73ee6e731, for a change of this step, and removed the report). The code is unchanged since the green full verify.

## What later steps use

- `@erp/records/rollup-plan`: `mayBeStored(type, ref): boolean`, `storedTypeIn(type): TypeOfField`,
  `definitionAllowed(def: RollupDefinition, type: RecordTypeDef): boolean`.
- `packages/records/src/store/rollup/switch-off.ts`: `switchOffRollupsOf(tx, typeId, fieldIds): Promise<number>`.
- **TS9BS03:** `setRollupState(..., 'live')` must move a `building` rollup only. `switchOffRollupsOf` takes no advisory lock,
  so a rollup can become `disabled` between the upkeep's re-read and its own state change (line in `docs/DECISIONS.md`).

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s02`: `ts9b-checks cases s02: ok` (tags `computed-refused:`, `plan-failed:`,
  `computed-toggle:`, `computed-other:`). With `legacy` added: ok too.
- `pnpm test packages/records/test/rollup packages/records/test/store packages/server/test/totals
  packages/server/test/background/records-formula-recalc.test.ts`: 19 files passed, 694 tests passed.
- Browser bundle: `packages/records/test/rollup/browser-bundle.test.ts` passed (3 tests), in that run and in the full verify.
- Full `pnpm verify`: the second run ended `verify: ok in 1682.4 s`, exit 0 (1,525 test files, 57,629 tests passed, 48
  skipped; no test of this step is skipped).
  The first run had three failed files that this change does not touch (`packages/db/test/snapshot.test.ts`,
  `tools/db/prune-test-tenants.test.ts`, `packages/server-admin/test/plans/billing-policies.test.ts`). Each passed alone;
  they are findings TS9B-02-1 to TS9B-02-3 in `autobuild/FINDINGS.md`.

Verify: exit 0

Reused:
- `fieldTypeIn`, `toConstraints`, `constrainedFields`, `definitionAdvice`, `defHash`, `matchRollup`; `SYSTEM_FIELDS`.
- In tests: `sampleSchema`, `createTestTenant`, `purgeTenant`, `commitChange`, `createRecordStore`, `writeComputed`.
- No package was searched for: the step is platform-specific.

Deviations:
- A range in a read rule on a computed field makes `scopeFieldsOf` answer `'unmappable'` (before, a range only added no
  dimension). Such a field can never be the date field, so the rule cannot be served from stored totals.
- `planRollups` now also leaves out a shape that names a field the type does not have, because `mayBeStored` is false for it.
- The extractors have no separate "scope field": their `computed-refused:` cases are the dimension, date field, measured
  field and filter field (with a set, a range and a variable). The scope field is tested in the matcher and the planner.
- `computed-toggle:` inserts its rollup rows with SQL, because `insertRollup` is built by TS9BS03. It runs on both storage
  settings and covers a measured field, a dimension and a date field.
- Known narrow window, not closed by this step: `switchOffRollupsOf` sees the rollups that exist when it runs. A rollup
  that is inserted and filled while a recalculation started before the publish is still uncommitted is not switched off.
  The daily member comparison (TS9BS04) is what would find it.

Skipped: none
