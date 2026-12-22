STATUS: DONE

Done when:
- `pnpm verify` exits 0: ran it; "verify: ok in 782.1 s" (901 test files passed, 17 skipped; `pnpm check` includes the new settings-docs check).
- `pnpm settings:docs && node tools/checks/settings-docs.mjs` exits 0: wrote `docs/SETTINGS.md` (heading, generated-by paragraph, "No module declares settings."), then "settings-docs ok: docs/SETTINGS.md matches the declared settings". `pnpm check:selftest`: "settings-docs/missing fails as expected", "settings-docs/stale fails as expected", "selftest ok: 159 fixtures of 29 checks".
- `pnpm test packages/server/test/settings-module/docs.test.ts`: 4 tests passed (enLabel, a row per setting with its English label, the empty registry line, a missing catalog key throws naming it).
- `grep -q 'settings.module.get' autobuild/UI_DEFERRED.md && grep -q 'staff.settingPresets' autobuild/UI_DEFERRED.md`: succeeds.

Built: `tools/settings/docs.mjs` (enLabel, renderSettingsDocsWith, renderedSettingsDocs; writes docs/SETTINGS.md when run), script `settings:docs` in package.json, `tools/checks/settings-docs.mjs` with entry after "egress-only" in index.json and fixtures stale/missing, `docs/SETTINGS.md`, one row in `docs/README.md`, the TSET section in `autobuild/UI_DEFERRED.md`, the test.

Deviations: none. The `missing` fixture holds `expect.txt` and an empty `.gitkeep` so git keeps the folder. The test imports the .mjs with `@ts-expect-error` (no declarations for the script).

Skipped: none. Package search (rule 14): not needed, small glue; used installed `tsx`.
