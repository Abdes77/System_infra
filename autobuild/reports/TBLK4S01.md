STATUS: DONE

`defineBoundModule`, `defineBoundList`, `defineModule(…, { page })` and `defineSetting({ elsewhere })` are in `@erp/settings-registry`; `BOUND_SETTINGS` (empty) is in `@erp/module-registry/settings`; the catalogue has the kind `settings` with the five registry modules; the server's reader refuses a bound module.

## Done when

1. **test/bound.test.ts: each refusal by name; `pick` and `input` with 500 random documents.** The made-up module `desk` has renamed members, a list of spans and unknown members at the top, in the rules and in a span; the documents are seeded. A second case changes one value and finds it at the place `paths` names. Part of `pnpm test packages/settings-registry packages/module-registry tools/modules packages/server/test/settings-module packages/server/test/procedures/settings-module.test.ts apps/client/test/module-settings.test.tsx`:
   `Test Files 23 passed (23)`, `Tests 520 passed (520)` (run again on the final files).
2. **The catalogue holds the five registry modules with their rights; `catalogueProcedures` of it is empty; a fixture of each fault fails.** packages/module-registry/test/settings.test.ts (same run); tools/modules/test/settings-entries.test.ts holds every right to the contract's `meta`, member by member. `node tools/checks/selftest.mjs`: `selftest ok: 345 fixtures of 51 checks`, exit 0, with `settings-no-procedure`, `settings-scope`, `settings-read-changes`, `settings-write-reads`, `settings-twice`, `settings-label-without-text` and `settings-name-gone`. After that run only the line breaks of two comments changed, in tools/checks/module-catalogue.mjs and tools/modules/catalogue.ts.
3. **`pnpm settings:docs` and `pnpm modules:catalogue` leave no change behind.** Both run again, then `sha256sum -c` of docs/SETTINGS.md and both catalogue.json: `OK` three times. docs/SETTINGS.md is as it was: no bound module, no heading.
4. **kept-by-module.test.ts.** In the run of item 1: `resolve`, `view` and `value` throw `SettingKeptByModuleError`, which extends `SettingNotFoundError`; `get`, `set` and `reset` answer 404 `NOT_FOUND`, the same answer as for an unknown module; no row, audit row or event is written, and a row that lies there stays.
5. **The two packages import nothing new; `pnpm check:imports` passes.** Entry tests in the run of item 1; `imports ok: 9178 files, 51737 imports`.
6. **The gate's commands.** `bash autobuild/steps/tblk4.sh static`: `typecheck, lint and check: green` on the final files. `pnpm verify` was not run, as the brief says.

Besides: the tests that import what changed (settings, personal, shell, intake, knowledge, voice, isolation of settings, staff presets, `module-call` of both apps, `cost.test.tsx`, tools/checks/test): `Test Files 99 passed (99)`, `Tests 2168 passed (2168)`, before the comment change named above. No browser suite was run: no screen changed.

## Deviations

- **The staff app's answer changes too.** `staff.settingPresets.modules` answers the same field descriptions, so the help of `user` in `navigation.members` appears there as well as in `settings.module.get`. The brief names only the second. It is the same catalog text; no value or right changes.
- **`retired?: true` in the spec of a bound module**, which the brief does not list. A name may not go from the catalogue and a retired entry is left out of `catalogueProcedures`, so there has to be a way to say it; TBLK4S02 tests such an entry.
- **More is refused than listed:** a procedure under `settings.module.`, a `pick` or `input` that is no function, a param without a field or label, a page address that begins with `//` or `/\`. `registerModuleSettings` also refuses a bound module itself, whatever its name.
- **The check asks for more texts:** the help of a setting and the words of its field, which stay out of the entry.
- **tools/modules/catalogue.ts and settings-entries.ts import each other** (`present`, `fieldsOf` and `labelKeys` are now exported). Moving the three would have been cleaner, but TBLK2 and TBLK3 edit that file at the same time.
- **Existing tests brought up to date, none loosened:** the exact import list of registry.ts (one more, pure entry), the entries and re-exports in both entry tests, the input of the committed-files case in tools/modules/test/catalogue.test.ts, and the help in the fixture of `navigation.members` in apps/client/test/module-settings.test.tsx. The other tests that name that setting do not hold its help. settings-module.test.ts has a new case for the changed answer.
- form.tsx and own-pages.ts are untouched and still used by the client; TBLK4S09 removes them.

Rule 14: nothing searched; the step is platform-specific code. Used what is installed: zod through the field builders of `@erp/settings-registry`.
NOT FROM BLOCKS: none (no screen in this step)

## Skipped

None.
