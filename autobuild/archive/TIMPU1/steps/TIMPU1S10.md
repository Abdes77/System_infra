# TIMPU1S10 · Every place leads back to its value (KIMP31)

## Outcome

It is proven, over all 60 documents, that the place given for every value and every line leads back to the same text when the
document is read again there, and the exact reading's KPI is measured by a test that prints it. A person will be shown "read here" for
each value; a wrong place is worse than none.

## Read

- docs/design/part-40-documents.md: 10.1 (`Place`, `Box`), section 9 (KIMP31), D10, D11; autobuild/SPEC.md: Q40.410, "KPIs of this track"
- packages/intake-docs/src/index.ts, types.ts, table.ts, src/testing/index.ts, test/documents.test.ts, test/node-runner.ts; the track's section of docs/DECISIONS.md (command below; the counting of places). **Not** the readers: a second reading written after reading the first is no second one. Open a reader and its test only when a place is wrong
- notes for you: autobuild/reports/TIMPU1S02B.review.md ("Found and left": the box of a value wrapped inside a paragraph also holds other words, in `text-01`, `-03`, `-08`; docs/DECISIONS.md has it); also what `grep -n TIMPU1S10 autobuild/reports/*.md` finds in the reports from TIMPU1S06 on

## Owns

- packages/intake-docs/test/places.test.ts, exact.test.ts, second-reading.ts; repairs in packages/intake-docs/src/** with a case each; docs/DECISIONS.md

## Interfaces

- `second-reading.ts` reads a document again **without the package's own readers**: for a PDF `getTextContent` of `pdfjs-dist` with the items whose middle lies in the box, in the order of the script's direction; for text, the decoded characters; for HTML, e-mail and Word, the decoded text of the
  part. It compares after joining spaces and with the letters of presentation forms made plain. A line's `line`, `from` and `to` are looked up in `lines`; a `cell` in its table (counting: docs/DECISIONS.md, TIMPU1S01).
- `exact.test.ts` reads the 60 documents once each through the public `readDocument` with `nodeRunner()`, four at a time, a test for each document that awaits its reading, and in a last test prints one line that TIMPU1S13 copies:
  `KIMP31: <n> wrong cells in <m> found tables; <a> of <b> clean tables whole (<p> %); <x> of <y> places lead to the value`, and asserts 0, at least 90 % and 100 %. "Wrong" is counted as in TIMPU1S08's brief: `clean` cell by cell,
  `text` row by row. It also checks what no single step could: documents without rows give no table; pages and tables are numbered without a gap, lines too but for the lines of a found text table; every `SourceTable` keeps 14.1; `places` has the shape of `rows`; a merged cell's empty cells have the place `null`; reading in calls of 3 pages, `resume` handed on as JSON text, gives the same.
- Box of a place: inside 0 to 1, `x0 < x1`, `y0 < y1`, and not larger than needed: the second reading of the box gives the value and nothing else. A `box` that also holds a neighbour's text is a fault.
- Repairs: find the cause in the reader, add the smallest case that shows it to that reader's test file, repair. If the same fault stands in two readers, look at the others for it as well.

## Done when

- `places.test.ts` and `exact.test.ts` pass, and the `KIMP31:` line is printed and copied into the report
- the report has the `KIMP31:` line and `Repairs:` with each repair and its case, or "none"; `node tools/test/under-load.mjs --runs 20 --file <file> --name <the slowest test>` passes, its last line in the report as `under-load: ...`
- the commands of the gate note pass and the report has its lines

## Out of scope

- Places in pictures beyond their boxes in the expected results (the model gives those later); hostile files (TIMPU1S11).

## The made-up documents

`packages/intake-docs/documents/**`, `tools/make-documents.mjs` and `src/testing/**` say what is right; make the code satisfy them.
Change one only when the document itself, looked at, shows that the expected result is wrong: change its data or the script and run the script
again, never the expected file by hand, with the report line `Expected changed: <id>, <what>, <why>`. The reviewer checks each.

## Do not change

Everything outside the paths of "Owns".

Exception, in every step: `packages/intake-docs/test/shapes.test.ts` lists exactly what the package's two entries export. A step whose brief
makes an entry export a new name adds that name to the list there (the list stays exact and complete; no other line of the file changes).

## Rules of this package

- **Nothing the package ships starts a process before TIMPU1S14**: no file of `src` names `child_process`, a thread or a cluster, and nothing
  goes where a check does not look. The owner allowed one file, `src/process/host.ts` (22 December 2026); TIMPU1S14 alone adds it. Readers run inside
  the entry of TIMPU1S01B; tests start it with `test/node-runner.ts`. `tools/checks/**` stays as it is.
- `src` runs with plain `node` in the reading process: erasable TypeScript (no `enum`, `namespace`, parameter properties), `import type`,
  relative imports ending in `.ts`. It imports its own files and the packages of its `package.json`, never a workspace package;
  `packages/intake`, `packages/intake-files` and `packages/server/src/intake` belong to other tracks: never create, change or import them.
- Checks that bite: `egress-only` (no `fetch` call, `node:http(s)`, `node:net`, `node:module` in `src`); `no-crm-code` (deal, contact, company,
  companies are no identifier and no string in `src`); `no-eval` (the text of a call of eval stands in no file, tests and `.html`
  included: put such a fixture together from two strings).
- Bad input never throws out of a public function that returns a `DocResult`; `detail` and errors hold no text of the document.
- Every test file starts with `// @vitest-environment node` (`vitest.config.ts` stays as it is). No skip, only, todo or retry. A time limit
  of its own only for a test or hook that starts a reading process: `SPAWN_TIMEOUT` = 70_000, as docs/DECISIONS.md allows
  (`grep -n -A8 '^## Tests that start an entry' docs/DECISIONS.md`); it never hides a slow reader, whose limits of 10.1 stay. Never assert a wall-clock time in
  vitest: print it, the gate reads it. Fixtures of one test file go to one reading process (`readMany`), each read once.
- Time: all test files of the package together at most 100 s, hooks counted; `places.test.ts` and `exact.test.ts` together at most 18 s. Never fewer cases to save time.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S10: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S10
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S10
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S10          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

No full `pnpm verify` in this step, unless you change a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md`. Then, last:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S10.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S10.json    # only after "exit 0"

and the report line `Verify: exit 0 in <s> s`. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
