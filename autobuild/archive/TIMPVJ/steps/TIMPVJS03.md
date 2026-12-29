# TIMPVJS03 · The made-up Jobber

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs these, and so do you before you report:
- `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS03`
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS03`
- `pnpm test packages/server/test/intake/sources`
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`

`tests` wants a passing test in every describe named under "Done when", in the file it belongs to and named exactly so, and none failed, skipped or todo.
autobuild/steps/timpvj-checks.mjs is the orchestrator's: a check in it that is wrong is reported, not changed.
No full `pnpm verify` here: the run of TIMPVJS07b covers this step.

**Reviewer** (an agent that did not see the work). Run the step's tests yourself and try to break them, with a throwaway test that you delete after. Ask of each answer whether Jobber may be stricter than this fake: a kind fake hides a fault.
After a change of yours: the gate's commands above. No new full run: a later one covers it. Name each code file you changed, with its whole path, in your report.

## Outcome

A fake of Jobber for the kit of the import sources, written before the connector and the source, with everything a complete read must give written out by hand.

## Read

- autobuild/reports/TIMPVJS01.md ("Jobber facts", "Fields built") and TIMPVJS02.md ("Documents") hold every name, path and number of Jobber with its origin. This brief repeats what
  autobuild/JOBBER_FACTS.md settled; where it differs from a report, **the report wins**, and the difference goes into yours. None of it was confirmed on a current page of Jobber's
- autobuild/steps/TIMPVJS04.md (columns), TIMPVJS05.md (operations), TIMPVJS06.md and TIMPVJS07a.md and TIMPVJS07b.md (reading, notices), sections "Interfaces"
- packages/server/test/intake/sources/kit.ts: `FakeObject`, `FakeWorld`, `SourceFake`, `faults`, `wholeRead`, and the cases `same-columns`, `changes`, `bad-text`, `too-large`, `empty-body`, `expired-cursor`, `never-ending`, `foreign-next`, `hostile-id`, `too-many-rows`, `row-without-id`;
  fakes/sample.ts and fakes/pipedrive.ts (the pattern); fakes/jobber-schema.ts

## Owns

- packages/server/test/intake/sources/fakes/jobber.ts and jobber-fake.test.ts (new); repairs of fakes/jobber-schema.ts, named in the report under `Schema changes:`
- `- TIMPVJS03:` lines in docs/DECISIONS.md

## Do not change

The kit, its cases and the other fakes. Under docs/ only what "Owns" names. docs/HUMAN_TODO.md and docs/THREAT_MODEL.md are protected, whatever a house rule says: what belongs there goes into your report, for TIMPVJS10.

## Interfaces

`jobberFake: SourceFake`. One entry `{ connector: 'jobber', settings: {}, secrets: {} }` (the kit signs in), one host, no `paths`, one entry in `posts`: `/api/graphql`, whose `allows(body)`
wants JSON with exactly `query` and `variables` and `checkDocument` null, whatever the text of a cursor. Everyone and every firm is invented; mail at `example.com`, phones +46 70 174 06 xx.

**Answers** come from `graphql`'s `execute` over plain objects, so a field not asked for is not there.
- 401 without a taken token. 400 without the version header or JSON. Any other path 404. A document `checkDocument` refuses: 200 with `errors` and no `data`
- a `first` above 100 is cut to 100 without a word, as Jobber does. A cursor not given for this list, filter and order: 200 with `errors`. An unknown id: null without an error. Cursors are opaque text
- `updatedAt: { after }` is **later than**, not equal. `sort` of jobs as the document asks; without it the order of making
- `extensions.cost` in every answer: `requestedQueryCost` from `costOf`, `actualQueryCost`, and the three numbers of `throttleStatus` (10,000; what is left; 500). `extensions.versioning.version` is the version asked for

**The world** has these members beyond `FakeWorld`; export `jobberWorld()` whose type shows them:
- `pool(available, maximum?)`: below the cost of a document the answer is status 200 with `errors[].extensions.code` `THROTTLED` and no rows; a pool that has room answers and says what is left. Without `pool` every answer says 10,000 less its own actual cost, and nothing is carried over to the next answer: the kit's clock is not the fake's.
  After `pool(available, maximum?)` every answer reckons from `available` in the same way, until `pool` is called again
- `hide(type, how)`: nulls or no `data` at all, **and** an error without a code, in one of the two wordings: "An object of type User was hidden due to permissions", "The field clients on an object of type Query was hidden due to permissions". `hide('User', 'silent')`: an empty `assignedUsers` and no error
- `touch(object, id, at)`: a row changes now; `addLines(quoteId, n)`; `setNotes(clientId, texts)`: the client then has these notes, so that a test can make an answer over 4 MiB; `repeatLine(quoteId)`: from now on the first line of a quote comes again in the next answer about it
- `shift()`: from now on cursors are places in the list, so a row deleted before one makes the next page pass over a row, as many GraphQL servers do
- `oldVersion()`: the answer names another version and carries a warning, `extensions.versioning.warning`
- `addField(object)`: a new custom field of kind TEXT with a value on every row; objects without custom fields do nothing and set `fixedFields` with the reason (`users`: their fields are counted, not read)

**Data**, by hand in `cells` at least once for every column of TIMPVJS04:
- 163 clients (three full pages of 50 and 13; the most rows of all objects): one with everything filled, one with nothing but an id, a company, a person without last name, two e-mails with the second primary, phones without a
  primary, 23 tags, a tag with `|`, a name of 30,000 characters with HTML, line breaks and emoji, two that are archived, a lead, an unknown `__typename` among the custom values, two custom fields of one name and kind, two of one name but different kinds, one named like a standard column (`title`), a NUMERIC with a unit and one without, one of each kind
- the first 50 clients are plain ones, under 1,300 bytes of JSON each. The one with everything filled, the one with 23 tags and the one with 30,000 characters come after them: the kit's `too-many-rows` repeats the first page to over 3,000 rows and wants `bad_answer`, not `too_large`
- `columns` holds the custom fields after the standard ones, in the order of the kinds `TEXT`, `NUMERIC`, `TRUE_FALSE`, `AREA`, `DROPDOWN`, `LINK`, with the names `joinFields` makes of them; `inputs` uses these six words. An unknown `__typename` is written into the finished answer: `execute` knows the six kinds only
- properties, requests (with a status nobody lists), visits (one with 12 assigned users, some with none, but no page of 50 where all have none), invoices (with 12 jobs, one `voided`), each at least a page and a half; users in both states, more than a page of the first
- 45 quotes: without lines, with 3, with exactly 20, with 21 and one with 47; the last quote of a page is a long one, and so is the last of all. **One line comes twice inside one answer**: one row in `rows`, 1 in the notices. No id may come in two answers of the standard data, since
  `wholeRead` of the kit fails on it; that case is `repeatLine`, tried outside the kit
- jobs: 120, five with one `updatedAt` that is the time asked for, on both sides of a page's end, one without a time, which stands first when sorted newest first and belongs to `since.ids`; notes on clients: none, 10, 11 and 25; some notes on the other objects and some lines on jobs, invoices and visits, only as counts
- `since` for clients, requests, quotes, invoices and jobs: `at` equals the time of one row, which belongs to the changes, another row is 1 ms older and does not
- `notices` are the sums TIMPVJS04 and TIMPVJS07a name for the pages of rows: `list_cut`, `unknown_choice`, `custom_value_not_read`, `custom_value_unplaced`, `notes_not_read`, `lines_not_read`, `row_repeated`. A notice about a custom field has no `column` (TIMPVJS04)

**`asked`**: the outermost `first` of a page of rows, else null. **`edit`** finds the page of rows of the request: the list, or the nested one for lines and notes. `next` writes its `endCursor` with `hasNextPage: true`; `noRows` empties
its nodes; `row` is applied to each row. The first list of objects in an answer is the rows (for lines and notes: their parents), as `too-many-rows` needs. `freeText` names every field that holds a person's text (names, titles, messages, `label`, `unit`, addresses and so on), never `__typename`, `id`, `endCursor`, `version`, `code` or a time: the kit writes text with spaces into them; `ids`: `id`.
`inputs`: for each operation of TIMPVJS05, one for every document. `raw` of each object: a text field that is always filled.

## Done when

- describes `answers`, `refusals`, `limits`, `data`, `world`, `edit`, `asked` show each rule above, with expected values typed by hand
- the largest object gives at least three full pages of 50; each column is written in at least one row; no id stands in two answers of the standard data
- the type check, the tests of the folder and the phases pass

## Out of scope

The connector, the source, running the kit's cases. No reading of the source's code: it does not exist yet, on purpose.
