# TIMPU1S06 · Word

## Outcome

A `.docx` file gives its paragraphs, headings, list items and tables, with merged cells placed right, text
deleted under change tracking left out, and nothing a person cannot see. The parser only ever gets an archive this package
wrote itself from parts it has counted, so a zip bomb or a hidden part never reaches it.

## Read

- docs/design/part-40-documents.md: 10.1 ("Word and HTML tables", limits), D3, D8, D14; autobuild/SPEC.md: Q40.405, Q40.408 and "Corrections", 2 and 4
- packages/intake-docs/src/core.ts, reader.ts, collect.ts, columns.ts, html.ts (tables: share the rules, not a second copy)
- node_modules/officeparser/dist/types.d.ts through grep: `interface OfficeParserConfig`, `decompressionLimits`,
  `allowRemoteAssets`, `abortSignal`, `interface CellMetadata`

## Owns

- packages/intake-docs/src/word.ts (and files `src/word-*.ts`), one entry in src/core.ts, a shared table helper taken out
  of src/html.ts if needed, test/word.test.ts, docs/DECISIONS.md

## Interfaces

- Checked on 8.9.1: `OfficeParser.parseOffice(buffer, { fileType: 'docx', ocr: false, extractAttachments: false,
  allowRemoteAssets: false })` gives `content`: nodes `heading`, `paragraph`, `list`, `table` → `row` → `cell` with
  `metadata` `row`, `col`, `colSpan`, `rowSpan` (from 0; a covered cell is absent). Deleted text is absent, inserted text present, hidden text **present**.
  `decompressionLimits` has `maxUncompressedBytes`, `maxZipEntries`, `maxXmlElements`, `maxTableCells`: the same values as `DocLimits`. Import it when first used
  (`await import('officeparser')`, about 140 ms), not at the top of the package.
- Before it: unzip with `fflate` as a stream (`Unzip`), counting entries and **bytes really unpacked**, and stop the moment one
  passes `maxEntries` or `maxUnpackedBytes` (`unpacked_too_large`); the sizes a zip states about itself are not believed. Then write a
  new archive with only the parts needed (content types, the main document, headers, footers, footnotes, endnotes, styles, numbering, their relations without
  external targets). Two entries of one name: `corrupt`. `maxElements` is counted over all kept XML parts in the package's own pass, before anything keeps a tree: a 14 kB file with
  1.5 million empty paragraphs took 2.6 GB; over it the code TIMPU1S04 settled for HTML.
- Hidden, so left out and counted in `hidden_text`: comments and `w:altChunk` parts (a whole HTML, RTF or Word file inside; the parser would read it, its `display:none` text included). Embedded objects and field instructions are left out. Pictures are
  counted: `pictures_skipped`. **Headers, footers and notes are visible**: they become lines (each part once: headers, then the body, then notes, then footers), read by the parser if it gives them, else in the package's own pass, with the same rules for hidden text.
- Hidden: runs with `w:vanish` (on, unless its `w:val` is `0`, `false` or `off`) on the run, on the paragraph mark's run properties,
  or through the character, paragraph or table style and what it is based on, or the document's defaults, the nearest one deciding; size under 2 points; near-white
  text when neither the run, paragraph, cell, row nor table has a shading and no table style applies. A cycle of styles ends.
- A table that holds a table gives lines for the whole outer table, the inner one's text included (Q40.405). Everything is page 1. A line
  break inside a cell becomes a space; inside a paragraph it ends a line.
- A password-protected Word file is not a zip but a compound file (`file-type`: `application/x-cfb`) with an entry `EncryptedPackage`: answer
  `encrypted`; any other compound file stays `unknown_format`.

## Done when

- `word.test.ts`, with files zipped in the test: headings, lists, spans both ways, a table in a table, a layout table, a table of one column; tracked
  changes; every hidden form above, among them hidden through a style two levels up, `w:val="false"`, an `altChunk` with text and a comment; a header, a footer and a footnote given as lines, hidden runs in them not; 299,999 and 300,001 elements; white text in a shaded header row kept;
  4,000 entries; an archive that unpacks past the limit and one that lies about its size, both ended while unpacking (peak memory of the case under 200 MB); truncated and
  non-Word zips; a protected file
- every made-up document of format `docx`: no wrong cell; the `clean` ones found whole; at least one of them was read after LibreOffice saved it again (`soffice` is here; commit that small file as a fixture)
- the full `pnpm verify` was run and its line is in the report (gate note); `Rule 14:` is in the report

## Out of scope

- `.doc`, `.odt`, `.rtf`; pictures inside a Word file; the 1,000 damaged files (TIMPU1S11).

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
  damaged files of TIMPU1S11 at most 35 s of them; `word.test.ts` at most 4 s. Never fewer cases to save time:
  read a document once per file, not once per test; take small documents.
- `docs/DECISIONS.md`: a line `- TIMPU1S06: ...` for each choice the brief left to you, at the end of the
  section `## Final build, track TIMPU1`.
- Shared files get added lines only, and only those a brief names. If more than that seems needed, stop,
  do the rest, and report it.

## Existing code first (builder rule 14 of autobuild/RULES.md)

Taken: `officeparser` for the document, `fflate` for the zip, `htmlparser2` in XML mode for the hidden runs. If TIMPU1S01 wrote in docs/DECISIONS.md that `officeparser` does not fit, build design D3's fall-back (the same job on `fflate` and `htmlparser2`) with the same tests. If you find a fitting piece this brief does not name (installed package first, then the npm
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
`cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S06.json`. The report states its true exit code in one of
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
