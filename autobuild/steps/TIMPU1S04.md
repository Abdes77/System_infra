# TIMPU1S04 · The kind of a document, pasted text and HTML

## Outcome

`readDocument` exists: it checks the size, starts the reader's process, and there the kind is found from the bytes and the
document goes to a reader. Text and HTML are read completely: lines with their numbers, found tables with a place for each cell, hidden text
left out and counted. The parts every later reader uses (the reader contract, numbering, column names, notices) are made
here once.

## Read

- docs/design/part-40-documents.md: 10.1 ("Kind", "Text", "Word and HTML tables", limits, "Its own process"), D8, D14; docs/design/part-40.md 14.1
- autobuild/SPEC.md: Q40.401, Q40.402, Q40.407, Q40.408 and "Corrections", 1 to 4
- packages/knowledge/src/html.ts lines 1 to 130; packages/intake-docs/src/** (above all src/process/)

## Owns

- packages/intake-docs/src/read.ts, core.ts, reader.ts, collect.ts, columns.ts, kind.ts, text.ts, html.ts, index.ts, src/process/child.ts (the task `read`);
  test/kind.test.ts, text.test.ts, html.test.ts; docs/DECISIONS.md; THIRD_PARTY.md (one row)

## Interfaces

- `read.ts` is the public `readDocument`, in the caller's process: `signal` already aborted → `time`; no bytes → `empty`; over `maxBytes` → `too_large`; then `runInChild`.
  `core.ts` is what the child runs: `readHere(input, emitPage)`, the kind, then the reader. Tests of a reader call `readHere` directly (a child costs 100 to 500 ms); each format has one test through `readDocument`.
- `reader.ts`: `interface ReadContext { bytes; hint?; limits: DocLimits; resume: DocResume | null; emitPage(...) }` and `type Reader = (context) => Promise<DocResult>`. `core.ts` holds one table from `DocFormat` to
  `Reader`; TIMPU1S05, S06, S07B and S09 add one entry each. A kind that is known but has no reader yet answers `unknown_format` until then.
- Whatever a reader throws becomes `corrupt`. Time and memory are the parent's: no reader looks at a clock. A `resume` that is not of this package's shape, over 16 kB, or given for a format without calls is `corrupt`: a line in docs/DECISIONS.md.
- `kind.ts`: `file-type` for PDF, Word, JPEG, PNG, WebP, GIF; HEIC and HEIF → `heic`; a spreadsheet, a zip, AVIF, TIFF, old
  `.doc` and anything else binary → `unknown_format`. Without a binary kind the hint chooses e-mail, HTML or text; without a hint:
  HTML when the text starts with a tag of a page or fragment, an e-mail when it starts with header lines that hold `From:` or
  `Received:` or `MIME-Version:`, else text. Text with NUL bytes and no UTF-16 mark is `unknown_format`.
- Encoding: byte order mark (UTF-8, UTF-16 LE and BE), else UTF-8, else `windows-1252` with the notice `encoding_guessed`.
- `collect.ts`: gathers lines, tables (`number` from 1) and notices with the running numbers, cuts at `maxChars` of the document with `text_cut`, joins equal
  notices per page into one with its `count`, and starts from the numbers a `resume` holds. `columns.ts`: column names from a header by 14.1 (`column_<n>`, `<name>_2`), with `header_renamed`.
- Text tables: design 10.1 word for word (3 lines with the same number of parts; the comma's harder rule). Fields in
  quotes: when a separated block has quotes that change its parts, it is no table here (TIMPR reads CSV files).
- HTML: block elements end a line; headings and list items get their `role`; tables by 10.1 with `colspan` and
  `rowspan` (`merged_cells`), a span bounded so that a `colspan` of a million costs nothing; a table that holds a table gives lines, and the inner
  one is judged for itself (mail programs lay out with tables). `html.ts` exports the function TIMPU1S05 calls with decoded HTML.
- `maxElements`: opening tags are counted in a first pass that keeps nothing; over it the answer is `too_large` (10.1 names no code of its own: a line in docs/DECISIONS.md and `Design gaps:` in the report).
- Hidden in HTML, on the element or in a `<style>` rule whose selector is one tag, class or id (or a list of such): `hidden`, `display:none`, `visibility:hidden`, size 0 or under 2 points, near-white text
  (each channel at least 240, also `<font color>`) where no element around it sets another background. Combined selectors and print rules are a written limit (D8). Scripts, styles, comments and `<template>` are dropped without a notice.

## Done when

- `kind.test.ts`: every kind above, one case each, the first checks of `readDocument`, and a wrong `resume`
- `text.test.ts`: each separator, the comma's rule both ways, two lines only, uneven parts, each encoding, `maxChars`, line ends of
  three kinds; `html.test.ts`: spans, a table inside a table, a layout table (a cell over 500 characters), one case for each form of hidden text, on the element and by a rule (its text in
  no line, table or notice, and counted), white text on a dark background kept, broken markup, 100,000 nested elements without an exception, 299,999 and 300,001 elements
- every made-up document of format `html` or `text`: no wrong cell in a found table; the `clean` ones found whole
- the full `pnpm verify` was run and its line is in the report (gate note); `Rule 14:` and `Design gaps:` are in the report

## Out of scope

- E-mail, Word, PDF, pictures (TIMPU1S05 to S09); the hostile files as a set (TIMPU1S11).

## The made-up documents

`packages/intake-docs/documents/**`, `tools/make-documents.mjs` and `src/testing/**` say what is right.
Make the code satisfy them. Change one only when the document itself, looked at, shows that the expected
result is wrong; then change its data or the script and run the script again, never the expected file by hand, and write a
line `Expected changed: <id>, <what>, <why>` in the report (the gate asks for it). The reviewer checks each.

## Do not change

Everything outside the paths of "Owns"; `src/types.ts`, `table.ts`, `limits.ts` keep the design's shapes.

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
  damaged files of TIMPU1S11 at most 35 s of them; `kind`, `text` and `html` tests together at most 5 s. Never fewer cases to save time:
  read a document once per file, not once per test; take small documents.
- `docs/DECISIONS.md`: a line `- TIMPU1S04: ...` for each choice the brief left to you, at the end of the
  section `## Final build, track TIMPU1`.
- Shared files get added lines only, and only those a brief names. If more than that seems needed, stop,
  do the rest, and report it.

## Existing code first (builder rule 14 of autobuild/RULES.md)

Taken: `file-type`, `htmlparser2`. The pattern for skipping hidden text is packages/knowledge/src/html.ts (`isHidden`, the zero-size expressions, the stack); a package may not import it, so carry over what you need with a `THIRD_PARTY.md` row like that file's own (owner's code). If you find a fitting piece this brief does not name (installed package first, then the npm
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
`cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S04.json`. The report states its true exit code in one of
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
