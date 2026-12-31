STATUS: DONE

Step TIMPVNS02. New: `packages/server/test/intake/sources/fakes/notion.ts` (the fake) and `packages/server/test/intake/sources/notion-fake.test.ts` (44 tests); two `- TIMPVNS02:` lines in `docs/DECISIONS.md`. No full `pnpm verify` (gate note). The kit's cases were not run (out of scope).

## Done when

- Tests talk to the fake over `answer`: `npx vitest run packages/server/test/intake/sources/notion-fake.test.ts` -> `Test Files 1 passed (1)`, `Tests 44 passed (44)`, none skipped. Outermost describes: `sign-in`, `search`, `databases`, `query`, `shape`, `windows`, `values`, `users`, `limits`, `switches` (one test for each option and switch).
- `shape` asserts for every entry of `objects` at least two rows, `raw`, every column in some row's `cells`, and a `since` (mid-minute, edits before, in and after that minute, ids neither none nor all, equal to what the vendor's filter gives).
- `windows`: the largest table (460 rows) read by the vendor's own method takes at least three windows, gives every id once after dropping repeats, and its first page of 100 rows lies in one minute (asserted); every page of a capped result says `incomplete`.
- Types of the two files: `tsc -p` with a temporary `packages/server/tsconfig.timpvns02.json` that includes `src` and both files -> exit 0; the file was removed afterwards.
- Phases: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> each exit 0.
- Files outside the track: `git status --short` shows the two new files and `docs/DECISIONS.md`; `autobuild/state.json` was already modified when the step began.

## For later steps

- Exports: `NOTION_TOKEN`, `makeNotionFake(options?)`, `notionFake`, the ids `BERTH_LOG`, `BERTHS`, their database ids, `berthLogRow`, `berthRow`, `notionId`, `richText`, and the types `FakeTable`, `FakeColumn`, `FakeNotionRow`, `FakeDatabase`, `FakeUser`, `NotionSettings`, `NotionWorld`.
- `world()` gives a `NotionWorld`: `set(settings)` and the switches (`rename`, `swapNames`, `retype`, `deleteColumn`, `recreateColumn`, `deleteRow` to trash, `createRow`, `editRow`, `unshare`, `addOption`, `renameOption`). Tables are named by data source id, columns by name.
- TIMPVNS06: values are given by column name as the vendor's `<type>` member; `items` holds what the property endpoint lists for a rollup; `sourceColumns` overrides a table's expected columns (end and currency fields, relations last); `options.pages`, `databases`, `users`, `notices` replace the defaults. A relation column whose target table has `shared: false` is already left out of the schema. There is no `listNotices` and no `_external_object_url` yet (that step's).

Deviations:
- Stricter than the vendor, since the connector sends none of it: `filter_properties` on search, sorts and filters on properties, path ids without hyphens. A wrong `Notion-Version` answers `missing_version`, as a missing one does. `Content-Type` is not checked (no checked fact states it).
- `freeText` also names `workspace_name` and `email`, beyond the brief's list.
- The second table (`Berths`, 4 rows) has `cells` on every row, built from the row's own literal values; the largest table has ten rows with `cells`.
- Rule 14: no search; the step is a test fake of our own, and the brief forbids copying the vendor's types or files.

Skipped: none (no live check belongs to this step).
