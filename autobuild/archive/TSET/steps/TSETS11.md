# TSETS11 · Documents: what the settings registry is and how to use it

## Outcome

The documents describe what TSET built, as added sections and lines only (what other tracks
wrote is not rewritten; `autobuild/CHAIN.md` rule 4):

- `docs/ARCHITECTURE.md`: a section "## Module settings registry (track TSET)": the package
  `@erp/settings-registry` and its exports (`defineSetting`, `defineModule`, `createRegistry`,
  the field builders, `validateSetting`, `resolveSetting`, `resolveModule`, `moduleView`,
  `hashValue`, `renderSettingsDocs`), the layers default → preset (by plan `plan:<key>`, or a
  named preset staff assign through `platform.tenant_overrides.setting_preset`) → tenant value,
  the tables (tenant `3790`, platform `3791`) and the two `platform_api.module_setting_*`
  functions, the server folder `packages/server/src/settings-module/` (registry, store, the
  per-request reader `moduleSettingsFor`), the three tenant procedures and four staff procedures
  in one table (feature, grant or staff permission, input → output), `pnpm settings:docs`, and
  what is not on the registry yet (the inbox's `jsonb` settings, design M6).
- `docs/HOWTO.md`: "## Declare a module setting": declare with `defineSetting` in the module's
  own folder, group with `defineModule`, add it to `MODULE_SETTINGS` of
  `packages/server/src/settings-module/modules.ts`, labels as catalog keys in
  `packages/i18n/locales/en.json` (and the test language), read with
  `moduleSettingsFor(ctx).value(module, key)` (a job: `createModuleSettingsReader({ db, planKey })` with the plan key of `platformApi().tenant_runtime`), never a
  secret in a setting, run `pnpm settings:docs`, and what `pnpm check` (`settings-docs`) refuses.
- `docs/BUILD_REPORT.md`: "## Final build, track TSET": what was built, the readings of
  TSETS10 (`autobuild/reports/TSETS10.md`), what is not verified, the reviews done on Opus with
  Fable owed.
- `THIRD_PARTY.md`: complete; one row per ported file (compare with the files whose header or
  report says "ported" or "port"), no empty cell.
- `docs/DECISIONS.md`: check that the `TSETS01:` reuse lines and the `TSETS06:` line exist;
  add a line only for a reuse or port choice a step report names that has none.

## Read

- `autobuild/SPEC.md`; `autobuild/reports/TSETS*.md` (their `Deviations:` and `Skipped:`), `autobuild/reports/TSETS10.md` (readings)
- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`: their headings (`grep -n '^## '`) and one earlier track's section as the model (`## Unified inbox (track TINB)`, `## Add an inbox channel`, `## Final build, track TINB`)
- `packages/settings-registry/src/index.ts`, `packages/server/src/settings-module/index.ts`

## Owns

- Added lines in `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` (end), `THIRD_PARTY.md`

## Do not change

- Code, tests, tools (`packages/**`, `apps/**`, `tools/**`, `templates/**`, `e2e/**`); every frozen file.

## Done when

- `pnpm verify` exits 0
- `grep -q '^## Declare a module setting' docs/HOWTO.md && grep -q '^## Final build, track TSET' docs/BUILD_REPORT.md && grep -q '^## Module settings registry (track TSET)' docs/ARCHITECTURE.md` succeeds
- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report` and `pnpm check:licences` exit 0
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/HOWTO.md docs/BUILD_REPORT.md docs/DECISIONS.md` shows 0 deleted lines

## Out of scope

- Any code; the track's pull request (the closing of the track session).
