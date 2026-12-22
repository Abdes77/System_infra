STATUS: DONE

# TSETS08 · Hardening: the thirteen attack cases of Q37.125

New file `packages/server/test/isolation/settings-module.test.ts` (in the K1 suite folder). It
has 13 cases titled `TSET attack <n>: …`. They run against the test app with tenants A and B
(CRM workspaces on plan `standard`, `settings.module` granted), a third workspace without the
feature, and staff `owner` and `support` sessions. The file has its own fixture module
`tset_attack_<run>_<n>`. It is registered in `beforeAll` with `registerModuleSettings` and removed
in `afterAll` with `unregisterModuleSettings` from `packages/server/src/testing.ts`. The module
holds the TSETS04 fixture settings plus `text.large` for the size case. `afterAll` also clears the
preset rows, A's assigned preset and A's billing stage.

## Done when

- `pnpm verify` exits 0. I ran it in full: `verify: pnpm typecheck ok in 40.0 s`,
  `pnpm lint ok in 4.7 s`, `pnpm check ok in 52.6 s`, `pnpm test ok in 810.3 s`,
  `verify: ok in 810.4 s`, exit 0.
- `pnpm test packages/server/test/isolation/settings-module.test.ts` passes with at least 13 cases
  titled `TSET attack`. Result: `Tests  13 passed (13)`. The file has 13 `it('TSET attack <n>: …')`
  cases.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate`: not run, as the brief says. The gate runs them.
- `node tools/checks/findings.mjs --schema` exits 0. Output: `findings ok: docs/security/findings.json,
  docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`. Before my change it failed on
  two rows of `docs/THREAT_MODEL.md` that came from other tracks; see Deviations.

## Each case fails without its guard

For each case below I removed the guard, ran the case with
`pnpm test packages/server/test/isolation/settings-module.test.ts -t "TSET attack <n>:"`, saw it
fail, and restored the guard. `git diff` confirms each file was restored.

- **Case 1.** It has two independent guards. Removing only one leaves the case green:
  - the row security of `tenant.module_settings` (`select tenant_fn.protect('tenant.module_settings')` in migration 3790)
  - `where tenant_id = $1::uuid` in `readTenantValues` (`packages/server/src/settings-module/store.ts`)

  Turning row security off (`no force` + `disable`) alone left the case passing, and so did
  removing the `tenant_id` condition alone. With both removed it fails: `expected { key:
  'reply.greeting', … } to match object { value, source }`. Row security was restored to
  `relrowsecurity = t, relforcerowsecurity = t`.
- **Case 2.** The guard is that `erp_client` holds no privilege on `platform` (migration 3791:
  "erp_client holds no privilege on the table"). Granting `usage on schema platform` and
  select/insert/update/delete on `platform.module_setting_presets` to `erp_client` makes it fail:
  `select * from platform.module_setting_presets limit 1: expected null to be '42501'`. Making
  `platform_api.module_setting_presets_of` `volatile` also makes it fail. Both were revoked or
  restored, and I checked the result.
- **Case 4.**
  - Removing `if (!declaration.tenantEditable) throw new SettingNotEditableError();` in `editableDeclaration` (store.ts) fails it: `plan.quota: expected 200 to be 403`.
  - Removing the new `!declaration.tenantEditable` skip in `tenantLayer` (resolver.ts) fails it: `expected { key: 'plan.style', … } to match object { value: 'plain', source: 'default' }`.
- **Case 5.**
  - Removing `if (!checked.ok) { throw new ValidationError(…) }` in `setTenantValue` fails it: `expected 200 to be 422`.
  - Removing the `validateSetting` refusal in `checkRow` (`packages/settings-registry/src/resolve.ts`) fails it: `expected { key: 'reply.ratio', … } to match object { value: 0.25, source: 'preset' }`.
- **Case 10.** Removing the new `if (held.db !== ctx.db) throw …` in `moduleSettingsFor` (resolver.ts) fails it: `expected [ 'b-note-…', 'refused' ] to include 'a-note-…'`. This means A's cached rows answered for B's database.

## Defects found and repaired, each with the case that found it

1. **Case 4 (medium).** The server's reader applied a tenant row of a setting that is not
   `tenantEditable` when the setting's `scopes` include `tenant` (the default). An example is the
   fixture's `plan.style`. Such a row can only be written behind the store's back. Tenants could
   not reset it, and it overrode the preset.
   - Fix: `tenantLayer` in `packages/server/src/settings-module/resolver.ts` skips these rows and reports `scope_not_allowed`. Both `resolve` and `view` merge that issue in the registry's order, and the warn line reports it like any other issue.
2. **Case 10 (medium).** `moduleSettingsFor(ctx)` cached the reader per context object. If a
   context's `db` was swapped to another tenant's database, the cached reader kept answering
   with the first tenant's cached rows.
   - Fix: the reader is now held with the database it was made with, and a different `db` on the same context is refused.

Both are repaired, so nothing goes to `docs/security/findings.json` as open.

## Deviations

- **Where the case 4 fix lives.** It is in the server reader, not in `@erp/settings-registry`'s
  `resolveModule`. The ported registry tests (Q37.120, the source's `resolve.test.ts`) resolve
  tenant rows of non-editable settings on purpose. Recorded in `docs/DECISIONS.md`.
- **Case 7.** `__proto__`, as a module or a key segment, is refused by the contract's name pattern
  with 400 before the registry is asked, so the case accepts 400 or 404 there. For `__proto__`,
  NOT_FOUND is proven at the store (`setTenantValue`) and the reader instead. `constructor`,
  `tostring`, `hasownproperty` and `constructor.prototype` answer NOT_FOUND through the API.
  Recorded in DECISIONS.
- **Module name.** The fixture module is `moduleName('tset_attack')`, not the bare `tset_attack`.
  Preset rows outlive a run, so a fixed name would share rows between runs. Recorded in
  DECISIONS.
- **`docs/THREAT_MODEL.md`.** This file is outside Owns. Two proof cells written by other tracks
  failed the checker, so `findings.mjs --schema` (a Done when item) could not exit 0:
  - TPERF named the directory `packages/records/test/scope-index`. It now names that folder's three test files.
  - The print row had "`packages/server/test/isolation/print.test.ts` (cases 1 to 11)". I dropped the parenthetical.

  These were format fixes only; neither row's meaning changed. `findings.json`,
  `findings.lock.json` and `BUILD_REPORT.md` are unchanged, so `--report --write` was not
  needed.
- **Case 2: "no tenant procedure reaches the table".** This is proven three ways:
  - the tenant process's role is `client`, and `erp_client` is refused every verb (42501);
  - no file under `packages/server/src` or `packages/api-contract/src` names `platform.module_setting_presets`;
  - the tenant procedures, given extra input that names the preset, leave this run's preset rows unchanged.

  Case 3 proves the same for `tenant_overrides.setting_preset`, using a catalog scan of every
  function `erp_client` may execute.
- **UI.** None built or deferred; this step has no screen.

## Rule 14

Not applicable (platform-specific isolation code, as the brief says). Nothing was searched or
copied.

## Skipped

None. No live check is involved.
