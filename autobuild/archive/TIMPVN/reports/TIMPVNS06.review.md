# Review of TIMPVNS06

Four problems found and fixed, all in the made-up Notion and its test. No difference between the rules and `notion-cells.ts`.

## Found and changed

1. **Low, shape the vendor does not have.** The option `sourceAmongRows` added its data source on top of a full page, so an answer held more results than `page_size` asked for. It now takes the place of a row; at `page_size` 1 it adds nothing. The comment says that it comes although `result_type: 'page'` is asked, which the vendor would not do. Test: `odd rows`, a query of two.
2. **Low, wrong data.** The relations of Crews and Tallies named a `database_id` that stood in no table and no database. They now name the database their target is in. Test: `tables`, "names in a relation the database that its table is in".
3. **Medium, not proven.** The counts of `listNotices.objects` and `listNotices.users`, which TIMPVNS06b is built against, were checked by no test. They were right. Test: `tables`, "has the tables and pages that the notices of the list of tables count", which counts them from the fake's own answers; the bots in the test of the users.
4. **Low, not proven.** The `since` of the wide table was compared with nothing, and the test "a person with and without e-mail" did not look for one without. Both are asserted now.

Files changed: `packages/server/test/intake/sources/fakes/notion.ts`, `packages/server/test/intake/sources/notion-fake-tables.test.ts`. No frozen contract file and no protected path was changed.

## Cells worked out by hand from the brief of TIMPVNS04

All agree with the written cells and with `notion-cells.ts`:

- Cuts: Crews row 1 (26 links) and row 2 (60) whole by the first two calls; row 3 (27 people) whole by the third; row 4 the first 25 mentions and `may_be_cut`; row 5 25 people and `may_be_cut`; row 6 25 links with `has_more: false`, no notice. Tallies row 2: 30 numbers whole, texts stay at 25 with `may_be_cut`.
- Dates: `09:30+02:00` is `07:30Z`; `2026-07-01T12:00` in Europe/Stockholm is `10:00Z`; no offset and no zone is empty and `date_not_read`; `2026-05-03` to `2026-05-07` in two columns.
- Formulas: a date with an end is `2026-05-01/2026-05-02`; `unsupported` is empty and `value_not_read`.
- Currencies: `euro` gives `EUR` beside the number; `dollar`, `krona` and `bitcoin` stay numbers with `currency_not_sure`; 1e-8 is `0.00000001`.
- Also: `a|b` as an option is `a/b`; two groups count 2 in `person_is_group`; an id without prefix is `8`, without number empty; 5 formulas and 5 rollups are `computed_columns` 10.

## Also checked

- A throw-away test (not kept) read nine of the ten tables, all but Berth log, through the `build` and `read` of the real connector, whole and since their time, with three calls for cut lists: every row, written cell and notice as expected, every request one that the fake allows to the kit.
- Limits of the brief: ten tables, two with cuts, Berth log first and largest, no odd name on a title, each row with a cut in a minute of its own and in no `since`.

## Commands, after the last change

- The six check commands of the step in `autobuild/plan.json`, as written: each exit 0 (311 of 311 tests; type check; files outside the track; typecheck, lint, check).
- `notion-connector.test.ts`: 105 of 105 passed. `biome check` on the two files: no diagnostics.
- No full `pnpm verify`: the brief leaves it to TIMPVNS07.

## For TIMPVNS07

`sourceAmongRows` puts the same data source into every answer of two or more, so over several pages `not_a_row` counts one for each page.
