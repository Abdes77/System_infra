STATUS: DONE

# TSETS09: independent review of the whole TSET track (isolation and permissions)

I read the brief, design part 37 (M6, M9, sections 3 and 5), SPEC Q37.121 to Q37.125, `git diff origin/main...HEAD --stat` and the files named in points 1 to 6. I also read TSETS08's diff (the resolver repair and the isolation file). I formed my findings before reading any report.

## Spot-checks of TSETS08's attack cases (`packages/server/test/isolation/settings-module.test.ts`)

For each case I removed its guard, ran the case with `-t`, saw the result, then restored the guard (store, resolver and test DB compared against the saved copies).

- **Case 1** (A's set and reset never touch B's row). Two layers guard it, and either one alone keeps the case passing:
  1. the row-level security of `select tenant_fn.protect('tenant.module_settings')` (3790);
  2. the `where tenant_id = $1::uuid` of `readTenantValues` in `store.ts`.

  Results:
  - Filter removed, security on: the case passes.
  - Security off (`no force` and `disable row level security` as migrator), filter kept: the case passes.
  - Both removed: the case fails with `expected { key: 'reply.greeting', … } to match object { value, source }`.

  This is defence in depth, not a weak case: it asserts what its title says. `packages/db/test/tenant-tables.test.ts` separately requires the security on every tenant table.
- **Case 2** (a tenant cannot write a preset). The guard is that `erp_client` has no privilege on `platform.module_setting_presets`, behind its lack of `usage` on schema `platform`.
  - Table verbs granted alone: the case passes, because the schema still refuses.
  - `usage on schema platform` plus the table verbs granted: the case fails with `select * from platform.module_setting_presets limit 1: expected null to be '42501'`.
  - Both grants revoked again; I checked that `has_schema_privilege` and `has_table_privilege` are false.
- **Case 4** (a setting that is not `tenantEditable`):
  - Removing `if (!declaration.tenantEditable) throw new SettingNotEditableError();` (`store.ts`, `editableDeclaration`) fails it with `plan.quota: expected 200 to be 403`.
  - Removing the condition of `tenantLayer` in `resolver.ts` (`if (declaration !== undefined && !declaration.tenantEditable && row.cleared !== true)`) fails it with `expected { key: 'plan.style', … } to match object { value: 'plain', source: 'default' }`.
- **Case 10** (the per-request reader never crosses tenants). Removing `if (held.db !== ctx.db) { throw … }` in `moduleSettingsFor` (`resolver.ts`) fails it with `expected [ 'b-note-…', 'refused' ] to include 'a-note-…'`.

No case passed while its guard was gone, so no case had to be made stricter.

## The six points

1. **Storage.**
   - `tenant.module_settings` has primary key `(tenant_id, module, key)` and is protected by `tenant_fn.protect` (forced security and the `tenant_isolation` policy).
   - It has checks on module, key, version and the tombstone, and a 32,768-byte backstop. Its `client-role.extras.json` line is present.
   - `platform.module_setting_presets` carries no grant for `erp_client`, and the client has no `usage` on `platform`. `tenant_overrides.setting_preset` is reachable only through `module_setting_preset_name`.
   - Both functions are `security definer`, `stable`, have `set search_path = pg_catalog, platform, pg_temp`, use schema-qualified names, are revoked from public and granted to `erp_client` and `erp_admin` only.
   - The functions take a tenant id or preset name from the server. This matches `tenant_runtime` and the CF-8 entry in THREAT_MODEL.
   - `platform-api.ts` passes parameters only, never text built from input.
   - Found: nothing.
2. **Data path.**
   - The store and reader use only the `TenantDb` they are handed (`tx.tenantId` in every query, plus row-level security). Set and reset go through one `commitChange` with audit and event.
   - The request reader is cached in a WeakMap per context object and is bound to its `db` (case 10). The preset rows and the tenant's rows live only as long as the reader.
   - Every stored row is validated again on read. `value()` and `resolve()` return only validated values. A row of a setting that is not `tenantEditable` is skipped with an issue.
   - The view's `tenant.value` returns the tenant's own stored row even when it is invalid, marked `valid: false`. The contract (TSETS05) documents this deliberately, so it can be fixed or reset. It is never another tenant's row, and never a row that `tenantLayer` skipped.
   - Found: F-29 (below). A text value containing half a surrogate pair passed validation, the database refused it, and the caller got a 500.
3. **Tenant API.**
   - All three procedures declare `feature: 'settings.module'`, `scope: 'tenant'`, `grant: 'customize'`, with effect `read` for get and `change` for set and reset (402 in the read-only stage, case 13).
   - Only `tenantEditable` settings can be written. The store refuses with FORBIDDEN.
   - The tenant comes only from `tenantContext(context)`. Extra input fields such as `preset` and `settingPreset` are stripped (cases 2 and 3).
   - The name patterns and the 16,384-byte refinement apply before the handler runs.
   - Found: F-29 (its tenant side).
4. **Staff API.**
   - `list` needs `tenants.read`; `set`, `remove` and `assign` need `plans.write`. The gate test lists all four.
   - `set` validates against the declaration and its `preset` scope, and checks that a plan exists.
   - `assign` checks the UUID and the tenant, refuses plan presets, and writes one `tenant_overrides` row by `tenant_id`.
   - Every write records its staff audit row in the same transaction, and the value of `set` is redacted (`REDACTED_INPUT`).
   - The staff code lives only in `server-admin` and `api-contract-admin`; `pnpm check` (markers) passes inside `pnpm verify`.
   - Found: F-30. `remove` and a `list` cursor passed a NUL character to PostgreSQL, and the caller got a 500. F-29's staff side: `set` with half a surrogate pair also gave a 500.
5. **Values in the open.**
   - The audit detail of a sensitive setting is `{ module, key, version, changed: true }`. The outbox payload is `{ module, key, version }`.
   - The reader's warning line carries the tenant, module, key, layer, reason and codes, never a value.
   - Validation issues carry a path and a code only. Paths come from declared property names and indexes; unknown keys are reported as `unrecognized_keys` with path `[]`.
   - The error classes carry fixed text. The staff audit redacts the value. Sentry gets only the error message.
   - Before F-29 was repaired, the PostgreSQL error's `where` quoted the start of the value. It reached no log line or answer by default, but the repair removes the path altogether. Case 14 asserts that no answer and no log line holds the value.
   - Found: nothing beyond F-29.
6. **The pure package (`packages/settings-registry/src/**`).**
   - Layers and declarations are looked up through Maps. Results are built only from declared keys, which follow `KEY_PATTERN`; `__proto__` cannot be a key, and `constructor` lands as an own member.
   - Objects are `z.strictObject`. I probed it: own `__proto__` and `constructor` members, as `JSON.parse` makes them, are refused with `unrecognized_keys`, and nothing is polluted. I pinned this with a new unit test.
   - `validateSetting` measures size (canonical JSON, inside a try, so a cycle or deep nesting is `invalid_type`) before the schema runs. The contract checks the size again before the handler.
   - Found: F-29's root cause in `f.text`. It refused U+0000 but not half a surrogate pair.

## Repairs (each test fails without its repair)

- **F-29 (low).**
  - Repair: in `packages/settings-registry/src/fields.ts`, `f.text` now also refuses half a surrogate pair (`HALF_PAIR`), with the existing token `unsavable_character`.
  - Test: new case `TSET attack 14 (F-29)` in `packages/server/test/isolation/settings-module.test.ts`. Tenant `set` and staff `staff.settingPresets.set` must answer 422 VALIDATION `[{ path: 'value', code: 'custom' }]`. Nothing is written, and no value appears in an answer or a log line.
  - With the repair reverted, the case fails: `reply.greeting {"code":"INTERNAL_SERVER_ERROR","status":500,…}: expected 500 to be 422`.
  - I also added a unit test in `packages/settings-registry/test/fields.test.ts`: lone halves are refused, and a whole pair is kept.
- **F-30 (low, staff-only).**
  - Repair: in `packages/server-admin/src/procedures/setting-presets.ts`, `remove` checks the module and key against `MODULE_PATTERN` and `KEY_PATTERN` (422 `invalid_module` or `invalid_key`). `readCursor` requires the same patterns, otherwise `invalid_cursor`.
  - Test: a new `F-30: …` test in `packages/server-admin/test/settings-presets/setting-presets.test.ts`.
  - With the original handler in place, it fails: `{"module":"a\u0000b","key":"reply.limit"}: expected 500 to be 422`.
- **Findings files.** Both findings are recorded in `docs/security/findings.json` and `findings.lock.json` with `"step": "TSETS09"` and a `closedBy` file that names the id. I then ran `node tools/checks/findings.mjs --report --write`, which rewrote the Security line and added the two rows to `docs/BUILD_REPORT.md`.
- **No new finding is left open.** Nothing medium or higher was found, so `docs/HUMAN_TODO.md` is unchanged.

## Done when

- `pnpm verify` exits 0: `verify: pnpm test ok in 803.4 s` / `verify: ok in 803.6 s` / exit 0. The first run failed on the formatting of my new test; I fixed it with `biome format` and the second run passed.
- `node tools/checks/findings.mjs --closed TSETS09`: `findings ok: every finding of TSETS09 is closed by its test`, rc 0.
- `node tools/checks/findings.mjs --schema`: `findings ok: … agree`, rc 0.
- `node tools/checks/findings.mjs --report`: `findings ok: docs/BUILD_REPORT.md tells what docs/security/findings.json says`, rc 0.
- `pnpm test packages/server/test/isolation/settings-module.test.ts packages/server/test/settings-module packages/server-admin/test/settings-presets`: `Test Files 6 passed (6)`, `Tests 60 passed (60)`.
- K1 was not run and no `pnpm kpi:*` was run, as the brief says.
- `autobuild/FABLE_OWED.md` has the two rows for TSETS08 and TSETS09, in the format the brief gives.

## Deviations

- The brief asks me to name the line that guards each spot-checked case. Cases 1 and 2 are each guarded by two layers, so removing one line alone does not fail them. I removed both layers and reported both.
- The database mutations were made on the test database only and were reverted afterwards (`relrowsecurity` and `relforcerowsecurity` are both true again; the `erp_client` grants are revoked again).
- The `THIRD_PARTY.md` row of `packages/settings-registry/src/fields.ts` was not changed: the file is outside this step's Owns, and the half-pair refusal is our own addition next to the existing NUL refusal.
- I added two `docs/DECISIONS.md` lines: the token reused for F-29, and why `remove` checks patterns rather than the registry.

## Skipped

- None. No live check applies.

## For the chain session

- `docs/THREAT_MODEL.md` has no boundary row of its own for module settings (track TSET). Only the CF-8 row mentions the two `platform_api` functions. F-29 and F-30 use the free-text boundary "Module settings: tenant values and staff presets (part 37, TSET)". A row that cites `packages/server/test/isolation/settings-module.test.ts` would help; THREAT_MODEL is outside this step's Owns.
- F-29 and F-30 take the next free ids after F-28 on this branch and on `origin/main`. Another track adding F-29 at the same time would collide at merge and would need renumbering.
- `pnpm lint` reports 86 warnings in other tracks' files (for example `packages/print/src/walk.ts` `noExplicitAny`, `packages/server/src/inbox/email/compose.ts` `noNonNullAssertion`). They are not errors, and I did not touch them.
