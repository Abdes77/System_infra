# TIMPVJS07 · The source `jobber`, second half: long lists, what changed, the kit

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs these, and so do you before you report:
- `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS07`
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS07`
- `node autobuild/steps/timpvj-checks.mjs figures`
- `pnpm test packages/server/test/connectors packages/api-contract packages/config packages/i18n`
- `node autobuild/steps/timpvj-checks.mjs full TIMPVJS07`
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`

`tests` wants a passing test in every describe named under "Done when", in the file it belongs to and named exactly so, and none failed, skipped or todo.
autobuild/steps/timpvj-checks.mjs is the orchestrator's: a check in it that is wrong is reported, not changed.
Write the report first, then run the commands that read it (`full`), and correct the report if one fails. This is the named exception to builder rule 13; after them change nothing.

**The full run.** When all of that passes, run `pnpm verify` **once, last, in the background, to its end**, with nothing beside it: 20 to 70 minutes here,
so never stop it for its time. Right before it: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `vacuum analyze` on erp_test. Then
`cp .tmp/verify/vitest.json .tmp/jobber-verify-TIMPVJS07.json`, and `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. This run also covers TIMPVJS01 to TIMPVJS06, which had none.
The gate reads the copy: every test file of the suite, none failed, begun after the last change of any code file of the track. So change nothing after it.
Red only in files outside the track: run those files alone up to three times and write down what came out. If they pass alone, one more whole run as
`taskset -c 0-2 pnpm verify`, both runs named. Red again: `STATUS: BLOCKED` with the files, the runs and whether they touch what this track changed. Loosen no test and raise no limit.

**Orchestrator**, on a BLOCKED that is red only outside the track: `replan`, not `retry` (a second BLOCKED of the same step blocks it and every step after it). Move the check `full` to TIMPVJS08 (its
run then covers this step too), take it out of this step's checks and this paragraph's command list, and let the step pass on the rest. A test that is red on `origin/main` too, shown in a worktree of it, is recorded as a finding in the report, for the closing report.

**Reviewer** (an agent that did not see the work). Run the step's tests yourself and try to break them, with a throwaway test that you delete after. Look above all for a row that can be lost without a word: at a page end, at the end of a nested list, at equal times.
After a change of yours: the gate's commands above. No new full run: a later one covers it. Name each code file you changed, with its whole path, in your report.

## Outcome

Quote lines and client notes arrive whole, a second read gives what changed, and every case of the kit passes.

## Read

- autobuild/reports/TIMPVJS01.md ("Jobber facts", "Fields built") and TIMPVJS02.md ("Documents") hold every name, path and number of Jobber with its origin. This brief repeats what
  autobuild/JOBBER_FACTS.md settled; where it differs from a report, **the report wins**, and the difference goes into yours. None of it was confirmed on a current page of Jobber's
- docs/design/part-40-sources.md section 4; packages/server/src/intake/sources/jobber.ts, jobber-fields.ts, run.ts (codes, judging, slice); pipedrive.ts, `deal_products` (the nearest pattern)
- packages/server/test/intake/sources/fakes/jobber.ts, cases.ts, cases-extra.ts, kit.ts

## Owns

- packages/server/src/intake/sources/jobber.ts and packages/server/test/intake/sources/jobber.test.ts
- repairs with a test each in jobber-fields.ts, the connector and the two fake files, named under `Changes to earlier steps:`; `- TIMPVJS07:` lines in docs/DECISIONS.md

## Do not change

The runner, the kit, its cases, the other sources. A case that cannot hold for Jobber is written in the report, not worked round. Under docs/ only what "Owns" names. docs/HUMAN_TODO.md and docs/THREAT_MODEL.md are protected, whatever a house rule says: what belongs there goes into your report, for TIMPVJS10.

## Interfaces

`objects` now names all ten, with the `changes` of `OBJECTS`. All rules of TIMPVJS06 on cursors, rows, failures and notices hold here too.

**`quote_lines` and `client_notes`**: cursor `{ next?, total, seen, more? }`. A page of parents gives the first 20 lines (10 notes) of each; a parent with more goes into `more` as `[id, cursor]`. The following pages read `import_rest` for the first of `more`, one call each, until none is left; only then
the next page of parents. At the end of all parents `more` is still read.
- Parents asked: `ceil(size * 0.4)` quotes, `size` clients, so size 1 still moves on. `import_rest` asks `min(20, size)` lines, `min(10, size)` notes: with a constant number the runner's halving after `too_large` would change nothing and the object would stop
- `total` and `seen` count parents. A `gone` parent is dropped and counted (`parent_gone`). A cursor that would pass 65,536 characters is `too_large`, so that fewer parents are asked
- a parent without an id, or with one that does not fit the connector's pattern when more must be read, is `bad_answer`
- a line that comes twice in one answer is one row, `row_repeated`. One that comes again in a later answer is handed on again: this source holds no memory of ids over pages. The caller stores rows by their id, so it is kept once; say so in the head

**What changed.** For clients, requests, quotes and invoices: ask from one second before `since.at` (one source says the filter leaves out the very moment) and leave out what is older than `since.at`; equal is kept. Jobs: `newest_first`, pages until the first row **older** than `since.at`; equal ones are kept, also over a
page's end; a row without a readable time is kept and ends nothing. A row out of order before the end is judged by itself. A job that changes during the read moves to the front and comes with the next read, whose `since` lies before this one's start: say so in the head. The others are `full`.
Jobs read this way stop early on purpose, so `seen` is not held against `total`. Instead the cursor keeps the **last** `total`: a later page with a smaller one gives `rows_fewer` with the difference, because a job deleted between two pages may have hidden a changed one, and the next `since` is later. A job made in the same
moment can hide the difference: say so in the head.

## Done when

- `sourceCases(source, jobberFake)` passes: every case of cases.ts and cases-extra.ts; `figures` shows 0 missing, repeated, badRequests, badBuilds and found
- describe `reading`: expected cells typed by hand, not taken from the source; every standard column has its path in the connector's document, so none is always empty; every request's `query` is in the connector's set, for all ten objects
- describe `long lists`: 0, 20, 21 and 47 lines, a long quote last on a page and last of all, a stop between any two calls, a parent gone in the middle, `repeatLine`; **a page of parents too large at every size down to 1; the size lowered while `more` is not empty; a queue that would pass 65,536 characters; `import_rest` too large at 20 and passing at 5**
- describe `what changed`: equal times on both sides of a page's end, a row 1 ms older, a job without a time, a filter that takes the moment and one that does not
- describe `rows lost`: with `shift()`, a parent deleted between two pages gives `rows_fewer`, and so does a job deleted between two pages of a read of changes, but no such notice without a deletion; the sums of `notes_not_read` and `lines_not_read` reckoned by hand
- the describes of TIMPVJS06 still pass; the type check and the phases; last, the full run

## Out of scope

Staging, the profile of Jobber (TIMPVW), notes of other objects than clients, files, screens.
