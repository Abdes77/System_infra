# TSETS05 review (independent; I formed my findings before reading the builder's report)

## Findings

I found no correctness or security defect in the step.

1. **Minor, test gap: the contract keeps copies of the registry's bounds.** `@erp/api-contract` may not import `@erp/settings-registry`, so `SETTINGS_MODULE_PATTERN`, `SETTINGS_KEY_PATTERN` and `SETTINGS_VALUE_MAX_BYTES` in `packages/api-contract/src/contract/settings.ts` are copies of `MODULE_PATTERN`, `KEY_PATTERN` and `MAX_VALUE_BYTES`. No test kept the copies in step with the originals. If the registry's patterns drifted, valid modules would get `400` with no failing test.
   - Change: I added the test "the bounds of the contract and of the registry" to `packages/server/test/procedures/settings-module.test.ts`. It runs the `set` input schema of the contract against the registry's patterns, at the length limits and on malformed names, and against the 16,384-byte value limit at its boundary. This follows the precedent in `comments.test.ts`.
2. **Minor, test gap: `reset` of a non-editable setting.** The test checked only the `403` status. It did not check that the answer is a plain `FORBIDDEN` with no data, which the brief requires.
   - Change: I added two assertions (`code` is `FORBIDDEN`, `data` is undefined) to the existing "refuses a setting a tenant may not change" test.

## What I checked (no change needed)

- **Procedure metadata:** each of the three procedures names `feature: 'settings.module'`, `scope: 'tenant'` and `grant: 'customize'`. `get` has `effect: 'read'`; `set` and `reset` have `'change'`. The feature key is appended last in `FEATURES` with the brief's description, and test plans leave it off, as for the other later keys.
- **Tenant comes from the request:** the handlers use only `tenantContext(context)`, i.e. `t.db`, `t.actor` and the per-request reader `moduleSettingsFor(t)`. The input has no tenant or id field. The reader takes its tenant from `db.tenantId`, and its preset name from `platform_api` with that id.
- **Non-editable settings:** the store's `editableDeclaration` refuses `set` and `reset` before validation and before any write, so `FORBIDDEN` comes first and echoes no value. Tested for both `set` and `reset`.
- **Errors:**
  - `SettingNotFoundError` maps to `NOT_FOUND`, for both an unknown module (the reader on `get`) and an unknown key.
  - `SettingNotEditableError` maps to a plain `FORBIDDEN`.
  - `ValidationError` maps to `VALIDATION` with `{ path: 'value.<path>', code }` issues and no values.
  - `SettingConflictError` maps to `CONFLICT` with `{ reason: 'version' }`.
  - Anything else is rethrown.
  - Out-of-range versions are bounded in the contract and refused again by the store.
- **No leaked values:**
  - `issues` carries the layer, key, reason and codes only.
  - The reader's `console.warn` logs no value.
  - Audit and event rows of a `sensitive` setting hold no value; tested.
  - `get` answers only the module the caller named. A sensitive value is shown to the administrator in `get`, which matches `define.ts` ("Audit and logs say 'changed', never the value").
  - The field description is JSON only (`fields.ts`), so the output schema `jsonObjectSchema` holds.
- **Isolation and stage:**
  - `isolation-inputs/settings.ts` covers all three procedures. Its calls run in either order: `reset` of a missing row writes nothing, and the first `set` names `null`.
  - The world grants every feature key, and the fingerprint covers `tenant.module_settings`.
  - `matrix.test.ts` lists `get` as a read; `set` and `reset` are therefore `change`, and are refused in `restricted`.
- **Docs and wiring:**
  - The ARCHITECTURE section 10 row is in its sorted position, and `contract.test.ts` passes.
  - Edits outside Owns (the test plans in `testing.ts` and `billing/support.ts`, the feature list in `contract.test.ts`, and the read list in `matrix.test.ts`) are the minimal wiring and are recorded in DECISIONS.
- **Reuse and copying:** the handler reuses TSETS04's store and reader instead of porting `service.ts`, with a DECISIONS "reuse existing" line. No code was copied, so no `THIRD_PARTY.md` row is needed. There is no duplicate implementation and no screen.
- **Frozen contract files:** none changed (`packages/*/test/contract/**` and `docs/contracts/**` are untouched).
- **Other files I changed:** as the brief instructs, I appended the TSETS05 row to `autobuild/FABLE_OWED.md`.

## Commands run

- `pnpm test packages/server/test/procedures/settings-module.test.ts packages/api-contract/test/contract.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts`: before my change, 4 files and 555 tests passed. After it, `settings-module.test.ts` passed 11 of 11.
- `pnpm verify`: `verify: ok in 750.1 s`, exit 0, after my changes.
- I did not run `pnpm kpi:k1 --gate`, as the brief says (the gate runs it).
