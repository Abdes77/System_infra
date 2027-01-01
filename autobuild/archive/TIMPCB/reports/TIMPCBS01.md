STATUS: DONE

# TIMPCBS01 · What exists; the shapes; the test helpers

Added `packages/server/src/intake-setup/types.ts`, `packages/server/test/intake-setup/support.ts` and
`support.test.ts`, and two lines in `docs/DECISIONS.md`.

## Done when

- `node autobuild/steps/timpcb-checks.mjs types` -> `timpcb-checks types ok`
- `node autobuild/steps/timpcb-checks.mjs pure` -> `timpcb-checks pure ok`
- `node autobuild/steps/timpcb-checks.mjs tests 7 'support:>=7'` -> `9 tests passed`, `timpcb-checks tests ok`
- `node tools/verify.mjs --only typecheck` -> exit 0; `--only lint` -> exit 0; `--only check` -> exit 0
- `pnpm verify` (the full run, on the final tree) -> `verify: pnpm test ok in 1122.8 s`, `verify: ok in 1122.9 s`, `exit 0`
- The report has the four parts below.

Verify: exit 0

## Existing code:

- Key from a label: new, because `slug` (`packages/builder/src/schema-editor/model.ts`) is browser code, which the server may not import; `slug` of `packages/knowledge/src/text.ts` makes hyphens, which `KEY_PATTERN` refuses.
- Free key: new, because `freeKey` is in the same browser file.
- Type and field operations: new, because `addTypeOps`, `addFieldOps`, `fieldBody` and `updateFieldOps` are in the same browser file (TIMPCBS04 proves equal results with the shared expected file).
- Theme operations: new, because `themeKey` and `themeOps` (`packages/builder/src/theme-editor/model.ts`) are browser code.
- Operation types: `packages/config/src/contract.ts`: `DraftOp`, `NewObject`, `LiveObject`, `ObjectBodies`, through `@erp/config`.
- Applying and checking a draft: `packages/config/src/ops.ts` `applyOps`; `packages/config/src/format/` `parseConfigDoc`, `effectiveConfig`, `stackIssues`, `changeIssues`.
- Body schemas: `bodySchemas` (`packages/config/src/format/schema.ts`), used through `applyOps`, which checks every entry it writes with them. The package index does not export the record type, field or theme schema, and the track needs no direct import.
- Limits of options and texts: `TEXT_MAX`, `DRAFT_OPS_MAX` (`packages/config/src/contract.ts`), `DEFAULT_CONFIG_LIMITS` (`limits.ts`). The 200 options of a field and the option id pattern are new in the folder, because `OPTIONS_MAX` and `OPTION_ID` are in the builder's browser file (the records pattern in `packages/records/src/model/schema.ts` is not exported).
- Ids: `newId` (`packages/db/src/id.ts`), handed in by the caller so that the folder stays pure; tests use `ids()` of `support.ts`.
- Reading a template: `tools/seed/templates.mjs` `readTemplate`, `templatesDir`, in tests only; `setup.json` is handed in as data.
- A seeded generator: `packages/config/test/gen.ts` `Rng`, for TIMPCBS05.
- Cleaning text of control characters: new, because `cleanText` and `cleanLine` (`packages/knowledge/src/text.ts`) may not be imported under the `pure` check, and they keep tab and newline; `cleanText` of `packages/server-admin/src/procedures/staff-roles.ts` is staff code.
- Grants and features of an operation: `packages/server/src/procedures/builder.ts` `grantOfKind`, `featureIssue`, `THEME_FEATURE` hold the rule. The folder may not import that file (`pure`), so `ops.ts` names the keys itself; its tests can compare them with `grantOfKind`.

## Packages:

Design 13.2, for this track: none is needed, as nothing is parsed here.

- `papaparse`/`csv-parse`, `read-excel-file`, `vcard4`, `chardet`, `iconv-lite`, `fflate`, `file-type`, `pdfjs-dist`, `mammoth` (reading files): not needed.
- `libphonenumber-js`, `date-fns`/`chrono-node` (values of rows): not needed.
- `fastest-levenshtein`/`fuse.js` (likeness of header names): not needed, names are matched by equality (P6).
- `ai` (the model): not needed. The vendors' SDKs (answer shapes): not needed.
- `react-spreadsheet-import` (a screen): not needed.

## Rule 14:

No search: the step is platform-specific (the track's own shapes and test helpers). No package added, no file copied.

## Deviations

- `types.ts` imports `GrantKey` from `@erp/config` (which re-exports it), not from `@erp/permissions`, because of the `pure` check (`docs/DECISIONS.md`).
- `support.ts` also exports `SMALL_IDS` and the type `Layer`, for the later tests.

## Skipped

None.
