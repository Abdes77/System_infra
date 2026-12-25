STATUS: DONE

TIMPVNS06b. `packages/server/src/intake/sources/notion-lists.ts` exports `objects`, `fields`, `users` and `account` with the types of `IntakeSource`. Nothing is registered: that is TIMPVNS07.

## Done when

All six check commands of this step in `autobuild/plan.json` were run as written, last of all and after the last change to the code; each exit 0. No full `pnpm verify`, as the brief says.

- **Tests**: the gate's vitest run of notion-lists, notion-fake and notion-cells: exit 0; 382 of 382 passed, none skipped (95, 88, 199). In notion-lists.test.ts: `objects` 8, `moving tables` 10, `broken tables` 37, `labels` 6, `limits` 8, `fields` 9, `users` 4, `account` 2, `cursors` 6, `empty answers` 5. The slowest `it` took 391 ms. `limits`, `moving tables` and `broken tables` call the functions directly, over the connector's `build` and `read`; four tests go through `openSource` and the gate.
- **`objects`**: `fullNotionFake` gives its ten tables once with `listNotices.objects`, through the gate; Crews (only a page shows it) is asked, then given; Salaries (listed, not readable) is counted.
- **`moving tables`**: six `it`s with generated workspaces by fixed seeds (280 in all): changes between two questions, short pages, a search that goes on by position, changes between two calls of one question, lost answers with the question asked again, a vendor that is out for a quarter of the calls. Each cursor goes through JSON; the number of questions is bounded. Run once more in a temporary copy, since removed, with 2,500 seeds for each of the six and 3,000 for the generated changes of columns: passed.
- **`broken tables`**: 400, 403, 404, 409, 500 for ever, too large, a bad answer and an answer of another shape, each on one database, one table and one relation target; a database that answers twice and then fails; an outage of 200 calls from four starting points; an entry that always answers 500; 100 schemas of 50 KB listed whole (page size 100, then 50, and 100 again for the pages).
- **`limits`**: endless vendor cursors end each list (200 pages, 10 pages, 1,000 pages); 1,250 tables each in its own database are listed; 1,400 give 1,250 and `too_many_tables` once.
- **`fields`**: relations renamed, removed, retyped and added between two questions, by hand and in 60 generated runs: none twice, each one gone is counted `column_missing`.
- **Type check**: `tsc --noEmit -p .tmp/notion-ts-TIMPVNS06b.json`: exit 0. **Files outside the track**: exit 0, empty list. **Phases**: `verify: pnpm typecheck ok`, lint exit 0, `verify: pnpm check ok`.

To see whether the tests notice a fault, about 40 single breaks were made in the module one at a time (a rule left out, a notice dropped, a counter not set back). Six were not noticed at first; tests were added for them, and all are noticed now. The module was compared with its copy afterwards and is unchanged.

## Changes to the fake (`fakes/notion.ts`), tests in notion-fake.test.ts, describe `tables that change`

- New switches: `createTable`, `moveTable`, `renameTable`, `editTable`, `trashTable`. The fake could only take a table away (`unshare`).
- New option `byPosition`, off by default: a list goes on by position, so one is passed over when another moves. Harsher than before, never kinder.
- An assumption: a table in the trash still answers at its own address with `in_trash: true`, and no search or database names it. No page of the vendor says so.

`notion-cells.ts` and `notion-ids.ts` are not changed.

Deviations (also in `docs/DECISIONS.md`):
- `list_may_be_short` also comes in three cases the brief does not name: a database that lists 100 tables or more (the vendor's most); a table that was still to come and has left its database when that is asked again; a page that does not say where it stands. Each would have been a short list without a word. For the second, at most 300 ids stand in the cursor beside the 2,500.
- Each id is its own 22 characters of base64url instead of all bytes in one run: 1,250 tables took about a second, now a third of that. The cursor stays under 62,000 of 65,536 characters.
- A new notice code `user_not_readable`: a person whose id is no UUID.
- `table_parent_hidden` counts only tables that are given; `relation_hidden` counts rollups, not the relations behind them.

Known limits:
- A table that every pass of the search passes over, and that no page or database names, is missing without a notice. Nothing the vendor answers shows it.
- A relation added after the first page of `fields` is not in that list and gives no notice; the next list has it. The cursor of the brief holds only the relations of page 1.
- `tries` belongs to the place, not to one table (the brief's rule). When a database's entries change while it stands at 2, another entry can be given up at its first failure; it is counted `table_not_readable`.

## For later steps

- TIMPVNS07, `connectors/types/notion.ts`: (1) `rowsOf` refuses a whole page when one result is no object, so one odd result ends a search with `bad_answer`; the lists cannot repair that. (2) The pattern `CURSOR` is copied in notion-lists.ts (`VENDOR_CURSOR`), because that file could not be changed here; export it and use it in both.
- TIMPVNS07: the operations the lists need are `import_account`, `import_search`, `import_database`, `import_data_source` and `import_users`.
- TIMPVW: across two databases of one title only the key tells tables apart. Texts are needed for the codes `table_parent_hidden`, `table_not_readable`, `pages_outside`, `list_may_be_short`, `too_many_tables`, `column_missing`, `relation_not_shared`, `relation_hidden`, `bots_left_out` and `user_not_readable`.

Rule 14: the lists follow this vendor's own rules and the runner's contract, nothing generic; no search for code, no new dependency (`zod` is installed).

Skipped: none (no live check belongs to this step).
