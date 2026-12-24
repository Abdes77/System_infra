# TIMPVDS01 · What exists, the vendor facts, and the made-up monday.com

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs the step's test, a type check of it (the
repository's typecheck leaves tests out, so run the gate's `tsc` line too) and the three phases, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`. It also reads the report: the four headings below, and at least
25 table rows under "Facts that bind the code" that name a page (`https://`), a package (`npm:`) or `not confirmed`.
No full `pnpm verify`: only test files are added, and the run of TIMPVDS02 covers them.
**Reviewer.** Open the pages behind the facts this step settled itself. No change, no run; else the step's test, the type check and the phases.

## Outcome

The values the connector and the source are built on are checked, each with its page. A fake of monday.com for the kit exists,
written before both, with what a complete read must give written out by hand. **monday.com's terms are unread.** No request to `api.monday.com` (its schema file included), no account, no key. Its public documentation may be read.

## Read

- autobuild/VENDOR_FACTS.md whole: the source of vendor values, read from the vendor's pages on 24 December 2026. Start from it; do not read again what it calls confirmed
- docs/design/part-40-vendors/monday-com.md sections 3.3 to 3.6 and 5 (VENDOR_FACTS.md wins); docs/design/part-40-sources.md sections 4 and 7
- autobuild/HARDENING_LIST.md rows 1 to 9, 12, 13, 15, 16, 24, 27 and 28: what the fake must be able to show
- autobuild/steps/TIMPVDS02.md and TIMPVDS03.md, "Interfaces" (the requests, and what must come out)
- packages/server/test/intake/sources/kit.ts lines 78 to 185 (`SourceFake` and its parts), 355 to 520 (faults), and the cases `same-columns`, `changes`, `row-deleted`,
  `too-large`, `empty-body`, `repeated-cursor`, `expired-cursor`, `never-ending`, `foreign-next`, `too-many-rows`, `row-without-id`; fakes/sample.ts as example

## Owns

- packages/server/test/intake/sources/fakes/monday.ts, packages/server/test/intake/sources/monday-fake.test.ts (both new)
- `- TIMPVDS01:` lines in docs/DECISIONS.md, under a new last section `## Final build, track TIMPVD`

## Do not change

Files of track TIMPV1 (kit, cases, runner, Pipedrive), anything under a `src` folder, the lists other vendor tracks add to.

## Interfaces

**Report**, with exactly these headings:

- `## What exists`: for each thing the track needs, the code it uses: `defineIntakeSource` and its types, `readAnswer`, `cellOf`, `choiceCell`,
  `hasOption`, `isoTime`, `joinFields`, the runner, `defineConnector`, the kit. Say what `pipedrive.ts` keeps private and a new source has to
  write itself (`fieldPage`, `notTooMany`, `DESCRIBED`, `PAGE_CHARS`). Say whether `ConnectorOperation` has a member `sources` (at planning: no, TIMPVH is not in main)
- `## Facts that bind the code`: a table fact, value, origin, for what TIMPVDS02 sends and reads. Look once more, on `developer.monday.com` only, for what VENDOR_FACTS.md calls not confirmed and the code rests on:
  the largest page of boards; the error of an expired cursor; whether a nested `subitems` list is ever cut; whether `boards(ids:)` answers for a sub-item board (the vendor's toolkit asks it for its columns);
  a filter by day on `__last_updated__` with an operator that leaves out no changed row; which date of a date value is UTC; the form of `updated_at`
- `## Not confirmed`: what no page shows, with the value built and how the live check settles it, and each page that would not open, by address (`support.monday.com` answers 403)
- `## Plan changes needed`: a fact that contradicts TIMPVDS02 or TIMPVDS03, with the wording that should replace it, or `none`. A page wins over a brief. A page that settles the filter by day belongs here: both steps are planned on `full`

**The fake** `mondayFake: SourceFake`, with a `MONDAY_TOKEN` and a function that answers one request, both exported for the tests. Made-up data, addresses at example.com.

- `POST /v2` on `api.monday.com` only. 401 without the bare token in `authorization`; 400 `API_VERSION_REQUIRED` without the version header; anything else is 404
- `DOCUMENTS`, exported: the closed set of query texts of TIMPVDS02, by name; this step writes them out. The body must be exactly `{ query, variables }`, the query one of them character for character, the
  variables those it declares, of the right kinds. `posts[].allows` is that same check, so a changed document, a third member and a mutation are refused. `paths` is empty
- It does what the vendor does where a reader goes wrong, judging by the text of the document: multi-level boards are hidden unless `hierarchy_types` names them; their lower levels are hidden without `allItems`; inactive users are hidden unless asked
  for; `text` and `value` are null for `board_relation`, `dependency`, `subtasks` and `mirror`; `items_page` of a sub-item board is `InvalidArgumentException`; with more parents than a test sets, `subitems` is null for some of them beside a `FIELD_LIMIT_EXCEEDED` error; a status
  column that is rolled up answers as `BatteryValue`; a cursor belongs to one board and dies 60 minutes after its first request (a test can move the fake's clock). Errors come inside a 200, with `extensions.code`
- Boards: one large classic board of at least 1,101 items (three pages of 500); a small one of each kind the note names (multi-level with three levels, private, one whose subitems stand on a hidden board, archived, `document`, `custom_object`); more than one page
  of boards in all (100 a page) and of users (500 a page). Every column type of section 5 of the note is on a small board, with empty values, a long text, odd letters, `|` in a label, options whose `id` and `index` differ, links to one and to two boards,
  a team and a person of the same id, and rows with one time stamp
- **Keep the rows of the largest board lean** (under about 200 characters of JSON, few columns). The kit's `too-many-rows` repeats the first list of objects of an answer, which is `boards`, 3,001 times:
  measured at planning with 210-character rows that is a text of 330 million characters, 3 s in all and 1.2 GB; past 357 characters a row the text cannot be made at all
- `changes: 'full'` everywhere, `paging: 'cursor'`; `raw`: `id`, `name`, column `name`. `offsetLists: ['users']`: the kit finds paging by number only in the query of an address, so the
  fake says it. `asked(req)` reads `variables.limit` of the documents that give rows. `edit` writes in the form of the document asked, subitems too
- World: `addField`, `deleteRow`, `expireCursors` of the kit, and for later steps: a board that goes, is archived, or is added at the front; a column removed or of another type; a renamed label

## Done when

- the four headings stand in autobuild/reports/TIMPVDS01.md, with at least 25 facts that name their origin; nothing is called confirmed that no page or package of the vendor shows
- describes `documents`, `sign-in`, `boards`, `items`, `links`, `subitems`, `levels`, `users`, `changes` (each item has its `updated_at`), `limits`, `world`, `edit` in monday-fake.test.ts pass;
  `documents` proves the three refusals, `links` the four nulls, `subitems` the refused board and the null list
- the test type check and the three phases pass

## Out of scope

The connector, the source, docs/HUMAN_TODO.md (TIMPVDS05 writes it from "Not confirmed"). No failing test is committed: the kit's cases wait for the source.
