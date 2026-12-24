# TIMPVDS01b · The made-up monday.com

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under
"Done when" (each of them **top level**, its title the name alone or the name and then a space), every test of the files it names passed,
none skipped or todo, a type check of the step's test file (the repository's typecheck leaves tests out, so run the gate's `tsc` line
too), and the three phases, two at once: `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
Take a time in a test as the shortest of five runs or as CPU time, never as one reading of the clock; limits stay as they are.

**No full `pnpm verify` in this step:** the run of TIMPVDS02 covers it (board order 159, line in docs/DECISIONS.md). Stop what you started.

**Reviewer.** You did not see the work and are asked to break it. Run the step's tests yourself; plant at least three faults in the code (one of
them named here: the fake answers `subitems` cut short without the error it belongs to) and see a test go red for each, then restore the file; follow each operation or export to everyone who
can call it; feed each rule an input it was not written for. Throwaway tests are deleted. The report lists what you ran, planted and read;
a review that ran nothing does not count. Compare each behaviour of the fake with its row in autobuild/VENDOR_FACTS.md: a fake that is kinder than the vendor is a MUST. After a change of yours: the step's tests and the three phases.

## Outcome

A fake of monday.com for the kit, written before the connector and the source, with what a complete read must give written out by hand. **No request to `api.monday.com`** (its schema file included), no account, no key: the vendor's terms wait for a lawyer (autobuild/VENDOR_TERMS.md). Its public documentation may be read.

## Read

- autobuild/reports/TIMPVDS01a.md; autobuild/VENDOR_FACTS.md; docs/design/part-40-vendors/monday-com.md section 5 (every column type)
- autobuild/steps/TIMPVDS02.md "Interfaces" (the documents) and TIMPVDS03a.md to 03c.md "Interfaces" (what must come out)
- packages/server/test/intake/sources/kit.ts lines 78 to 185 (`SourceFake`), 355 to 520 (faults), and the cases `same-columns`, `changes`, `row-deleted`, `too-large`, `empty-body`, `repeated-cursor`, `expired-cursor`,
  `never-ending`, `foreign-next`, `too-many-rows`, `row-without-id`; fakes/sample.ts as example
- autobuild/HARDENING_LIST.md: the lines "Input" of rows 1 to 9, 12 to 16, 24, 27 and 28, what the fake must be able to show

## Owns

- packages/server/test/intake/sources/fakes/monday.ts, packages/server/test/intake/sources/monday-fake.test.ts (both new); `- TIMPVDS01b:` lines in docs/DECISIONS.md

## Do not change

Files of track TIMPV1 (kit, cases, runner, Pipedrive), anything under a `src` folder, the lists other vendor tracks add to.

## Interfaces

**`mondayFake: SourceFake`**, with `MONDAY_TOKEN` and a function that answers one request, both exported for the tests. Made-up data, addresses at example.com.

- `POST /v2` on `api.monday.com` only. 401 without the bare token in `authorization`; 400 `API_VERSION_REQUIRED` without the version header; anything else is 404
- `DOCUMENTS`, exported: the closed set of query texts of TIMPVDS02, by name; this step writes them out. The body must be exactly `{ query, variables }`, the query one of them character for character, the
  variables those it declares, of the right kinds. `posts[].allows` is that same check, so a changed document, a third member and a mutation are refused. `paths` is empty
- It does what the vendor does where a reader goes wrong, judging by the text of the document: multi-level boards are hidden unless `hierarchy_types` names them, their lower levels without `allItems`; inactive users are hidden unless asked for; `text` and `value` are null for `board_relation`,
  `dependency`, `subtasks` and `mirror`; a status with rollup is a `BatteryValue` for leaf and parent, and every column with rollup is absent without `CALCULATED`; `items(ids:)` gives 25 unless `limit` is asked, and refuses 101 ids; `items_page` of a sub-item board is `InvalidArgumentException`
- Subitems, by switches of the world: a nested list cut at a number the test sets, **without a word**, while `subitems_ids` stays whole; `subitems` null for some parents beside `FIELD_LIMIT_EXCEEDED` when more parents than a test sets are asked
- A cursor belongs to one board or one group and dies 60 minutes after its first request (a test can move the fake's clock). Errors come inside a 200, with `extensions.code`. `complexity` and the two `RateLimit` headers are given; a test can set the cost of a row and the budget
- **Boards.** One large classic board of at least 1,601 items: the source asks 100 first and then 500, so that is a first page, **three full pages of 500** and a rest (Q40.291). About ten real boards in all, since the kit runs nearly every case over every object: a multi-level one with three levels,
  a private one, one whose subitems stand on a hidden board, one with three groups. Boards of type `document` and `custom_object` and archived ones fill the list to more than one page of 100; they are no objects. Users: more than one page of 500
- Every column type of section 5 of the note is on a small board, with empty values, a long text, odd letters, `|` in a label, options whose `id` and `index` differ, links to one and to two boards and to a sub-item board, a team and a person of the same id, rows with one time stamp
- **Keep the rows of the largest board lean**, about 200 characters of JSON: the kit's `too-many-rows` repeats the first list of an answer (`boards`) 3,001 times, and a text past 536 million characters cannot be made
- `changes: 'full'` everywhere, `paging: 'cursor'`; `raw`: `id`, `name`, column `name`. `offsetLists: ['users']`: the kit finds paging by number only in the query of an address. `asked(req)` reads `variables.limit` of the documents that give rows. `edit` writes in the form of the document asked, subitems too
- World: `addField`, `deleteRow`, `expireCursors` of the kit; and for later steps a board that goes, is archived, or is added at the front; a column of a board **or of its sub-item board** removed, archived or of another type; a renamed label; a row moved between groups; a group added, removed

## Done when

- describes `documents` (the three refusals), `sign-in`, `boards`, `items`, `groups`, `links` (the four nulls), `subitems` (refused board, null list, cut list), `levels` (leaf and parent of every kind with rollup), `users`, `changes` (each item has its `updated_at`), `limits`, `world`, `edit`
  in monday-fake.test.ts pass
- the report has a table: each behaviour above, its row in VENDOR_FACTS.md, or "assumed" where no page says it
- the test type check and the three phases pass

## Out of scope

The connector, the source. No failing test is committed: the kit's cases wait for the source.
