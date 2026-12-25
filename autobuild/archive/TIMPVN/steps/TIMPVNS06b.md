# TIMPVNS06b · The lists of the source: tables, columns, people

## Gate note

`pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under "Done when", a type check, no file outside the track, and the phases `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. **No full `pnpm verify` in this step**: the full run of TIMPVNS07 covers it.

**Reviewer.** Look for a list that is short without a word, for a table or column given twice, and for one odd or broken table that hides the others. Move, make, rename and remove tables between any two questions.

## Outcome

Every table a person shared, with its columns, and every person is listed once, or a notice says that the list may be short. TIMPVNS07 adds `read` and makes the source of both. The rules below were simulated twice, on over 50,000 made-up lists, before this step.

## Read

- autobuild/SPEC.md Q40.277 to Q40.281; autobuild/reports/TIMPVNS01.md, headings "Notion facts", "Not stated"
- packages/server/src/intake/sources: define.ts, answer.ts, run.ts lines 185 to 222 and 460 to 690, pipedrive.ts (`placeIn`, how a list is built), notion-cells.ts (`fieldsOf`), notion-ids.ts; connectors/types/notion.ts; the exports, options and `listNotices` of the test file fakes/notion.ts
- packages/server/test/intake/sources: run.test.ts and harden.test.ts, how they open a source that they give themselves

## Owns

- packages/server/src/intake/sources/notion-lists.ts and packages/server/test/intake/sources/notion-lists.test.ts (new); `- TIMPVNS06b:` lines in docs/DECISIONS.md
- repairs in notion-cells.ts, notion-ids.ts and fakes/notion.ts, each with a test and a line in the report; the fake never becomes kinder than the vendor. connectors/types/notion.ts is changed in TIMPVNS07 only: what it needs goes into the report

## Do not change

TIMPV1's files (kit, cases, runner, cells, define, pipedrive), index.ts, registry.test.ts: the source is registered in TIMPVNS07.

## Interfaces

Exports `objects`, `fields`, `users`, `account`, with the types of `IntakeSource` in define.ts. At most 4 calls a question.

**For all lists**
- *Our cursor* is strict JSON; anything else is `cursor_expired` without a request, as `placeIn` of pipedrive.ts does. It stays under the runner's limit (65,536 characters).
- *Codes.* 400 on a search or on users with a vendor cursor is `cursor_expired`, without one `refused`. 409 is `unavailable`, on every call (the runner's table says `refused`). A vendor's `next` equal to the cursor just used is `bad_answer`. A short page is not the end: only `has_more: false` is.
- *Empty 204.* On the first request of a search or of users it ends that search only; with a vendor cursor sent it is `bad_answer`.
- *`too_large` on a search*: again with half the size, down to 1; the cursor keeps the size, and each phase starts at 100 (the runner halves only for `read`, and 100 tables with their schemas can pass 4 MiB). At size 1 that search ends with `list_may_be_short` and the next phase goes on. For users, whose page size is fixed, `too_large` is the answer.
- *One broken table never ends a list.* For `import_database`, `import_data_source` and the targets of relations every code but `signed_out`, `connection_off`, `rate_limited` and `unavailable` counts like a 404. `unavailable`: the same place with `tries` one higher; at the third like a 404, but `import_account` is asked first, within the four calls: if that fails too, the vendor is out and the answer is the code `unavailable`. `tries` goes back to 0 only when a table is given or counted, or a database is dropped, never because a database answered. An answer with `in_trash: true` counts like a 404 too. **This holds for `objects` and for the targets in `fields`. For A itself `fields` answers the code of the call**; `in_trash` is `not_found`; an A that is no UUID is `not_found` without a request.
- An id that will stand in a request or becomes a table's key is a whole UUID (`uuidOf`). In a list an odd id is left out and counted `table_not_readable`; an odd parent id counts as no database. Counted in the first pass only, those of a database when it is left.

**`objects`**, in phases with one cursor:
1. Search `data_source`, 100 a page: the distinct ids of parent databases (`parent.database_id`, for both kinds of parent: `database_id`, and `data_source_id` of a synced table) and of the data sources found. **If the search took more than one page, repeat it until a pass adds nothing, at most four passes** (results can change as one pages: a table edited meanwhile moves, and another is skipped); if the last still added, `list_may_be_short`. The cursor counts pages: after 200 in all the phase ends with `list_may_be_short`.
2. Search `page`, at most ten pages: a page whose parent is a data source not found yet adds that data source and its database; a page with another parent counts for `pages_outside` {count}. `list_may_be_short` {count}: the tables found only this way, or 1 if ten pages were not all; search is no complete inventory.
3. `import_database`, up to four calls a question: give each of its `data_sources` once and drop it from those found. **An entry that the search for data sources did not find is asked by `import_data_source` before it is given**: a database also names tables the connection cannot read. What does not fit into the four calls: the cursor stays on that database, which is asked again; its entries already given or counted are marked. Such an entry is never `table_parent_hidden`. An entry for which there is no room among the ids is left out without asking (`too_many_tables`). A database that cannot be read when it is asked again, or that fails with anything but 403, 404 or `in_trash`, adds `list_may_be_short`.
4. Data sources still left (parent 403, 404 or no database; `table_parent_hidden` {count}) one by one with `import_data_source`; what cannot be read there is left out and counted (`table_not_readable`).

The ids are kept as 16 bytes in base64url, together at most 2,500; a table's two ids are kept together or not at all, and beyond that the notice `too_many_tables` comes once, count 1. **Ids of tables already given stay, marked by the list they stand in (a mark per id would not fit into the cursor), and count too: a table that moves to another database meanwhile is not given again.**

`key` the data source's UUID in one form; `label` its name, with the database's title in front when that has several or the name is empty; **a label that is empty, or equal to another of the same database, gets the last 12 characters of the key** (ids made together can begin alike). So does every label of phase 4, and every label a database still gives when it is asked again, since no label is remembered. The name is cut first, so that label and key stay within 1,000 characters; labels are compared after the cut. `idField` `page:id`, `count: null`, `changes: 'since'`.

**`fields(A)`**: `import_data_source`; page 1 all but relations, then the relations, up to three different targets a question looked up: readable gives `refersTo`, else none and `relation_not_shared` {object, count}. **The cursor holds the property ids of the relations of page 1 still to give, never an index**: each is given once, whatever its type is by then; one that is gone is `column_missing`. The notices of `fieldsOf` come on page 1 only. A rollup whose `relation_property_id` is not among the properties: `relation_hidden` {object, count}, all that shows a column Notion left out; compare both ids as they came and decoded (one that cannot be decoded only as it came), against **all** properties of the answer, not only the fields kept.

**`users`**: bots left out (`bots_left_out`), a null name is an empty text, `active: true`, `role: null`; 403 is `not_allowed`, and rows are still read; after 1,000 pages `bad_answer`. **`account`**: `import_account`.

## Done when

- notion-lists.test.ts, outermost describes `objects`, `moving tables`, `broken tables`, `labels`, `limits`, `fields`, `users`, `account`, `cursors`, `empty answers`; each `it` under one second alone. `limits`, `moving tables` and `broken tables` call the functions directly, with a `ctx.call` in memory made of the connector's `build` and `read` and the fake's answer; a few tests go through `openSource`
- `objects`: `fullNotionFake` of TIMPVNS06 gives each table once with the `listNotices`; the table only a page shows; one listed in its database but not readable is counted, not given
- `moving tables`: generated workspaces with a fixed seed in at least four `it`s, tables edited, made, moved and removed between any two questions, short pages, stop and resume through JSON: each table that was readable all the time and that a search or a page names comes exactly once, or a notice says the list may be short; the number of questions is bounded
- `broken tables`: 400, 403, 404, 500 for ever, `too_large` and a bad answer on one database, one data source and one relation target: all others are listed. A database that answers twice and then fails; an outage of 200 calls, which loses no table; an entry that always answers 500 beside a database that answers. 100 schemas of 50 KB are listed whole
- `limits`: a vendor cursor that is new each time ends each list; 1,250 tables each in its own database; more give `too_many_tables`
- `fields`: a relation renamed, removed, retyped and added between two questions: none twice, none lost without a word
- type check, files outside the track and phases pass

## Out of scope

`read`, `defineIntakeSource`, the kit's cases (TIMPVNS07); attacks (TIMPVNS08). For the report: across two databases of one title only the key tells tables apart (a line for TIMPVW).
