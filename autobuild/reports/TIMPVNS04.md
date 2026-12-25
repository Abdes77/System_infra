STATUS: DONE

# TIMPVNS04 · The pure part: columns and cells

New: `packages/server/src/intake/sources/notion-cells.ts` and `packages/server/test/intake/sources/notion-cells.test.ts`; `- TIMPVNS04:` lines in `docs/DECISIONS.md`.

## Done when

All checks ran after the last change. No full `pnpm verify`, as the gate note says.

`npx vitest run packages/server/test/intake/sources/notion-cells.test.ts`: `Test Files 1 passed (1)`, `Tests 148 passed (148)`, none skipped.

- Outermost describes, each with passing tests: `property ids`, `own columns`, `fields`, `text`, `numbers`, `choices`, `dates`, `people`, `relations`, `files`, `formula and rollup`, `other types`, `rows`, `gaps`, `limits`.
- `property ids`: `%2e%2e` and 10,000 characters are left out and counted; `%3AUP%3C`, `f%5C%5C%3Ap`, `a!b` stay; 300 ids of 60 characters give only the fields that fit.
- Each row of the type table has empty, usual and odd values (tables in `text`, `numbers`, `choices`, `dates`, `people`, `relations`, `files`, `formula and rollup`, `other types`).
- A title with another id, and a property outside `fields` without an id or twice: `rows`.
- Swapped names; `id`, `Due (end)` beside `Due`, `__proto__`, `constructor`, empty and equal names: `rows`.
- No address in files cells, a rollup of files or notices; url columns and `page:url` keep theirs; new addresses give equal cells: `files`.
- 100,000 properties refused with none looked at, title of 100,000 pieces and 100,000 options cut, bounded by counting: `limits`.
- Type check of the test file (`tsc -p` with a temporary config naming it, removed afterwards): exit 0.
- `node tools/verify.mjs --only typecheck` ok, `--only lint` ok, `--only check` ok (includes `no-crm-code`, `frozen`); each exit 0.

## For TIMPVNS07

- Exports: `OWN_FIELDS`, `fieldsOf`, `propertiesOf`, `rowOf`, `fill`, `sumNotices`, `NotionShapeError`, types `NotionRow`, `NotionResult`, `Gap`, `Relation`.
- `fieldsOf().fields` already starts with our five columns and has unique column names. The source splits `reference` fields into its second page; relations are last.
- `rowOf` puts `values_cut` / `may_be_cut` in the row's `notices`. `fill` returns a new row without the gap and its notice; when it cannot, it returns the same row. Pick `gap` from the row that is passed in (after a fill, from the returned row).
- `fill(row, gap, items, whole)` takes the property endpoint's items as they come (`{type, <type>: value}`). The caller still has to check that a rollup answer says `array`.
- Notices are per row, code and column: pass a page's through `sumNotices` (the runner takes at most 1,000) and then add `object`.
- A trashed page is `deleted` only when it has `id`, `properties` and both times, as any page must.

## Deviations

Each has a line in `docs/DECISIONS.md` where it is a choice.

- `sumNotices` is one export more than the brief's list.
- One notice code more: `options_cut` (over 10,000 options of a column or 20,000 of a table).
- A file name that is or holds an address is left out and counted `value_not_read`.
- The 500 fields count our five; column names are cut at 1,000 characters.
- "More than 25 links" is read for a relation without `has_more`, and for a relation inside a rollup array; `has_more: false` is whole.
- A date with an end that lands in a column without an end column (the column was changed) counts `value_not_read`.
- The order of the answer is that of the object's keys: names that are whole numbers come first, as JSON parsing orders them.

Rule 14: existing code used, no dependency added and no registry search (the mapping is this product's): `cellOf`, `choiceCell`, `hasOption`, `cleanText`, `isoTime`, `uniqueColumns` of `cells.ts`, and `fromLocal` of `@erp/formula/dates` for times with a zone name.

## Skipped

None.
