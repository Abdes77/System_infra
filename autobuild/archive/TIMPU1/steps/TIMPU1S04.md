# TIMPU1S04 · The contract of a reader, the kind of a document, and pasted text

## Outcome

`readDocument` exists: it checks the size, starts the reading process through the caller's runner, and there the kind is found from the bytes and the
document goes to a reader. Text is read completely: lines with their numbers, found tables with a place for each cell. The parts every later
reader uses (the contract, numbering, column names, notices, `resume`) are made here once, so they matter more than the text reader.

## Read

- docs/design/part-40-documents.md: 10.1 (all of it), D14; docs/design/part-40.md 14.1
- autobuild/SPEC.md: Q40.401, Q40.402, Q40.407, Q40.411 and "Corrections", 1 and 3
- packages/intake-docs/src/** (above all src/process/), test/read-many.ts, node-runner.ts

## Owns

- packages/intake-docs/src/read.ts, core.ts, reader.ts, collect.ts, columns.ts, kind.ts, text.ts, index.ts, the task `read` in src/process/entry.ts;
  test/kind.test.ts, text.test.ts; docs/DECISIONS.md

## Interfaces

- `read.ts`: `readDocument(input, runner: ReaderRunner): Promise<DocResult>`, `input` as in 10.1: the runner is a second parameter, by the chain session's decision (a line in docs/DECISIONS.md, `Design gaps:`). In the caller's process, without a runner's help: `signal` already aborted → `time`; no bytes → `empty`; over `maxBytes` → `too_large`. Then `openReader`.
- `core.ts` is what the entry runs: `readHere(input, emit)`: the kind, then the reader. It is **not** exported from `src/index.ts` (the gate looks): nothing may read a document outside the reading process. Tests of readers go through `readMany` or `readDocument`.
- `reader.ts`: `interface ReadContext { bytes; hint?; limits: DocLimits; resume: DocResume | null; emit }` and `type Reader = (context) => Promise<void>`-like, as `protocol.ts` needs it. `core.ts` holds one table from `DocFormat` to
  `Reader`; TIMPU1S04B, S05, S06, S07B and S09 add one entry each. A kind that is known but has no reader yet answers `unknown_format`; no test asserts this interim answer.
- Whatever a reader throws becomes `corrupt`. Time and memory are the parent's: no reader looks at a clock. A `resume` that is not of this package's shape, over 16 kB, or given for a format without calls is `corrupt`: a line in docs/DECISIONS.md.
- `kind.ts`: `file-type` for PDF, Word, JPEG, PNG, WebP, GIF; HEIC and HEIF → `heic`; a spreadsheet, a zip, AVIF, TIFF, old
  `.doc` and anything else binary → `unknown_format`. Without a binary kind the hint chooses e-mail, HTML or text; without a hint:
  HTML when the text starts with a tag of a page or fragment, an e-mail when it starts with header lines that hold `From:` or
  `Received:` or `MIME-Version:`, else text. Text with NUL bytes and no UTF-16 mark is `unknown_format`.
- Encoding: byte order mark (UTF-8, UTF-16 LE and BE), else UTF-8, else `windows-1252` with the notice `encoding_guessed`.
- `collect.ts`: gathers lines, tables (`number` from 1) and notices with the running numbers, hands them on in parts as it goes, cuts at `maxChars` of the document with `text_cut`, and starts from the numbers a `resume` holds.
  `columns.ts`: column names from a header by 14.1 (`column_<n>`, `<name>_2`), with `header_renamed`.
- Text tables: design 10.1 word for word (3 lines with the same number of parts; the comma's harder rule). Fields in
  quotes: when a separated block has quotes that change its parts, it is no table here (TIMPR reads CSV files).

## Done when

- `kind.test.ts`: every kind above, one case each, on `kind.ts` itself; through `readDocument` the first checks, a wrong `resume` and one text document
- `text.test.ts`: each separator, the comma's rule both ways, two lines only, uneven parts, each encoding, `maxChars`, line ends of three kinds; a tab-separated text of 5,000,000 characters comes back while the parent's event loop goes on (print how long it was held)
- every made-up document of format `text`: no wrong cell in a found table
- the report lists for the next steps, in at most fifteen lines, how a reader is added
- the commands of the gate note pass and the report has its lines, the full `pnpm verify` included

## Out of scope

- HTML and hidden text (TIMPU1S04B); e-mail, Word, PDF, pictures (S05 to S09).

## The made-up documents

`packages/intake-docs/documents/**`, `tools/make-documents.mjs` and `src/testing/**` say what is right; make the code satisfy them.
Change one only when the document itself, looked at, shows that the expected result is wrong: change its data or the script and run the script
again, never the expected file by hand, with the report line `Expected changed: <id>, <what>, <why>`. The reviewer checks each.

## Do not change

Everything outside the paths of "Owns"; `src/types.ts`, `table.ts`, `limits.ts` keep the design's shapes.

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
- Time: all test files of the package together at most 100 s, hooks counted; `kind.test.ts` and `text.test.ts` together at most 5 s. Never fewer cases to save time.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S04: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Existing code first

Taken: `file-type` for the kind. Rule 14 of the builder's rules applies to anything else that is not specific to this product; `THIRD_PARTY.md` is yours for a row. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S04
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S04
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S04          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

The full `pnpm verify` is not in the gate (1,150 to 1,570 s here, 1,000 s allowed). You run it once, last, when all else passes; read only
the tail of its log:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S04.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S04.json    # only after "exit 0"

Start no other verify while it runs, and change nothing but `docs/` and your report after it began. A later attempt needs a run of its own.
Report line: `Verify: exit 0 in <s> s`, never for a run with a red test: a test of this package is repaired; one of another package that this step
does not touch is run alone and noted, then the whole runs again. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
