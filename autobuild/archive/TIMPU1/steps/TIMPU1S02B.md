# TIMPU1S02B · The made-up documents: group `text`

## Outcome

24 more made-up documents, the kind code cannot read as tables: price lists with section headings and wrapped lines, customer
lists as paragraphs, menus, prose e-mails and pasted text, a letter. The model tracks are measured on them (KIMP33), so they must be as untidy as
real ones, and their expected results exact.

## Read

- docs/design/part-40-documents.md: section 9 ("The evaluation set"), 10.1; docs/design/part-40.md 14.1; autobuild/SPEC.md: Q40.413
- autobuild/steps/TIMPU1S02a.md, "Interfaces": its table and rules hold here
- packages/intake-docs/tools/make-documents.mjs and one data file and one expected file of `clean`; test/documents.test.ts

## Owns

- packages/intake-docs/tools/**, documents/data, files, expected (ids `text-01` to `text-24`), test/documents.test.ts, docs/DECISIONS.md

## Interfaces

- Counts by the table of TIMPU1S02a: 12 English, 8 Swedish, 2 German, 2 Arabic; 10 PDF (at least 2 made by LibreOffice), 5 Word, 5 e-mail, 4 pasted (text or HTML); 3 without rows.
- At least: two in two columns of prose, one of them with a heading over both; four price lists whose section headings carry what a column would (the category is then a column of the expected table, its place the heading); three with a
  price or a telephone number in the middle of a sentence; two where a row's values stand on different lines; one with a value that repeats; one e-mail with a table in its HTML body that code can find, one with an
  attachment, one with the same text as plain and HTML; one with numbers that look like values and are none (an order number, a year).
- What a table's name and columns are when the document does not say it is a rule of the data: use the words of the document where there are any, else the plain English or Swedish word a careful person would choose, and write the rule into the data file.

## Done when

- `node packages/intake-docs/tools/make-documents.mjs --check` exits 0; the counts hold; `clean` and `borders` are unchanged; `clean` and `text` take at most 3,000,000 bytes
- `documents.test.ts` covers the group (its checks of TIMPU1S02a run over it)
- you looked at each PDF once as a picture and at each other file once as text
- the commands of the gate note pass and the report has its lines

## Out of scope

- Any reader; pictures and the counting (TIMPU1S03).

## Do not change

Everything outside the paths of "Owns"; the files, data and expected results of `clean` and `documents/borders/` (the gate looks).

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
- Time: all test files of the package together at most 100 s, hooks counted; `documents.test.ts` at most 4 s. Never fewer cases to save time.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S02B: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Existing code first

The script of TIMPU1S02a and its parts. Rule 14 of the builder's rules applies to anything else that is not specific to this product; `THIRD_PARTY.md` is yours for a row. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S02B
    node autobuild/steps/timpu1-checks.mjs docs TIMPU1S02B
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S02B
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S02B          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

No full `pnpm verify` in this step, unless you change a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md`. Then, last:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S02B.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S02B.json    # only after "exit 0"

and the report line `Verify: exit 0 in <s> s`. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
