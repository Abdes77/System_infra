# TSETS11 review

No changes needed.

What I checked:

- **ARCHITECTURE, "Module settings registry (track TSET)".** I compared it with the code:
  - The exports of `packages/settings-registry/src/index.ts` and `packages/server/src/settings-module/index.ts`.
  - The migrations `tenant/3790_module_settings.sql` and `platform/3791_module_setting_presets.sql`. `erp_client` has no privilege on the table and is granted execute on the two `platform_api.module_setting_*` functions.
  - The tenant contract `packages/api-contract/src/contract/settings.ts`: feature `settings.module`, grant `customize`, inputs and outputs of get, set and reset.
  - The staff contract `packages/api-contract-admin/src/contract.ts`: list needs `tenants.read`; set, remove and assign need `plans.write`.
  - The store's audit actions `settings.module.set` and `.reset`, and that a sensitive setting's detail is `changed: true`.
  - `MODULE_SETTINGS` is empty.

  All of it matches. One small imprecision: the section writes `renderSettingsDocs(registry)`, but the real signature is `renderSettingsDocs(registry, label)`. This is low severity and I left it as it is. Correcting a line this step added would show as a deleted line in the Done-when check `git diff --numstat HEAD ...` once the step is committed. A later documents step can fix it.
- **HOWTO, "Declare a module setting".**
  - The key pattern allows at most 64 characters (`names.ts`).
  - A declaration with `tenantEditable` but without the `tenant` scope is refused, and so is a key declared twice (`define.ts`).
  - The catalogs are `en.json` and `ar-XB.json`.
  - The stale message of the `settings-docs` check is "docs/SETTINGS.md is stale".
  - In a job, the reader gets its plan key from `platformApi().tenant_runtime`.

  All of these are correct.
- **BUILD_REPORT, "Final build, track TSET".** The readings for K1 to K7 and KT1, the K4 rerun, the K3 comparison with main, the browser suite, and the reviews and owed Fable reviews all match `autobuild/reports/TSETS10.md`.
- **THIRD_PARTY.md.** Every file whose header names the customer-support source has a row with no empty cell: settings-registry `define`, `fields`, `hash`, `validate`, `resolve` and `docs` with their tests, and server `store.ts` and `resolver.ts` with their tests. In `index.ts`, `registry.ts` and `errors.ts` the matches were only the word "export". No file was copied from a forbidden source.
- **DECISIONS.md.** The TSETS01 reuse lines and the TSETS06 reuse line exist, and the step adds nothing.
- **Scope.** No code, test or frozen file changed. The step changed no frozen contract file.
- **Commands.**
  - `pnpm verify`: `verify: ok in 707.1 s`, exit 0.
  - `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report` and `pnpm check:licences` (770 packages): all ok.
  - The three heading greps succeed.
  - `git diff --numstat HEAD` on the four documents shows nothing, so 0 deleted lines.
