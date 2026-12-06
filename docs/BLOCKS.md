# Writing a block

The list block (`packages/blocks/src/blocks/list/`) is the exemplar; copy its shape. The contract
is `packages/blocks/src/contract.ts` (ARCHITECTURE section 9); it is frozen.

## Folder layout

```
packages/blocks/src/blocks/<type>/
  settings.ts     Zod schema of the settings, with form labels
  definition.ts   defineBlock({ type, version, feature, settings, migrate, data, events, component })
  Component.tsx   default export: the React component, loaded lazily
  *.ts            pure helpers (queries, conversions): no React, tested on their own
packages/blocks/test/<type>/   unit tests
```

Register it with one line in `packages/blocks/src/standard.ts`. Staff-only blocks live in
`packages/blocks-staff` instead.

## Definition

- `type` matches `BLOCK_TYPE_PATTERN`; `version` starts at 1. `feature` is a key of `FEATURES`
  written as a string literal (`pnpm check` reads it); a new key starts off.
- `component: () => import('./Component.tsx')`, always a literal path.
- `migrate(settings, fromVersion)` upgrades stored settings when `version` goes up; with
  version 1 it is `(s) => settings.parse(s)`. Never change what a stored version means.
- `events`: the names a page may bind to one of the five actions (`on` of the node). The
  component calls `emit(name, payload)`; the payload holds plain values (`id`, `version`,
  field values by field id) that actions read with `{ "field": "<name>" }`.

## Settings with labels

Every property gets `.meta()` for the generated settings form: `title` (English), `x-label`
(the catalog key the form shows, `records:list.settings.<key>`), and `x-widget` where the type
alone is not enough: `recordType`, `field`, `expression`. Add the texts to
`packages/i18n/locales/en.json` and run `pnpm i18n:test-language`. Record types and fields
are named by id, never by key. Filters are expressions of `@erp/records/expr`, checked with
`parseExpr`. Give defaults with `.default()`; refuse what the block cannot show.

## Data needs

- `data(settings, scope)` returns the `DataNeed`s the block reads before the user acts, each
  with `source: 'records'`. Keep it a pure function in a helper file and test it.
- The component reads data only through the hooks of `@erp/blocks`: `useRecords` (pages,
  `hasMore`, `loadMore`), `useRecord`, `useTotals`, `useLabels`, `useAction`, `usePageScope`.
  No API client, no fetch, no TanStack Query.
- Filtering, sorting, paging and totals happen on the server. The store only knows the user
  and the time: bind `page.<name>` and `vars.<name>` values first (`bindScope` in
  `list/query.ts`).
- `usePageScope().recordTypes` holds only what the user may see: a field missing there is
  hidden, so leave it out; a missing type shows a short notice, not an error.
- Show values with `FieldValue` and edit them with `FieldInput` (`packages/blocks/src/fields`).
- Built-in text comes from the catalog (`useTranslation('records')`), labels from the language
  maps of the configuration (`text(map, lang)`). Use `start/end` classes, never `left/right`.

## Tests

- Pure helpers: plain Vitest (`list/definition.test.ts`, `list/filter.test.ts`).
- The component: render it through `BlockBoundary` with a fake `BlockRuntime` in
  `BlockRuntimeContext` that records every query (`test/list/helpers.tsx`), then assert the
  queries sent and the markup. Wait for the lazy chunk before asserting.
- Run `pnpm test packages/blocks/test/<type>`.

## Gallery page and browser test

1. Add `e2e/fixtures/gallery/<type>.json`: `title`, `params`, `vars`, `root`. Make node ids
   with `newId()` (`npx tsx -e 'import {newId} from "./packages/db/src/id.ts"; console.log(newId())'`).
2. Name seeded objects by key with `"$id:<key>"`: `"$id:x_item"`, `"$id:x_title"`, a page
   `"$id:x_<file name>"`. The seed puts in the ids; the item fields are `ITEM_FIELDS` in
   `tools/seed/gallery.mjs`.
3. Write `e2e/blocks-<type>.spec.ts` on `gallery.localhost:3000` (e2e/README.md): sign in with
   `signIn`, find the page id by key in `config.resolved`, open `/p/<id>`. Read expected values
   from the API (`call`), since other tests may add items; use `unique()` for what you create.
4. Run `pnpm test:e2e e2e/blocks-<type>.spec.ts`.
