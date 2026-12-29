# TIMPSBS01 · Screen: my imports, preview and confirm

## Outcome

A person with the module sees their imports, opens one, reads what an import would do, and confirms it with every consequence named.

## Read

- autobuild/specs/TIMPSB/SPEC.md; docs/ARCHITECTURE.md, "Import: preview, load and report (track TIMPS)"; the design section 7 (rows Preview and Confirm); docs/REQUIREMENTS.md 4.2 and 23; docs/HOWTO.md "Blocks first"; docs/design/part-60.md section 11, rule R-B
- apps/client/src/screens/settings.imports.tsx; views/settings/{imports.tsx,data-in-access.ts,parts/**}; apps/client/test/{imports,page-data-chunks,page-data-settings}.test.*; packages/server/src/procedures/import-schedules.ts (`registerShellEntries`)
- packages/api-contract/src/contract/intake/preview.ts, load.ts; autobuild/designs/vanyre (list, detail, form)

## Owns

- apps/client/src/screens/settings.data-imports.tsx, views/settings/data-imports.tsx and data-imports/** (new); data-in-access.ts (one entry); packages/server/src/procedures/intake/projects.ts (the shell entry); assistant/rules/intake.ts (`page`)
- packages/i18n/locales/{en,ar-XB}.json (namespace `dataImports`); apps/client/test/data-imports.test.tsx (new) and the lists the page tests keep

## Do not change

- /settings/imports (schedules); blocks; other pages. Nothing in the first load: the page is a late chunk (K6).

## Interfaces

- **Blocks first** (docs/REQUIREMENTS.md 4.2). If `TBLK2`, `TBLK3`, `TBLK5` and `TBLK6` are in `main`, this page is a configured page of `list`, `summary` and `settings` on views and operations of the intake: stop and ask the session, which has this brief written anew for them.
  Else a page of the general parts (`PageFrame`, table, `Progress`, tabs, checkbox, dialog of `@erp/ui`), rule R-B of part 60. The report carries `NOT FROM BLOCKS: /settings/data-imports: no block can read a module's own data before TBLK2 and TBLK3`, and, when `blocks-first-allow.json` exists, a line naming `TBLK12`.
- `/settings/data-imports`: own projects with state and last run. `?project=<id>`: the preview. Another person's or an unknown project: the not-found page.
- **Preview**: start and progress; counts per table; twenty examples, filtered by outcome and reason; problems by kind; the quota; "this may still refuse some rows"; **fields that updates would empty**; amounts in a currency that is not the workspace's; what has no home.
- A load uses its preview up: after it, or after a change of plan or options, the page says that a new preview is needed (`outdated`, `preview_outdated`).
- **Confirm**: a tick per table with updates; a tick for "leave out what the workspace has no place for"; **the names of all columns that are not used and of all tables that no record type takes, as part of what is confirmed**; the switch "let these records start workflows" (`projects.update`); in an empty workspace one button. Each refusal of `load.start` has its sentence.
- Texts in plain words, both locales (`pnpm i18n:test-language`), logical directions, colours from tokens, usable on a phone and by keyboard.

## Done when

- `pnpm test apps/client/test/data-imports.test.tsx apps/client/test/page-data-settings.test.tsx apps/client/test/page-data-chunks.test.tsx packages/i18n` passes: every state (none, running, outdated, failed, ready), each refusal, the unused columns and tables shown before the button can be pressed, nothing without the feature
- `pnpm kpi:k6 --gate` passes and the first load is no larger
- typecheck, lint and check pass; the report has `NOT FROM BLOCKS:` (or `Built from blocks:`) and `Verify: exit 0 in <s> s`
- The reviewer checks the page against the rows of section 7, and plants a refusal without a text and a confirm that omits a column or a table; it looks whether the page shows or keeps something after the user changes

## Out of scope

- Making a project, files, mapping (TIMPS1's rows of section 7; owed); progress and report (S02).
