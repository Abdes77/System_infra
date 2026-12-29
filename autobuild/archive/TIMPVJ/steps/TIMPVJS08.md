# TIMPVJS08 · Harden: connector and source read as an attacker would

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs these, and so do you before you report:
- `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS08`
- `node autobuild/steps/timpvj-checks.mjs harden` (after `tests`, whose results it reads)
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS08`
- `node autobuild/steps/timpvj-checks.mjs figures`
- `pnpm test packages/server/test/intake/sources packages/server/test/connectors`
- `node autobuild/steps/timpvj-checks.mjs full TIMPVJS08`
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`

`tests` wants a passing test in every describe named under "Done when", in the file it belongs to and named exactly so, and none failed, skipped or todo.
autobuild/steps/timpvj-checks.mjs is the orchestrator's: a check in it that is wrong is reported, not changed.
Write the report before the full run, without its line `Verify:`, and run `harden`, which reads it. After the full run add the line and run `full`, which reads both and the copy. Correct the report if one fails. This is the named exception to builder rule 13; after them change nothing.

**The full run.** When all of that but `full` passes, run `pnpm verify` **once, last, in the background, to its end**, with nothing beside it: 20 to 70 minutes here,
so never stop it for its time. Right before it: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `vacuum analyze` on erp_test. Then
`cp .tmp/verify/vitest.json .tmp/jobber-verify-TIMPVJS08.json`, and `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. 
The gate reads the copy: every test file of the suite, none failed, begun after the last change of any code file of the track. So change nothing after it.
Red only in files outside the track: run those files alone up to three times and write down what came out. If they pass alone, one more whole run as
`taskset -c 0-2 pnpm verify`, both runs named. Red again: `STATUS: BLOCKED` with the files, the runs and whether they touch what this track changed. Loosen no test and raise no limit.

**Orchestrator**, on a BLOCKED that is red only outside the track: `replan`, not `retry` (a second BLOCKED of the same step blocks it and every step after it). Move the check `full` to TIMPVJS09,
whose run covers this step too, and let the step pass on the rest. A test that is red on `origin/main` too, shown in a worktree of it, is recorded as a finding in the report, for the closing report.

**Reviewer** (an agent that saw neither this step nor the build; it stands in for the Fable review of a sign-in). Read the entry of the sign-in, the connector and the source first and the report after. Run the tests, follow each call to everyone who can make it, feed each rule an input it was
not written for, and plant faults one at a time (a check taken out, a queue forgotten, an error list ignored): each must turn a test red. Say what you ran, read and tried. After a change of yours: the gate's commands above but no new full run, TIMPVJS09 has one; name each code file you
changed, with its whole path. Hold each number of each row under `## Looked at` against its test: the command `harden` only looks whether a named test passed, not whether it shows the attack. Complete the line in autobuild/FABLE_OWED.md with your verdict.

## Outcome

Someone with a Jobber account and with names, notes, ids and cursors of their own choosing gets nothing but wrong text into a table. What was found is repaired, each with a test.

## Read

- docs/design/part-40-sources-review.md section 1 (V1 to V11); docs/design/part-40-sources.md sections 4, 5, 10; docs/THREAT_MODEL.md "Data from a connected platform (track TIMPV1)" and the rows on connectors and OAuth
- connectors/types/jobber.ts, intake/sources/jobber-fields.ts, jobber.ts and run.ts; the Jobber tests and fakes; packages/server/test/intake/sources/harden.test.ts (the pattern; what it shows of the runner is not shown again)
- autobuild/reports/TIMPVJS05.md and TIMPVJS05.review.md; autobuild/steps/TIMPVJS04.md to TIMPVJS07b.md (TIMPVJS05b among them); autobuild/reports/TIMPVJS01.md "Not confirmed"

## Owns

- packages/server/test/intake/sources/jobber-harden.test.ts (new); repairs with a test each in the three Jobber files of src (connectors/types/jobber.ts, intake/sources/jobber-fields.ts and jobber.ts), the two fake files and the Jobber tests (jobber-connector.test.ts among them)
- one line in autobuild/FABLE_OWED.md: `| TIMPVJ | TIMPVJS08 (review) | independent review of the sign-in entry of jobber (review runs on Opus at high) | |`, its last cell for the reviewer's verdict and the orchestrator's commits. **This is the named exception to builder rule 11**
- `- TIMPVJS08:` lines in docs/DECISIONS.md

## Do not change

The runner, the kit, connectors/call.ts and oauth/, tools/checks. A fault there is written in the report for the orchestrator, with file and line. Under docs/ only what "Owns" names. docs/HUMAN_TODO.md and docs/THREAT_MODEL.md are protected, whatever a house rule says: what belongs there goes into your report, for TIMPVJS10.

## Interfaces

Look at each row, try it, and give the report a table `| J1 | what was tried | what shows it |`, J1 to J16. What shows it is a describe `J1` in jobber-harden.test.ts, or a test that exists already, as `` `jobber-connector.test.ts > <describe> <title>` `` (joined by one space as in vitest's JSON; shorten the name before a `|`): write nothing twice.
- The second cell lists every attack of the row as `(1) ...`, `(2) ...`. The third names the test for each number, `(1) ...`, or says `(2) not tried: <why>`. No `|` inside a cell: write "a pipe". A test that would still pass with the check taken out does not count
- A test another row names already is named again only with the words `as in J3: <why>`
- Only the Jobber test files, `registry.test.ts` and `contract.test.ts` count in that form. A test of main such as `oauth-refresh.test.ts` or `harden.test.ts` is named in words, and the row still needs a Jobber test

- J1 requests: no input, answer or cursor changes the host, path, header or text of a document; a document with text in it that looks like a variable; `{{secret:oauthAccessToken}}` in every input and id; `query`, `variables`, `operationName` and `extensions` as input names; a 307 to another path makes no second request
- J2 cursors changed by hand: another object, another `since`, a queue of 10,000 parents, a foreign id in `more`, `total` and `seen` that are negative, huge or text, `__proto__`, valid JSON of another source; a second made-up account (another id in the fake) signed in on the same connection after page 1: `askSource('account')` gives the other id, which TIMPVW relies on (Q40.339), and what the old cursor then gives is written down, not expected by a test; none holds a name or a text of the customer's
- J3 errors in a good answer: rows beside an error, an empty list of errors, errors that are no list, a code in another case, a customer's own text with "hidden due to permissions" in it (must not stop a read), an error on a later page
- J4 answers of the wrong kind at every member that is read: missing, null, number for text, list for object, 1e308, deep, empty; 204 and 304 in the middle of every kind of read. Named repair: `userOf` sets `active` from the list a user came in, though the row's own `status` is asked for. If Jobber ignored the filter (F13, not confirmed), every user would come out inactive without a word. `ACTIVATED` or `DEACTIVATED` in `status` decides, anything else leaves it to the list
- J5 reads that never end: new cursors for ever, `hasNextPage` for ever in one nested list, a parent whose list grows, two cursors in turn: each ends with a code or by the runner's limits, the questions `fields` and `users` by the source's own; how many calls it took. Two cursors in turn **with** rows end in `read` only at the runner's `objectRows`, as `too_many_rows`: a known limit, no repair here, since an end reckoned from `totalCount` would cut an honest read whose sum is too small
- J6 rows lost without a word: a row deleted, added or changed between any two calls of each kind of read, with ordinary cursors and with `shift()`; one joins and one leaves in two gaps, and in one; what is missed then, with or without `rows_fewer` or `rows_moved`, is said in `Known limits:`. Neither notice on unchanged data, a line given twice included. Named repair here too: an empty 204 or 304 to the very first question of `users` ends the read today and passes over every deactivated user without a word (TIMPVJS06.review.md); for `users` it is `bad_answer`, with a test in jobber-harden.test.ts.
  Second named repair, `fields`: with more than 50 definitions of one kind, one deleted or added between two pages loses or doubles another without a word, and where names repeat a value then stands in the wrong column (tried). `fieldsIn` of the connector drops the `totalCount` its document asks for: hand it on as for the lists, keep it in the
  cursor of `fields`, and answer `cursor_expired` when a later page of the same kind has another sum (not for `team`). A kind that ends with fewer definitions than its sum gives a notice `rows_fewer` with the difference, never a code, which would repeat for ever. Tests: a deletion, an addition, a short end, and none of it on unchanged definitions at page size 50 with 120 of them.
  Known limit, shown by a test: a client already read moves behind our place, and the unchanged one after our place is passed over without a notice; only a full read brings it. The caller sees it: more rows handed on than distinct ids stored (TIMPVW).
  Tests that are missing, each seen red with a change of the source: the first list of users ends short; a user deleted between two pages of the second list at size 7
- J7 what changed: many jobs with one time over three pages; the vendor's order not by time; a time in the future; `since` in another zone
- J8 limits: numbers of the pool that are 0, negative, texts, missing, huge; throttled at every page; a wait of a day; a document dearer than the pool at size 1
- J9 sign-in: rotation with two refreshes at once, 503 at the token address, a refresh refused once (the stored token stays), an answer without a new refresh token, a lost answer after a rotation (sign in again: a known limit), scopes that write (nothing here can use them); no `scope` is sent
- J10 who can call: every operation from a data source, a scheduled import and the test button (an error inside a 200 is no success there). A workflow step can call them until TIMPVH: named under `Known limits:`, and no test expects the call to succeed; two connections of two tenants share no object or variable of a module; feature off means no call
- J11 secrets and texts: tokens in no **cell, label**, error, notice, log line, record or cursor, shown under answers that are good, in the forms the gate cleans; Jobber's own error texts nowhere. The form with JSON `\u` letters does reach cells and labels: medium, owner TIMPVG (TIMPVGS10a, not in main). It stands
  in `## Findings` as medium and under `Known limits:`; no test expects the leak
- J12 size and speed: an answer near 4 MiB, 1,000 rows of 500 columns, a cell of 100,000 characters, a custom field's 20,000 options; every regular expression of the three files on 100,000 characters under 50 ms. Processor time, best of five. `connectors/call.ts` on main is slow on many texts; TIMPVG has a faster one:
  slowness that is its is a known limit until TIMPVG merges, not a repair of yours
- J13 one fat parent, and more than 6,000 parents in a row without a line at size 1 (`bad_answer` by the runner's `EMPTY_PAGES`, a known limit; show it with the state's own counter, not with 6,000 calls): an ordinary read, a read of changes and a stop at each call around it; what is lost is in `parent_cut` and nowhere else
- J14 counts and totals: 1e300, 9e15 twice on a page, a `totalCount` that jumps between pages; every cursor the source writes is one it takes; a count that is only a notice never costs a row
- J15 names and ids: no notice, code, log line or cursor holds a name a customer typed; definitions called `__proto__`; ids that differ by U+0000 only, an id with `|`; the plain number 7 as an id gives `7` (no test catches its loss today). Beside it: `refused` without a status, on a used cursor, stays `refused` and is not `cursor_expired`
- J16 what a cell may carry into later code: `=cmd|x`, `<script>`, U+202E, U+2066, U+0007, U+2028, `javascript:` in `jobberWebUri`: unchanged in the cell, nowhere else. The CSV export quotes by the first character only (procedures/csv-import.ts): a note for TIMPVW and the screens

J13 to J16 confirm what TIMPVJS04, 06 and 07a built: name their tests first and write a describe only for what they leave open.

**Named repairs, R1 to R7.** A second security review of the connector saw each of these in a run or by reading. Repair them first. The report has `## Repairs`, a table `| R1 | what changed | the test | how it was seen red |`, the test named in the form above and, unlike there, in jobber-connector.test.ts. Refused answers go the way of `odd()`: `bad_answer`, and `invalid_answer` for the test of a connection.
- R1 `rowsOf` takes any number of rows (5,000 came through). More than `MAX_FIRST` (100) in any list, a nested one too, is refused; 100 pass
- R2 `accountIn` takes an id and a label of any length (3,000,000 characters). The id has to fit `ID`, the label at most 500 characters; a name with accents, emoji or a line break still passes
- R3 any status below 400 with a readable body counts as an answer (302 with rows). In `reading` a status other than 200 is refused; the empty 204 and 304 of the row operations stay as they are
- R4, test: "no token in an answer" shows the plain form only, since the made-up tokens have no letter that is ever written another way. Store a **refresh** token with `/`, `+` and `"` through `storeTokens` and let Jobber send it back percent-encoded, with `\/` and with `\u`: found nowhere.
  Not with the access token: its `\u` form is the known gap of TIMPVGS10a, and no test expects a leak
- R5, test: the deep answer is refused at any depth, because its `data` is a list. Put the levels inside a row (`faults.deep(jobberFake, <object>)`), and show that a row a few levels deep passes
- R6, test: "granted to nobody" looks at the description only. Also: no plan that tools/seed/platform.mjs exports holds `intake.jobber`
- R7, test: the wait of `import_fields` is only ever looked at where there is none. Add a pool with less left than the page asks for, and the number of milliseconds reckoned by hand

What was looked at and stays as it was built: the value of a LINK is not asked for, only counted; the numbers of rows asked for (100, 50, 20, 10) and the halving after `too_large`; `total` below the number of rows is no error of the connector.

**`## Shared code` in the report.** Suspicions about main's own code, from reading only. Prove or refute each with throwaway tests in packages/server/test/connectors/jobber-throwaway.test.ts, deleted before the full run. Repair nothing there, commit no test that expects a defect. A table
`| P1 | what was tried | proved, high: <what came out> | file and line, proposal |`; the third cell begins with `proved, high`, `proved, medium`, `proved, low`, `refuted` or `not tried: <why>`, the last for P3 and P8 only. `proved` always means: the fault exists. `refuted`: main behaves safely:
- P1 `oauth/refresh.ts`: every answer of the token address but 429 and 5xx marks a code-flow connection as failed until a person signs in. Try 403 and 200 with HTML, an empty 404, 401 `invalid_client` (our own wrong secret), 400 `temporarily_unavailable`, then a good answer: does the next call work without a new sign-in?
- P3 `run.ts`: the size never grows again after `too_large`: five refusals, then 163 clients; count the calls
- P4 `define.ts`: `Paged` has no `waitMs`, and `askSource` puts no end to a list
- P5 `oauth/flow.ts`, `store.ts`: a token the vendor repeats in `scope` reaches `integration_oauth`, the audit row and `connections.oauth.status`
- P6 the same: 101 scopes in a refresh answer throw after the old token is dead. Is the connection signed out at the next refresh?
- P8 `call.ts`: a token refreshed between reading the box and sending: is a 401 `signed_out` though a good token is stored?
- P1, P5 and P6 were proved on 25 December 2026 with 15 throwaway cases end to end: autobuild/wip/TIMPVJ-shared-proof/shared-proof.md (test, output and a tried repair beside it). Read it, judge its severity yourself, quote it in the three rows with that path; do not build the tests again unless you doubt a line
- P14 `oauth/revoke.ts`, `store.ts`: the audit row of a removal says `none` for a grant that lives on at Jobber. Also remove the connection while a page, and while a refresh, is being answered: an error thrown, or a row, box or token left, is a second fault, named in the same row
- P15 `call.ts` (the output of `read` through `cleanJson`): for a connection that signs in, the search for secrets is built anew for every text, on the one thread. **Measured already, medium**: 100 clients (0.17 MiB) 153 to 175 ms, 4 MiB of small texts 23 to 59 s, 0.13 s with the search built once; the review of TIMPVJS05 has 107 to 125 ms for 50 clients.
  These figures may be quoted; one throwaway run of your own through `callConnector` is enough. Owner TIMPVG, in one piece with TIMPVGS10a: cleaning the access token's `\u` form in the same place would make it slower still. J12 points here

`Known limits:` also names: a NUMERIC definition whose id ends in `_length` or `_width` makes no field, and a lone value of it falls into the column of another NUMERIC definition of the same name and unit without a word (TIMPVJS05b.review.md; Jobber's ids are thought to be base64, which has no `_`, not confirmed); another Jobber account signed in on the same connection in the middle of a read is not noticed by the source (owner TIMPVW, Q40.339: it compares `account` before each slice); two custom fields whose names are exchanged, or a second one of a name made, between `fields` and `read` put a value into the other's column without a word (F31; owner TIMPVW: it asks `fields` anew at the start of every run, one of changes too);
  `custom_value_unsure` counts what may stand wrong where the list of fields was cut at 500;
an unknown error after a used cursor starts the object anew, so a vendor that repeats it can make a read start again without end; TIMPVW must bound the restarts, those of `fields` too. An empty `assignedUsers` may be a missing scope. Removing a connection leaves the grant at Jobber.
One row or nested object the app may not read makes its whole page `not_allowed`, without a next place: that object's read stops there for good and nothing says which row it was. `parent_gone` may be a parent that is hidden, not deleted.

## Done when

- the report has `## Looked at` with rows J1 to J16, `## Shared code` with P1, P3, P4, P5, P6, P8, P14 and P15, `## Repairs` with R1 to R7, `## Findings` (severity, repair, test), `Known limits:`, `Open at high: 0`, which counts this track's own files only, and the next line `Open at high in shared code: <the P rows proved at high, or none>`
- each row has its describe or names a test that passes; every test of the two folders passes; the figures stay at 0
- autobuild/FABLE_OWED.md has the line; `vi.setConfig({ testTimeout: 60_000 })` is allowed in the new file only
- the type check, the phases; last, the full run

## Out of scope

New columns or objects; the live service; the runner.
