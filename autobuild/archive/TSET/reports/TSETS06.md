STATUS: DONE

# TSETS06 · Staff presets: `staff.settingPresets.list`, `.set`, `.remove`, `.assign`

## Done when

- `pnpm verify` exits 0
  - Ran `pnpm verify` in the background. Output ends with: `Test Files 900 passed | 17 skipped (917)`, `Tests 32684 passed | 30 skipped`, `verify: pnpm test ok in 774.0 s`, `verify: ok in 774.2 s`, exit 0.
- `pnpm test packages/server-admin/test/settings-presets` passes
  - `Test Files 1 passed (1)`, `Tests 15 passed (15)`. Covers: set (tidied value, `updatedBy` = staff id, a second set replaces the value); list (paging with limit 2 over 3 rows gives 2 pages in module/key order; preset required (400); bad name `invalid_preset`; limit 0 and 201 refused; bad cursor `invalid_cursor`); remove (`removed` true, then false); assign and clear. Refusals: `invalid_preset`, `unknown_setting` (unknown module and unknown key), `scope_not_allowed`, value problems with paths `value` / `value.open` / `value.close`, `unknown_plan`, and a check that nothing refused was stored. Assign refusals: unknown tenant 404, bad name and `plan:` name 422 (`invalid_preset`, `plan_preset_not_assignable`), bad id 422, with the tenant's row left unchanged. Support may `list` and gets 403 on the three writes. One audit row each for set/remove/assign, none for list. No row holds the secret value; the input of `set` is `{ preset, module, key, value: "[redacted]" }`. A unit test of `summarizeInput` redaction is included. TSETS04's reader (`createModuleSettingsReader`) resolves the `plan:<key>` value for a tenant on that plan (default 10, then 42). An assigned named preset wins (77) while another tenant on the same plan still reads 42. Clearing the assignment returns the first tenant to 42.
- `pnpm test packages/server-admin/test/staff-roles packages/server-admin/test/coverage.test.ts packages/server/test/settings-module` passes
  - Ran together with `packages/server-admin/test/boundary` and `packages/api-contract-admin`: `Test Files 14 passed (14)`, `Tests 355 passed (355)`. The staff matrix and coverage walk the contract and pick up the four procedures on their own: `list` is under `tenants.read`, which support holds; the writes are under `plans.write`, which it does not.

## What was built

- Contract: `settingPresets` added to the `staff` object in `packages/api-contract-admin/src/contract.ts`. `list` uses `tenants.read`; `set`, `remove` and `assign` use `plans.write`. The exported `settingPresetRowSchema` is in contract.ts only, not re-exported from index.ts, which this step does not own.
- Handlers: `packages/server-admin/src/procedures/setting-presets.ts`, wired in `procedures/index.ts`. Writes go through `authDb('admin')`, each in a transaction with `context.audit.record(tx)`. The audit target is `preset:<name>` for set/remove and `tenant:<id>` for assign.
- Audit (`packages/server-admin/src/audit.ts`):
  - `staff.settingPresets.list` added to `READ_ONLY_PROCEDURES`.
  - `REDACTED_INPUT` added, with `'staff.settingPresets.set': ['value']`.
  - `summarizeInput(input, procedure?)` now replaces those fields with `"[redacted]"`, and the audit scope passes the procedure in.
- `@erp/settings-registry` added to `packages/server-admin/package.json`; `pnpm-lock.yaml` updated.
- `docs/DECISIONS.md`: the required reuse line, plus one line on the assign and cursor choices.

## Deviations

- Two tests outside "Owns" list every staff procedure by name, and each says a new procedure must be added to it. I added the four procedures to both; nothing was loosened:
  - `packages/server-admin/test/gate/gate.test.ts`: the list of procedures that have a handler.
  - `packages/server-admin/test/overrides/no-record-data.test.ts`: the per-procedure inputs of the sentinel walk.
- Jsonb values are written as `$4::text::jsonb`. The shared pool encodes a text parameter again, as `templates.ts` notes, and a plain `$4::jsonb` stored double-encoded values.
- Status codes: a refusal raised by the handler (`VALIDATION`) answers 422. An input that fails the contract schema (missing preset, limit out of range) answers 400.

## Skipped

- None. No live check is involved.

## Rule 14/15 search

No search was made: this step is platform-specific staff code (permissions, audit, presets). Following the brief, I reused the `overrides.ts` pattern instead of porting the source's `server/presets.ts`.

## UI deferred (for `autobuild/UI_DEFERRED.md`)

- TSET | TSETS06 | Staff screen for setting presets: pick a preset (the `presets` list), page through its rows, edit one value against its declaration, remove a value, and assign or clear a named preset on a tenant's plan tab. Calls `staff.settingPresets.list`, `.set`, `.remove` and `.assign`. TSETS07 records this screen.
