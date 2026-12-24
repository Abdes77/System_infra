# TIMPVDS03 · The source `monday`: boards, fields, reading, what changed

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check of the step's test file (the repository's typecheck leaves
tests out, so run the gate's `tsc` line too), and the three phases, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.

When all of that passes, run the full verify **once, last, in the background, to its end**, alone. It takes 20 to 40
minutes here; the gate cannot run it, so it reads the result:

```
mkdir -p .tmp && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/monday.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts > .tmp/mo-verify-TIMPVDS03.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
taskset -c 0-2 pnpm verify
```

Then `cp .tmp/verify/vitest.json .tmp/mo-verify-TIMPVDS03.json` and write `Verify: exit 0 in <s> s` at the start of a line of
your report, only if that was its exit code. The gate checks the copy: at least 63,000 tests, none failed, `monday.test.ts` in it,
begun after the first line above and after the last commit of the step before, and the shared files unchanged since. If only
tests outside the track fail, by time or load, repeat the last two commands **once** and name those tests and both runs in the
report. A second failure is reported, not repeated. Raise no limit and change no other test for it. Stop what you started.

**Reviewer.** No change, no run. A change under `intake/sources` only: the step's tests and the three phases. A change to a file
in the first line above: also a new full run, a new copy and a new line in the step's report.

## Outcome

Every active board of an account can be listed, described and read whole, and a read that cannot be whole ends with a code.
Every case of the kit passes, and KIMP20 to KIMP22 are at their targets against the fake.

## Read

- autobuild/reports/TIMPVDS01.md, TIMPVDS02.md and their reviews: their facts win over this brief; autobuild/VENDOR_FACTS.md; packages/server/src/connectors/types/monday.ts
- autobuild/SPEC.md Q40.287 to Q40.290; docs/design/part-40-sources.md sections 4 and S9 to S11; docs/design/part-40-sources-review.md section 1 (V1 to V11)
- docs/design/part-40-vendors/monday-com.md section 5 (every column type)
- packages/server/src/intake/sources/define.ts, cells.ts and pipedrive.ts (the pattern: head, `failureOf`, `notTooMany`, `DESCRIBED`, `PAGE_CHARS`, `fieldPage`, `columnsOf`); run.ts lines 600 to 655
- packages/server/test/intake/sources/fakes/monday.ts; pipedrive.test.ts lines 1 to 80; kit.ts from `SourceFake` and the cases that fail
- autobuild/HARDENING_LIST.md rows 3 to 28: suspicions to build against; rows 3, 4, 5, 7, 8, 9, 11, 12, 13 and 15 are closed here, the rest is tried in TIMPVDS04

## Owns

- packages/server/src/intake/sources/monday.ts (new; a pure part may stand in monday-cells.ts) and one line in packages/server/src/intake/sources/index.ts
- packages/server/test/intake/sources/monday.test.ts (new) and one line in `KEYS` of registry.test.ts there
- repairs of fakes/monday.ts and its test, and of connectors/types/monday.ts and its test, named in the report; `- TIMPVDS03:` lines in docs/DECISIONS.md

## Do not change

Files of track TIMPV1; the kit and its cases (a case that cannot pass is a finding in the report, never a loosened case); the shared lists of TIMPVDS02.

## Interfaces

`defineIntakeSource({ key: 'monday', feature: 'intake.monday', connectors: ['monday'], kind: 'sheet', params: [], pace: { pageSize: 500, maxCalls: 1, timeoutMs: 10_000, ... }, account, objects, fields, read, users })`. No `pipelines`, no `files`.
The code spells no vendor word for a record type (check `no-crm-code`).

**Objects.** Key: the board's id; the subitems of a classic board are an object of their own, `<parent>.<child>`, the child board taken from the parent's subtasks column. Pattern checked before any call. Label: the board's name; of subitems `<board> / <column title>`. `count` = `items_count` (subitems: null), from which the preview works out the calls.
A board listed as `sub_items_board` is no object of its own, so no row comes twice. `document`, `custom_object` and other types are left out with a counted notice. 100 boards a page; the list ends at an empty page. `too_large` gives an empty page whose cursor holds a smaller limit (50, 25, 5, 1) and the page worked out anew.

**Lists by page number** (boards, users): the cursor holds the page, the limit and the last id handed on. The next question asks page n and, as `before`, page n-1: if its last id is another one, rows have moved and the answer is `cursor_expired`.

**Fields.** First ours, column = the vendor's API key: `id`, `name`, `created_at`, `updated_at`, `group` (choice, options from the groups; not on subitems) and, for subitems and multi-level boards, `parent_item` (reference to the parent's object). Their `key` has a form no column id can have, so a column with the id `name` hides nothing. Then the columns, column = title, key = column id.
Types and shapes by the table of the note, read from the **typed** members. Settled here:

- status: option value and cell both by `index`; dropdown by `id`; an option the saved list does not know gives the row's own label and a notice; no label is an empty cell. A status that answers as a rolled-up `BatteryValue` is empty, with a notice
- timeline and week: two fields, the second named as `pipedrive.ts` names the end of a range. A date: type `dateTime`; with a time the UTC pair as ISO with `Z`, without one the plain day; a UTC pair that cannot be read empties the cell, with a notice
- links (`board_relation`, `dependency`): the ids of `linked_item_ids`, joined by `|`; `refersTo` only with exactly one target board. Never `display_value`, never `text`
- people: ids of `kind: "person"`, joined by `|`; teams and agents counted. Numbers: from the decimal text, never the float; the unit is a notice, never a guessed currency
- `mirror`, `formula`, `progress`, `button`, `auto_number`, `last_updated`, `creation_log`, `item_id`, `subtasks`: not asked for, one notice for each kind of reason with the count; `file` and `doc` the same (files are TIMPF's). An unknown type: its `text`, with a notice
- a joined cell ends after a whole id, with a notice for the rest. Maps, never plain objects, for ids from the vendor. Lengths are looked at before members; too many characters on a page are `too_large`

**Reading.** The source's cursor is its own small JSON, checked by a schema: object, vendor's cursor, time of the first request (`ctx.now`), whether all levels are asked for. It holds no text of the customer.

- another object, or 60 minutes since the first request: `cursor_expired` **before any request**. The vendor's refusal of an old cursor is `cursor_expired` too; any other 400 stays `refused`
- a multi-level board is found on the first answer: that page is given without rows and the read begins again with all levels, at the cost of one call for such a board
- each page compares the board with the question: gone is `not_found`; a saved column that is gone, archived or of another type is `cursor_expired`; a new column changes nothing
- subitems: pages of at most 100 parents (fewer when the runner lowers the size), a page of parents without subitems is an empty page. The parent's subtasks column must still name the child board of the key, else `not_found`; a subitem of another board is `bad_answer`. More than 1,000 subitems on a page is `too_large`, so the runner halves the parents.
  No page of the vendor promises that the nested list is whole, so it is compared with `subitems_ids`: ids that did not come are counted in a notice, never passed over
- an id twice on a page is one row, the later one. A cursor equal to the one just used is `bad_answer`. `waitMs` of the operation is handed on with the rows
- the first request asks for the full page. If the kit's `too-many-rows`, run alone, then takes over 1.5 s or 1 GB (the brief of TIMPVDS01 says why), ask for at most 100 rows in the first request of a board, and write it in docs/DECISIONS.md: at most one more call for a board

**What changed: `full`** for every object (Q40.289): no page of the vendor confirms a filter by day on the last update, and one that leaves out changed rows would lose them for good. Every row has `changedAt` from `updated_at`, by which the caller compares; `since` changes no request. No early stop at an older row: the vendor sorts inside each group only.

**Known limits**, in the head of the file: a board that takes over 60 minutes to read is read anew; each read of changes costs the calls of a whole read; deleted items are not named; whether `updated_at` moves with a link, a comment or a subitem; rows moved while reading; one item with over 1,000 subitems stops its object with `too_large`.

## Done when

- every case of `SOURCE_CASES` and `EXTRA_CASES` passes in `source cases: monday`, and .tmp/intake-sources/monday.json is at target
- describe `gone`: a board removed, archived or hidden between two pages, and every forged key of row 3 and crossed key of row 9, give the code and no row, never `done`
- describe `cursors`: every exchanged pair of boards and subitem objects is `cursor_expired` with no request made; the same after 61 minutes (rows 4 and 6)
- describe `lists that move`: boards and users with one removed, added at the front and reordered after page 1 (row 5; the kit does not see it for boards); `columns that change`: row 13
- describe `subitems`: a parent with 501 of them, a page whose `subitems` are null under the field limit (read again smaller, all rows once), a list shorter than `subitems_ids` (the notice); `levels`: every level once
- describe `changes`: with `since` the requests are those of a whole read and every row has its `changedAt`, also with an `updated_at` nobody can read (null); `dates`: row 11; `links`: row 7
- describes `objects`, `fields`, `cells`, `users`, `refusals` (each code of the connector, day against minute) and `notices` pass
- both registry lists have one added line; the three phases pass; last, the full run of the gate note

## Out of scope

Files, comments, the timeline and docs of monday.com; a call from TIMPVW; the runner; screens.
