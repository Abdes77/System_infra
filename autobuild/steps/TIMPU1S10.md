# TIMPU1S10 · Every place leads back to its value (KIMP31)

## Outcome

It is proven, over all 60 documents, that the place given for every value and every line leads back to the same text when the
document is read again there, and the exact reading's KPI is measured by a test that prints it. A person will be shown "read here" for
each value; a wrong place is worse than none.

## Read

- docs/design/part-40-documents.md: 10.1 (`Place`, `Box`), section 9 (KIMP31), D10, D11; autobuild/SPEC.md: Q40.410, "KPIs of this track"
- packages/intake-docs/src/** , src/testing/index.ts, test/**; docs/DECISIONS.md, section of this track (the counting of places)

## Owns

- packages/intake-docs/test/places.test.ts, exact.test.ts, second-reading.ts; repairs in packages/intake-docs/src/** with a case each; docs/DECISIONS.md

## Interfaces

- `second-reading.ts` reads a document again **without the package's own readers**: for a PDF `getTextContent` of `pdfjs-dist` with the items whose middle lies in the box, in the order of the script's direction; for text, the decoded characters; for HTML, e-mail and Word, the decoded text of the
  part. It compares after joining spaces and with the letters of presentation forms made plain. A line's `line`, `from` and `to` are looked up in `lines`; a `cell` in its table (counting: docs/DECISIONS.md, TIMPU1S01).
- `exact.test.ts` reads the 60 documents once each through the public `readDocument`, four at a time (a child process each), and prints one line that TIMPU1S13 copies:
  `KIMP31: <n> wrong cells in <m> found tables; <a> of <b> clean tables whole (<p> %); <x> of <y> places lead to the value`, and asserts 0, at least 90 % and 100 %. "Wrong" is counted as in TIMPU1S08's brief: `clean` cell by cell,
  `text` row by row. It also checks what no single step could: documents without rows give no table; pages and tables are numbered without a gap, lines too but for the lines of a found text table; every `SourceTable` keeps 14.1; `places` has the shape of `rows`; a merged cell's empty cells have the place `null`; reading in calls of 3 pages, `resume` handed on as JSON text, gives the same.
- Box of a place: inside 0 to 1, `x0 < x1`, `y0 < y1`, and not larger than needed: the second reading of the box gives the value and nothing else. A `box` that also holds a neighbour's text is a fault.
- Repairs: find the cause in the reader, add the smallest case that shows it to that reader's test file, repair. If the same fault stands in two readers, look at the others for it as well.

## Done when

- `places.test.ts` and `exact.test.ts` pass, and the `KIMP31:` line is printed and copied into the report
- the report lists each repair with its case, or "none"
- `pnpm test packages/intake-docs` passes, all files together in at most 75 s
- the full `pnpm verify` was run and its line is in the report (gate note)

## Out of scope

- Places in pictures beyond their boxes in the expected results (the model gives those later); hostile files (TIMPU1S11).

## The made-up documents

`packages/intake-docs/documents/**`, `tools/make-documents.mjs` and `src/testing/**` say what is right.
Make the code satisfy them. Change one only when the document itself, looked at, shows that the expected
result is wrong; then change its data or the script and run the script again, never the expected file by hand, and write a
line `Expected changed: <id>, <what>, <why>` in the report (the gate asks for it). The reviewer checks each.

## Do not change

Everything outside the paths of "Owns".

## Rules of this package

- Node only; the child process of TIMPU1S01B loads the source with plain `node`, so erasable TypeScript: no `enum`, `namespace` or
  parameter properties; `import type`; relative imports end in `.ts`. `src/index.ts` exports by name.
- `src` imports its own files and the packages of `packages/intake-docs/package.json`; no workspace package.
  `packages/intake`, `packages/intake-files` and `packages/server/src/intake` belong to tracks running now:
  never create, change or import them.
- `src` holds no `fetch`, `node:module`, `node:http(s)`, `node:net` or `node:worker_threads`, and
  `node:child_process` in `src/process/host.ts` only (checks `egress-only`, `script-sandbox`); the words deal, contact, company, companies are no identifier and no string in `src`
  (check `no-crm-code`); the text of a call of eval stands in no file of the package, tests and `.html`
  included (check `no-eval`: put such a fixture together from two strings).
- Bad input never throws out of a public function that returns a `DocResult`. `detail` and every error
  message hold no text of the document.
- Every test file starts with the line `// @vitest-environment node` (so `vitest.config.ts` stays as it is).
  No skip, only, todo, retry or own time limit. Each test takes under 2 s alone (the limit is 5 s, and
  verify loads the machine). Time budget: all test files of the package together at most 75 s, the 1,000
  damaged files of TIMPU1S11 at most 35 s of them; `places.test.ts` and `exact.test.ts` together at most 15 s. Never fewer cases to save time:
  read a document once per file, not once per test; take small documents.
- `docs/DECISIONS.md`: a line `- TIMPU1S10: ...` for each choice the brief left to you, at the end of the
  section `## Final build, track TIMPU1`.
- Shared files get added lines only, and only those a brief names. If more than that seems needed, stop,
  do the rest, and report it.

## Existing code first (builder rule 14 of autobuild/RULES.md)

Nothing generic is written here; `pdfjs-dist` is used directly for the second reading. If you find a fitting piece this brief does not name (installed package first, then the npm
registry, then GitHub; MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL over its whole
dependency tree; nothing from n8n or the projects `CLAUDE.md` names), use it. A copied file or function
gets its row in `THIRD_PARTY.md` (in every step you may add one) and keeps its notice. The report has a line `Rule 14:`: what was
searched, what was used.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs this step's checks in autobuild/plan.json (read them; run each with `sh -c` from the
repository root before you report), among them `node tools/verify.mjs --only typecheck`, `--only lint` and
`--only check`. It does not run the full `pnpm verify`: that passes the 1,000 s limit on time alone on this
4-CPU container (1,150 to 1,570 s). You run it once, last, when all else passes:
`pg_ctlcluster 16 main start`, then `pnpm verify` in the background to its end; then
`cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S10.json`. The report states its true exit code in one of
exactly two forms, on a line of its own:

- `Verify: exit 0 in <s> s`
- `Verify: exit 1 in <s> s, only packages/server/test/limits/import-start.test.ts failed (main, pull request 103)`,
  with vitest's output of that file below it. This test is red on `main` on a fresh database (404
  NOT_FOUND) and pull request 103 repairs it. Do not repair, change or skip it, and do not start the
  run or the step again because of it. The gate accepts this form only when no other file failed.

Any other red run is not done: repair a test of this package; for a test of another package this step does
not touch, run that file alone, note it, and run the whole once more. Never write an exit code the run did
not have. Leave no process running. The reviewer runs the plan's checks, and the full `pnpm verify` again
only when the review changed a file under `packages/intake-docs/src` (same two forms).
