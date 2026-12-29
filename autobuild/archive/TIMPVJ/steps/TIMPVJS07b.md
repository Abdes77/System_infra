# TIMPVJS07b · The source `jobber`, second half: what changed, and the kit

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs these, and so do you before you report:
- `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS07b`
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS07b`
- `node autobuild/steps/timpvj-checks.mjs figures`
- `pnpm test packages/server/test/connectors packages/api-contract packages/config packages/i18n`
- `node autobuild/steps/timpvj-checks.mjs full TIMPVJS07b`
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`

`tests` wants a passing test in every describe named under "Done when", in the file it belongs to and named exactly so, and none failed, skipped or todo.
autobuild/steps/timpvj-checks.mjs is the orchestrator's: a check in it that is wrong is reported, not changed.
After the full run write the report, then run `full`, which reads it and the copy, and correct the report if one fails. This is the named exception to builder rule 13; after them change nothing.

**The full run.** When all of that but `full` passes, run `pnpm verify` **once, last, in the background, to its end**, with nothing beside it: 20 to 70 minutes here,
so never stop it for its time. Right before it: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `vacuum analyze` on erp_test. Then
`cp .tmp/verify/vitest.json .tmp/jobber-verify-TIMPVJS07b.json`, and `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. This run also covers TIMPVJS01 to TIMPVJS07a, which had none.
The gate reads the copy: every test file of the suite, none failed, begun after the last change of any code file of the track. So change nothing after it.
Red only in files outside the track: run those files alone up to three times and write down what came out. If they pass alone, one more whole run as
`taskset -c 0-2 pnpm verify`, both runs named. Red again: `STATUS: BLOCKED` with the files, the runs and whether they touch what this track changed. Loosen no test and raise no limit.

**Orchestrator**, on a BLOCKED that is red only outside the track: `replan`, not `retry` (a second BLOCKED of the same step blocks it and every step after it). Move the check `full` to TIMPVJS08 (its
run then covers this step too), take it out of this step's checks and this paragraph's command list, and let the step pass on the rest. A test that is red on `origin/main` too, shown in a worktree of it, is recorded as a finding in the report, for the closing report.

**Reviewer** (an agent that did not see the work). Run the step's tests yourself and try to break them, with a throwaway test that you delete after. Look above all for a row that can be lost without a word at equal times and at the end of a read of changes.
After a change of yours: the gate's commands above. No new full run: a later one covers it. Name each code file you changed, with its whole path, in your report.

## Outcome

A second read gives what changed, and every case of the kit passes for all ten objects.

## Read

- autobuild/reports/TIMPVJS01.md ("Jobber facts", "Fields built") and TIMPVJS02.md ("Documents") hold every name, path and number of Jobber with its origin. This brief repeats what
  autobuild/JOBBER_FACTS.md settled; where it differs from a report, **the report wins**, and the difference goes into yours. None of it was confirmed on a current page of Jobber's
- docs/design/part-40-sources.md section 4; packages/server/src/intake/sources/jobber.ts, jobber-fields.ts, run.ts (codes, judging, slice); autobuild/steps/TIMPVJS07a.md "Interfaces"
- packages/server/test/intake/sources/fakes/jobber.ts, cases.ts, cases-extra.ts, kit.ts

## Owns

- packages/server/src/intake/sources/jobber.ts and packages/server/test/intake/sources/jobber.test.ts
- repairs with a test each in jobber-fields.ts, the connector and the two fake files, named under `Changes to earlier steps:`; `- TIMPVJS07b:` lines in docs/DECISIONS.md

## Do not change

The runner, the kit, its cases, the other sources. A case that cannot hold for Jobber is written in the report, not worked round. Under docs/ only what "Owns" names. docs/HUMAN_TODO.md and docs/THREAT_MODEL.md are protected, whatever a house rule says: what belongs there goes into your report, for TIMPVJS10.

## Interfaces

`objects` now has the `changes` of `OBJECTS`: `since` for clients, requests, quotes, invoices and jobs. All rules of TIMPVJS06 and TIMPVJS07a on cursors, rows, failures and notices hold here too.

**What changed.** For clients, requests, quotes and invoices: ask from one second before `since.at` (one source says the filter leaves out the very moment) and leave out what is older than `since.at`; equal is kept. Jobs: `newest_first`, pages until the first row **older** than `since.at`; equal ones are kept, also over a
page's end; a row without a readable time is kept and ends nothing (if Jobber sorts it last, a read of changes does not reach it: say so in the head). Times are compared as moments (`Date.parse`), never as text: `.000Z` and `Z` are one moment. In every list a row without a readable time is kept. Every row of a page that came is judged by itself, also those behind the first older one: that one only means that no further page is asked. A job that changes during the read moves to the front and comes with the next read, whose `since` lies before this one's start: say so in the head. The others are `full`.
Jobs read this way stop early on purpose, so `seen` is not held against `total`. The other half of the rule of TIMPVJS06 holds: a later page with a smaller `total` gives `rows_fewer` with the difference, because a job deleted between two pages may have hidden a changed one, and the next `since` is later. A job made in the same
moment can hide the difference: say so in the head.

**A sentence of the head that is wrong, to correct first.** It says that a row passed over comes with the next read of changes. True only of the row that changed itself. If Jobber's cursor is a place in the list and a row already read moves behind our place, its **unchanged** neighbour is passed over: the sum stays, no notice
shows it (tried: 163 clients, 163 rows handed on, 162 distinct), and its old `updatedAt` keeps it out of every read of changes; only a full read brings it. Say this in the head, and add the case to its list of what no number shows.

## Done when

- `sourceCases(source, jobberFake)` passes: every case of cases.ts and cases-extra.ts; `figures` shows 0 missing, repeated, badRequests, badBuilds and found
- describe `reading`: expected cells typed by hand, not taken from the source; every standard column has its path in the connector's document, so none is always empty; the `query` of every request is the one meant for that question, not only one of the set: a read of changes of clients, requests, quotes and invoices sends only the text with `filter: { updatedAt`, one of jobs only the text with `sort: [{ key: UPDATED_AT` and exactly two requests in the kit's data; a full read sends neither
- describe `what changed`: equal times on both sides of a page's end, a row 1 ms older, a job without a time, a filter that takes the moment and one that does not; with `shift()` a job deleted between two pages of a read of changes gives `rows_fewer`; clients since 2026-03-02T08:30:00Z, client 3 touched after page 1 and client 40 deleted after page 2, give `rows_fewer` 1; a job outside the first page touched between two pages gives `rows_moved` 1; neither notice without a change; `since.at` with and without `.000`
- two tests added to the describes of TIMPVJS06 that they belong to, each seen red with the named change of the source: `insertRow('clients', 'first')` twice after page 1 gives `rows_moved` 1 (red when only the first row of the next page is looked at); in the test of pages without rows the sum falls from 5 to 4 on the empty page and gives `rows_fewer` 1 (red when it is counted on pages with rows only)
- the describes of TIMPVJS06 and TIMPVJS07a still pass; the type check and the phases; last, the full run

## Out of scope

Staging, the profile of Jobber (TIMPVW), notes of other objects than clients, files, screens.
