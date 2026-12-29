# TIMPVJS06 · The source `jobber`, first half: plain lists, users, fields, failures, waits

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs these, and so do you before you report:
- `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS06`
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS06`
- `pnpm test packages/server/test/intake/sources packages/server/test/connectors`
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`

`tests` wants a passing test in every describe named under "Done when", in the file it belongs to and named exactly so, and none failed, skipped or todo.
autobuild/steps/timpvj-checks.mjs is the orchestrator's: a check in it that is wrong is reported, not changed.
No full `pnpm verify` here: the run of TIMPVJS07b covers this step.

**Reviewer** (an agent that did not see the work). Run the step's tests yourself and try to break them, with a throwaway test that you delete after. Look above all for a row that can be lost without a word at a page end.
After a change of yours: the gate's commands above. No new full run: a later one covers it. Name each code file you changed, with its whole path, in your report.

## Outcome

Clients, properties, requests, quotes, jobs, visits, invoices and users of a Jobber account arrive as tables, whole, however often the read is stopped.

## Read

- autobuild/reports/TIMPVJS01.md ("Jobber facts", "Fields built") and TIMPVJS02.md ("Documents") hold every name, path and number of Jobber with its origin. This brief repeats what
  autobuild/JOBBER_FACTS.md settled; where it differs from a report, **the report wins**, and the difference goes into yours. None of it was confirmed on a current page of Jobber's
- docs/design/part-40-sources.md section 4; packages/server/src/intake/sources/define.ts, run.ts (codes, judging, slice) and pipedrive.ts from "the cursor" on
- packages/server/src/intake/sources/jobber-fields.ts, packages/server/src/connectors/types/jobber.ts, packages/server/test/intake/sources/fakes/jobber.ts and kit.ts; autobuild/steps/TIMPVJS07a.md and TIMPVJS07b.md "Interfaces" (what the next steps add to this file)

## Owns

- packages/server/src/intake/sources/jobber.ts and packages/server/test/intake/sources/jobber.test.ts (new); one line each in intake/sources/index.ts (`import './jobber.ts';`) and in `KEYS` of packages/server/test/intake/sources/registry.test.ts
- in the fake: `insertRow(object, 'first' | 'last')`, a new row before or behind all others of a list, for the tests below and those of TIMPVJS07a, with a test in jobber-fake.test.ts; the expected rows, ids and notices of the fake stay as they are
- repairs with a test each in jobber-fields.ts, the connector and the two fake files, named under `Changes to earlier steps:`; `- TIMPVJS06:` lines in docs/DECISIONS.md

## Do not change

The runner, the kit, its cases, the other sources. Under docs/ only what "Owns" names. docs/HUMAN_TODO.md and docs/THREAT_MODEL.md are protected, whatever a house rule says: what belongs there goes into your report, for TIMPVJS10.

## Interfaces

`defineIntakeSource`: key `jobber`, kind `field_service`, connectors `['jobber']`, the four `import_*` operations, no params, pace `{ pageSize: 50, maxCalls: 1, minIntervalMs: 150, timeoutMs: 10_000 }`, `account`, `objects`, `fields`, `read`, `users`. No `pipelines` (Jobber has fixed
statuses only) and no `files`. `objects` makes no call: `label` the key, `count` null. **In this step it names eight objects, all `full`**, and a read with `since` reads everything; TIMPVJS07a adds `quote_lines` and `client_notes`, TIMPVJS07b turns five to `since`. So the source says the truth at every commit.

**Cursors** are this file's own strict JSON, checked at each use; anything else is `cursor_expired` without a call. Each holds the `since` it was made for, and another one is `cursor_expired`.
- a list: the vendor's cursor, `total` (`totalCount` of the **last** answer), `seen` (rows Jobber gave so far, those left out for their age and a repeated one included, since Jobber's sum counts it too) and `last` (below). `users`: also which state (ACTIVATED, then DEACTIVATED), each with its own total. `fields`: which kind of custom field and the cursor
- **Questions have no end of their own in the runner** (its limits hold for `read` only). So the cursors of the questions `fields` and `users` also count their pages: past 200 pages of `fields` or 1,000 of `users` it is `bad_answer`. New cursors for ever, or two in turn, end there
- every cursor this file writes is one it takes: the check of an answer's numbers and that of a cursor are the same function
- **Rows passed over.** Whether Jobber's cursor is a place in the list is not known (F10). If it is, a row deleted during the read makes the next page pass over another one, and nothing in the answer says so. So every page whose `totalCount` is smaller than the one before gives `rows_fewer`, the object and the
  difference, at once, and the end of a list gives it once more when `seen` is below the last `total`. The first page's number alone is not enough: a row that joins in one gap hides one that is deleted in the next. One that joins and one that goes in the **same** gap hide each other all the same: say so in the head. The row may also just have been deleted; the head of the file says both, and that a row that changes during the read may move and comes with the next read of changes (visits, properties and users: with the next full read)
- **Rows that moved.** `last` is the cleaned id of the last row Jobber gave. When the next page holds that id again, the list moved while it was read (a row was added or changed before our place), and another may have been passed over: notice `rows_moved`, the object, count 1. An answer without rows keeps `last`; a new list (DEACTIVATED) begins without it.
  Only rows of the lists themselves are compared, never the lines or notes inside one, and a row twice on one page is `row_repeated` and nothing else: on an account that does not change there is no `rows_moved`. The head says that rows of one time may come in another order on the next page, which no number shows
- a user whose state changes between the two lists can stand in neither, or in both: no number shows it, the next full read does. Say so in the head
- the end is `next` missing. A page with fewer rows than asked, or with none and a next place, goes on

**Rows.** An id is cleaned with `cleanText` first, as the runner does after us, and one that is then empty is `bad_answer`: else `a` and `a` with U+0000 are two rows here and one id to the caller. An id twice on one page is one row, the later one, counted (`row_repeated`). More rows than asked for is `bad_answer`, looked at before cells are made. An empty 204 or 304 (`empty`, without `total`) is the end
only as the answer to the very first question of a read or a list, where **our own** cursor is `null`. Everywhere else it is `bad_answer`, also where the request carries no cursor of Jobber's: the first page of DEACTIVATED, the next kind of field. The place just used, given again as the next one, is `bad_answer`. The columns are those of the saved fields, whatever Jobber has added since.

**Failures.** After a used cursor, `refused` (in a good answer, or 400) is `cursor_expired`: how Jobber refuses a used cursor is not confirmed. Used cursor means that **this very request carried a cursor of Jobber's**. A page that begins a new list inside the read (DEACTIVATED, the next kind of field) passes `refused` on: as
`cursor_expired` it would start the read again without end. Every other code passes on, `unavailable` too: it must not start the object anew. `not_allowed` stops the object, never an empty list. It also comes when **one** row or nested object of a page is hidden beside good ones: the answer has no next place then, so the read of that object ends there for good, and nothing says which row it was. The head and the report say so (a known limit for TIMPVJS08).
`too_large` for the cost comes from the connector and halves the size. `waitMs` passes on in `read` as it came, up to a day, with a page without rows too: the runner adds up the waits and ends them; the answers of `fields` and `users` have no member for it (`Paged` in define.ts), so there a spent pool is `rate_limited` at the next call. Say so in the head and in the report.

**Notices** of a page: those of `noticesOf`, `row_repeated`, `rows_fewer` and `rows_moved` (each with the object, no column), and `version_old` (count 1, no object) on the first page of a read whose answer has `old`. With the first page of `fields`: `currency_unknown` where there is money, the number of money columns.

**`fields`**: standard ones first, then the six kinds of custom fields in the order `TEXT`, `NUMERIC`, `TRUE_FALSE`, `AREA`, `DROPDOWN`, `LINK`, one call a page; requests and visits make no call. For `users` the same six calls with `team`: no field, but `custom_fields_not_read`, object `users`, the number of definitions on each page that has any
(no source shows custom values on a `User`, F32). A `team` call that answers `refused` or `not_allowed` gives the notice `custom_fields_hidden`, object `users`, count 1, once, asks no further kind and leaves the standard fields: `TEAM` is known from the 2022 schema only, and a count must not stop an object.
A definition without an id (empty after `cleanText`, or an entry that is `null`) makes the page `bad_answer`, as a row without an id does: its values name their definition by the label only and would fall to another of that name. Not for `team`, which is only counted.
**A custom value carries the name of its definition, not its id (F31)**, so `read` cannot see that a definition was renamed or a second one of its name added since `fields` was asked, and no notice can say it. Asking the definitions again before each read was weighed and left out: five calls more for every object and read,
and a rename during the read would still pass. The head of the file says it, and what follows for the caller (TIMPVW): ask `fields` anew at the start of every run, one of changes too, and never use a list saved by an earlier run.
**`users`**: both states; `name` is `name.full`, else first and last name joined by a space, else `''` (the runner refuses `null`, and one user without a name would end the whole list), `email` is `email.raw` or null, `active` for ACTIVATED, `role` `owner`, `admin` or null.

The head of the file says what is not confirmed and what follows if it is wrong, above all F12: if a list leaves archived rows or leads out without a filter, they are missing here until the live check shows it. The bare words deal, contact, company and companies are refused in src.

## Done when

- describe `plain lists`: each of the eight objects read whole and stopped between any two pages; the columns typed by hand; the `query` of **every** request the fake received names the list that was asked for, with no filter but the state of users and no sort (that it is one of the connector's set proves nothing: the connector sends no other); two ids that differ by U+0000 are one row and `row_repeated`; with `shift()` a row deleted between two pages gives `rows_fewer`; a client that joins behind the last after page 1 and client 40 deleted after page 2 give `rows_fewer` 1; a client that joins before the first after page 1 gives `rows_moved` 1; unchanged, neither is given for any object at the page sizes 1, 7 and 50
- describe `users`: both states, more than a page, a user whose `name` is `null` and one whose `name.full` is, new cursors for ever and two in turn (ask with `askSource` in a loop of your own: `tryAll` gives up after 60 pages, and for 1,000 begin with a cursor whose count of pages is near the end); describe `fields`: every kind, the notices, a definition added between two reads, a definition without an id, `fields` asked again after two definitions exchanged their names (each value stands in its own column) and after a second one of a name was added (no value of that name is placed, each is counted), a custom field named `title` whose values stand in its own column `title_2`, a `team` call refused and one hidden, new cursors for ever and two in turn (as for `users`; `edit` of the fake does not touch definitions, so write these answers by hand)
- describe `failures`: every code on a first page and later; `refused` at the first page of DEACTIVATED and of the second kind of field stays `refused`, and an empty 204 at either is `bad_answer`; the same `next` for ever, with rows and without, ends as `bad_answer` at the second page, in `read`, `fields` and `users`; a hidden row on the second page stops the object with `not_allowed`, the first page stays; describe `waits`, one of a page without rows among them; `version_old` once with `oldVersion()`
- `vi.setConfig({ testTimeout: 60_000 })` is allowed in this new test file; no other limit is raised
- the type check, the tests of the two folders and the phases pass

## Out of scope

Lines, notes (TIMPVJS07a), reading of changes, the kit's cases (TIMPVJS07b); staging, the profile of Jobber (TIMPVW), files, screens.
