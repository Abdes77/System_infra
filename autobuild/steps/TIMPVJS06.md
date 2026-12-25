# TIMPVJS06 · The source `jobber`, first half: plain lists, users, fields, failures, waits

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs these, and so do you before you report:
- `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS06`
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS06`
- `pnpm test packages/server/test/intake/sources packages/server/test/connectors`
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`

`tests` wants a passing test in every describe named under "Done when", in the file it belongs to and named exactly so, and none failed, skipped or todo.
autobuild/steps/timpvj-checks.mjs is the orchestrator's: a check in it that is wrong is reported, not changed.
No full `pnpm verify` here: the run of TIMPVJS07 covers this step.

**Reviewer** (an agent that did not see the work). Run the step's tests yourself and try to break them, with a throwaway test that you delete after. Look above all for a row that can be lost without a word at a page end.
After a change of yours: the gate's commands above. No new full run: a later one covers it. Name each code file you changed, with its whole path, in your report.

## Outcome

Clients, properties, requests, quotes, jobs, visits, invoices and users of a Jobber account arrive as tables, whole, however often the read is stopped.

## Read

- autobuild/reports/TIMPVJS01.md ("Jobber facts", "Fields built") and TIMPVJS02.md ("Documents") hold every name, path and number of Jobber with its origin. This brief repeats what
  autobuild/JOBBER_FACTS.md settled; where it differs from a report, **the report wins**, and the difference goes into yours. None of it was confirmed on a current page of Jobber's
- docs/design/part-40-sources.md section 4; packages/server/src/intake/sources/define.ts, run.ts (codes, judging, slice) and pipedrive.ts from "the cursor" on
- packages/server/src/intake/sources/jobber-fields.ts, packages/server/src/connectors/types/jobber.ts, packages/server/test/intake/sources/fakes/jobber.ts and kit.ts; autobuild/steps/TIMPVJS07.md "Interfaces" (what the next step adds to this file)

## Owns

- packages/server/src/intake/sources/jobber.ts and packages/server/test/intake/sources/jobber.test.ts (new); one line each in intake/sources/index.ts (`import './jobber.ts';`) and in `KEYS` of packages/server/test/intake/sources/registry.test.ts
- repairs with a test each in jobber-fields.ts, the connector and the two fake files, named under `Changes to earlier steps:`; `- TIMPVJS06:` lines in docs/DECISIONS.md

## Do not change

The runner, the kit, its cases, the other sources. Under docs/ only what "Owns" names. docs/HUMAN_TODO.md and docs/THREAT_MODEL.md are protected, whatever a house rule says: what belongs there goes into your report, for TIMPVJS10.

## Interfaces

`defineIntakeSource`: key `jobber`, kind `field_service`, connectors `['jobber']`, the four `import_*` operations, no params, pace `{ pageSize: 50, maxCalls: 1, minIntervalMs: 150, timeoutMs: 10_000 }`, `account`, `objects`, `fields`, `read`, `users`. No `pipelines` (Jobber has fixed
statuses only) and no `files`. `objects` makes no call: `label` the key, `count` null. **In this step it names eight objects, all `full`**, and a read with `since` reads everything; TIMPVJS07 adds `quote_lines` and `client_notes` and turns five to `since`. So the source says the truth at every commit.

**Cursors** are this file's own strict JSON, checked at each use; anything else is `cursor_expired` without a call. Each holds the `since` it was made for, and another one is `cursor_expired`.
- a list: the vendor's cursor, `total` (`totalCount` of the **first** page) and `seen` (rows Jobber gave so far). `users`: also which state (ACTIVATED, then DEACTIVATED), each with its own total. `fields`: which kind of custom field and the cursor
- **Rows passed over.** Whether Jobber's cursor is a place in the list is not known (F10). If it is, a row deleted during the read makes the next page pass over another one, and nothing in the answer says so. So at the end of a list with `seen` below `total`: notice `rows_fewer`, with the object and the
  difference. The row may also just have been deleted; the head of the file says both, and that a row that changes during the read may move and comes with the next read of changes (visits, properties and users: with the next full read)
- the end is `next` missing. A page with fewer rows than asked, or with none and a next place, goes on

**Rows.** An id twice on one page is one row, the later one, counted (`row_repeated`). More rows than asked for is `bad_answer`, looked at before cells are made. An empty 204 or 304 is the end
only on a first page; after a cursor it is `bad_answer`. The place just used, given again as the next one, is `bad_answer`. The columns are those of the saved fields, whatever Jobber has added since.

**Failures.** After a used cursor, `refused` (in a good answer, or 400) is `cursor_expired`: how Jobber refuses a used cursor is not confirmed. Used cursor means that **this very request carried a cursor of Jobber's**. A page that begins a new list inside the read (DEACTIVATED, the next kind of field) passes `refused` on: as
`cursor_expired` it would start the read again without end. Every other code passes on, `unavailable` too: it must not start the object anew. `not_allowed` stops the object, never an empty list.
`too_large` for the cost comes from the connector and halves the size. `waitMs` passes on.

**Notices** of a page: those of `noticesOf`, `row_repeated`, `rows_fewer`, and `version_old` (count 1, no object) on the first page of a read whose answer has `old`. With the first page of `fields`: `currency_unknown` where there is money, the number of money columns.

**`fields`**: standard ones first, then the six kinds of custom fields, one call a page; requests and visits make no call. For `users` the same six calls with `team`: no field, but `custom_fields_not_read`, object `users`, the number of definitions on each page that has any
(no source shows custom values on a `User`, F32). A `team` call that answers `refused` or `not_allowed` gives the notice `custom_fields_hidden`, object `users`, count 1, once, asks no further kind and leaves the standard fields: `TEAM` is known from the 2022 schema only, and a count must not stop an object.
**`users`**: both states, `active` for ACTIVATED, `role` `owner`, `admin` or null.

The head of the file says what is not confirmed and what follows if it is wrong, above all F12: if a list leaves archived rows or leads out without a filter, they are missing here until the live check shows it. The bare words deal, contact, company and companies are refused in src.

## Done when

- describe `plain lists`: each of the eight objects read whole and stopped between any two pages; the columns typed by hand; the `query` of **every** request the fake received is in the set the connector exports; with `shift()` a row deleted between two pages gives `rows_fewer`, and without a deletion there is none
- describe `users`: both states, more than a page; describe `fields`: every kind, the notices, a definition added between two reads, a custom field named `title` whose values stand in its own column `title_2`, a `team` call refused and one hidden
- describe `failures`: every code on a first page and later; `refused` at the first page of DEACTIVATED and of the second kind of field stays `refused`; describe `waits`; `version_old` once with `oldVersion()`
- `vi.setConfig({ testTimeout: 60_000 })` is allowed in this new test file; no other limit is raised
- the type check, the tests of the two folders and the phases pass

## Out of scope

Lines, notes, reading of changes, the kit's cases (TIMPVJS07); staging, the profile of Jobber (TIMPVW), files, screens.
