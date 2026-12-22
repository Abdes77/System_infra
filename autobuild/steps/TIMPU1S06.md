# TIMPU1S06 · Word

## Outcome

A `.docx` file gives its paragraphs, headings, list items and tables, with merged cells placed right, text
deleted under change tracking left out, and nothing a person cannot see. The parser only ever gets an archive this package
wrote itself from parts it has counted, so a zip bomb or a hidden part never reaches it.

## Read

- docs/design/part-40-documents.md: 10.1 ("Word and HTML tables", limits), D3, D8, D14; autobuild/SPEC.md: Q40.405, Q40.408 and "Corrections", 2 and 4
- packages/intake-docs/src/core.ts, reader.ts, collect.ts, columns.ts, html.ts (tables: share the rules, not a second copy)
- packages/intake-docs/node_modules/officeparser/dist/types.d.ts through grep: `interface OfficeParserConfig`, `decompressionLimits`,
  `allowRemoteAssets`, `abortSignal`, `interface CellMetadata`

## Owns

- packages/intake-docs/src/word.ts (and files `src/word-*.ts`), one entry in src/core.ts, a shared table helper taken out
  of src/html.ts if needed, test/word.test.ts, test/fixtures/**, docs/DECISIONS.md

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
  1.5 million empty paragraphs took 2.6 GB; over it `too_large`, as TIMPU1S04B for HTML.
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
  4,000 entries; an archive that unpacks past the limit and one that lies about its size, both ended while unpacking (each in a reading process of its own whose peak memory, `VmHWM` in `/proc/<pid>/status` or as `node-runner.ts` reports it, stays under 300 MB); truncated and
  non-Word zips; a protected file
- every made-up document of format `docx`: no wrong cell; the `clean` ones found whole; at least one of them was read after LibreOffice saved it again (`soffice` is here; commit that small file in `test/fixtures/`)
- the commands of the gate note pass and the report has its lines, the full `pnpm verify` included

## Out of scope

- `.doc`, `.odt`, `.rtf`; pictures inside a Word file; the 1,000 damaged files (TIMPU1S11).

## The made-up documents

`packages/intake-docs/documents/**`, `tools/make-documents.mjs` and `src/testing/**` say what is right; make the code satisfy them.
Change one only when the document itself, looked at, shows that the expected result is wrong: change its data or the script and run the script
again, never the expected file by hand, with the report line `Expected changed: <id>, <what>, <why>`. The reviewer checks each.

## Do not change

Everything outside the paths of "Owns".

Exception, in every step: `packages/intake-docs/test/shapes.test.ts` lists exactly what the package's two entries export. A step whose brief
makes an entry export a new name adds that name to the list there (the list stays exact and complete; no other line of the file changes).

## Rules of this package

- **Nothing the package ships starts a process** (decision of the chain session, 21 December 2026): no file of `src` names
  `child_process`, a thread or a cluster, and nothing goes where a check does not look. Readers run inside the entry of TIMPU1S01B;
  tests start it with `test/node-runner.ts`. `tools/checks/**` stays as it is.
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
- Time: all test files of the package together at most 100 s, hooks counted; `word.test.ts` at most 4 s. Never fewer cases to save time.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S06: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Existing code first

Taken: `officeparser` for the document, `fflate` for the zip, `htmlparser2` in XML mode for the hidden runs. If TIMPU1S01 wrote in docs/DECISIONS.md that `officeparser` does not fit, build design D3's fall-back (the same job on `fflate` and `htmlparser2`) with the same tests. Rule 14 of the builder's rules applies to anything else that is not specific to this product; `THIRD_PARTY.md` is yours for a row. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S06
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S06
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S06          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

The full `pnpm verify` is not in the gate (1,150 to 1,570 s here, 1,000 s allowed). You run it once, last, when all else passes; read only
the tail of its log:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S06.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S06.json    # only after "exit 0"

Start no other verify while it runs, and change nothing but `docs/` and your report after it began. A later attempt needs a run of its own.
Report line: `Verify: exit 0 in <s> s`, never for a run with a red test: a test of this package is repaired; one of another package that this step
does not touch is run alone and noted, then the whole runs again. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
