# TIMPVJS07a · The source `jobber`, second half: quote lines and client notes

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs these, and so do you before you report:
- `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS07a`
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS07a`
- `pnpm test packages/server/test/intake/sources packages/server/test/connectors`
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`

`tests` wants a passing test in every describe named under "Done when", in the file it belongs to and named exactly so, and none failed, skipped or todo.
autobuild/steps/timpvj-checks.mjs is the orchestrator's: a check in it that is wrong is reported, not changed.
No full `pnpm verify` here: the run of TIMPVJS07b covers this step.

**Reviewer** (an agent that did not see the work). Run the step's tests yourself and try to break them, with a throwaway test that you delete after. Look above all for a row that can be lost without a word at the end of a nested list and when the size falls to 1.
After a change of yours: the gate's commands above. No new full run: a later one covers it. Name each code file you changed, with its whole path, in your report.

## Outcome

Quote lines and client notes arrive whole, however long one parent's list or one note is, and what cannot come is counted.

## Read

- autobuild/reports/TIMPVJS01.md ("Jobber facts", "Fields built") and TIMPVJS02.md ("Documents") hold every name, path and number of Jobber with its origin. This brief repeats what
  autobuild/JOBBER_FACTS.md settled; where it differs from a report, **the report wins**, and the difference goes into yours. None of it was confirmed on a current page of Jobber's
- docs/design/part-40-sources.md section 4; packages/server/src/intake/sources/jobber.ts, jobber-fields.ts, run.ts (codes, judging, slice); pipedrive.ts, `deal_products` (the nearest pattern)
- packages/server/src/connectors/types/jobber.ts; packages/server/test/intake/sources/fakes/jobber.ts and kit.ts

## Owns

- packages/server/src/intake/sources/jobber.ts and packages/server/test/intake/sources/jobber.test.ts
- repairs with a test each in jobber-fields.ts, the connector and the two fake files, named under `Changes to earlier steps:`; `- TIMPVJS07a:` lines in docs/DECISIONS.md, one of them: the plan has eleven steps, because TIMPVJS07 was split in two when it had grown too big

## Do not change

The runner, the kit, its cases, the other sources. A case that cannot hold for Jobber is written in the report, not worked round. Under docs/ only what "Owns" names. docs/HUMAN_TODO.md and docs/THREAT_MODEL.md are protected, whatever a house rule says: what belongs there goes into your report, for TIMPVJS10.

## Interfaces

`objects` now names all ten, still all `full`: TIMPVJS07b turns five to `since`. All rules of TIMPVJS06 on cursors, rows, failures and notices hold here too.

**`quote_lines` and `client_notes`**: cursor `{ next?, total, seen, more?, bare? }`. A page of parents gives the first 20 lines (10 notes) of each; a parent with more goes into `more` as `[id, cursor, left]`, `left` being its nested `totalCount` less the rows Jobber gave of it so far, never below 0. Each line or note gets its parent as TIMPVJS04 says. The following pages read `import_rest` for the first of `more`, one call each, until none is left; only then
the next page of parents. At the end of all parents `more` is still read.
- **Lines passed over.** Each `import_rest` lowers `left` by the rows it gave. A parent that ends with `left` above 0, on the page of parents too, gives `rows_fewer`, with the object and `left`: if Jobber's cursor is a place, a line deleted in between hides another one. The total of `import_rest` itself would not show it
- Parents asked: `ceil(size * 0.4)` quotes, `size` clients, so size 1 still moves on. `import_rest` asks `min(20, size)` lines, `min(10, size)` notes: with a constant number the runner's halving after `too_large` would change nothing and the object would stop
- **One fat parent does not end the object.** The runner stops at `too_large` with size 1, and 10 notes of 420 KB are enough for it. So at size 1 the source does not hand `too_large` on for a page of parents: it answers a page without rows whose cursor has `bare: true` and the same place. The next call asks that place with `ids_only`, and the
  parent goes into `more` as `[id, null, null]`, read from its first row by `import_rest`, one row a call, the first of which gives `left` its number; then `bare` is gone. `import_rest` that is `too_large` at size 1 is one row bigger than an answer may be: the parent leaves `more`, notice `parent_cut`, count 1, and the read goes on. Only `too_large` of the `ids_only` page itself passes on
- the size does not grow again in that read (the runner's rule, not ours), so at size 1 more than 6,000 parents in a row without a line or note end the object with `bad_answer` (`EMPTY_PAGES` in run.ts). Say both in the head, and name the second in the report as a known limit for TIMPVJS08
- `total` and `seen` count parents, one passed with `bare` once. A `gone` parent is dropped and counted (`parent_gone`; it and `parent_cut` carry the object, no column). A cursor that would pass 65,536 characters is `too_large`, so that fewer parents are asked
- a parent without an id, or with one that does not fit the connector's pattern when more must be read, is `bad_answer`
- a line that comes twice in one answer is one row, `row_repeated`. One that comes again in a later answer is handed on again: this source holds no memory of ids over pages. The caller stores rows by their id, so it is kept once; say so in the head

## Done when

- describe `long lists`: 0, 20, 21 and 47 lines, a long quote last on a page and last of all, a stop between any two calls, a parent gone in the middle, `repeatLine`; **a page of parents too large at every size down to 1 (client 150 with 10 notes of 450,000 characters, so that a read stopped at every page stays under the kit's 80 runs; give `drive` a `maxPages`): every client after it and all its notes come; a single note over 4 MiB: `parent_cut` 1 and the rest comes; `ids_only` too large at size 1 stops with `too_large`; a stop between any two of these calls; the size lowered while `more` is not empty; a queue that would pass 65,536 characters; `import_rest` too large at 20 and passing at 5**
- describe `rows lost`: with `shift()`, a parent deleted between two pages gives `rows_fewer`, and a line deleted between a parent's first answer and its `import_rest` gives `rows_fewer` 1; none without a deletion; the sums of `notes_not_read` and `lines_not_read` reckoned by hand
- the `query` of every request is in the connector's set; the describes of TIMPVJS06 still pass
- the type check, the tests of the two folders and the phases pass

## Out of scope

Reading of changes, the kit's cases, the full run (TIMPVJS07b); notes of other objects than clients, files, screens.
