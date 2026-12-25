# TIMPU1S03 · Scans, photos and handwriting; the counting

## Outcome

The other 26 documents: pages that hold only a picture, damaged as an office scanner or a telephone damages
them, with the place of every value on the picture. And `scoreExtraction`, the one way every later track counts
right, missing, wrong and invented values: a wrong count here would hide invented data.

## Read

- docs/design/part-40-documents.md: section 9 whole ("Counting" is the rule), D5, D11; autobuild/SPEC.md: Q40.413, Q40.414
- autobuild/steps/TIMPU1S02a.md, "Interfaces": its table and rules hold here
- packages/intake-docs/tools/make-documents.mjs, src/testing/**, test/documents.test.ts

## Owns

- packages/intake-docs/tools/**, documents/** (new documents and one font), src/testing/**,
  test/documents.test.ts, test/score.test.ts, docs/DECISIONS.md, THIRD_PARTY.md (the font's row and its licence
  file's row)

## Interfaces

- `scan` (14, as PDFs whose pages hold one JPEG): a page printed by Chromium, drawn with `pdfjs-dist`, turned 1 to 4
  degrees, with noise, grey and low contrast in different mixtures; one page upside down; one with an invisible
  text layer over the picture (render mode 3) that says something else than the picture; one letter without rows.
- `photo` (8, JPEG, PNG or WebP): business cards (1, 2, 4, 6 and 9 on one picture), a printed price list with shadow and
  perspective, the same with a turn mark in its EXIF data, a landscape drawn with the canvas (no rows).
- `hand` (4): ledger pages in a handwriting font under Apache-2.0. Checked: `@fontsource/schoolbell` and
  `@fontsource/homemade-apple` 5.3.1 on npm are Apache-2.0, and both draw å ä ö Å Ä Ö é ü ß € and digits. Take the
  `.woff2` and the licence file with `npm pack` into `documents/fonts/` (GitHub's google/fonts is not reachable);
  do not add the package as a dependency.
- Expected places: `page` and `box` for every value, on the **upright** picture. Take the boxes from the undamaged PDF
  (as TIMPU1S02a does) and send them through the same transform as the picture; the script draws three of them per
  document into `.tmp/` so that you can look. The text group's rule holds: a value the damage makes unreadable for you is
  not expected; lessen the damage instead.
- Size: all 60 together at most 12,000,000 bytes: about 200 kB a page, so grey JPEG at quality 50 to 70 at about 150 dots
  an inch, and noise before the JPEG step kept low.
- `scoreExtraction(expected, actual, documentText)`, exported from `src/testing/index.ts`: `expected` is
  `ExpectedTable[]`, `actual` is `SourceTable[]`, `documentText` a string. It gives `{ expectedValues, right, missing, wrong,
  invented, error, expectedRows, rowsRight, extraRows }` exactly by section 9: rows are paired by their best agreement of
  values (whatever table and order they stand in; each row at most once; a tie is settled by order); columns are compared
  by name after lower case and joined spaces, a column whose name is not expected being paired by the
  agreement of its values; a value is compared after joining spaces; "present in the document" means found in
  `documentText` after joining spaces; `error = (missing + wrong + 2 × invented) / expectedValues`. With no expected
  value: `error` is 0 when nothing was given, else 1. Write the open points you settle into docs/DECISIONS.md.
- `score.test.ts`: hand-worked cases with the arithmetic in a comment: one each for right, missing (null cell; absent row),
  wrong, invented (counted double), rows in another order, an extra row with values of the document and one with invented
  ones, the same value twice, a document without rows (nothing given; something given), columns in another order.

## Done when

- `node packages/intake-docs/tools/make-documents.mjs --check` exits 0; the 60 documents have the counts of the table in
  TIMPU1S02a's brief, 5 of them without rows, together at most 12,000,000 bytes
- `documents.test.ts` covers the new groups (kind by bytes, size, a `box` inside 0 to 1 for every value); `score.test.ts`
  passes with at least 12 cases
- you looked at every new picture once with three of its boxes drawn: the box holds the value
- THIRD_PARTY.md has the font's row (source, version, Apache-2.0, "none" or the change)
- the commands of the gate note pass and the report has its lines

## Out of scope

- Reading any of them (TIMPU1S07, S09); a model.

## Do not change

Everything outside the paths of "Owns"; the files and expected results of `clean`, `text` and `documents/borders/` (the gate looks).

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
- Time: all test files of the package together at most 100 s, hooks counted; `documents.test.ts` and `score.test.ts` together at most 5 s. Never fewer cases to save time.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S03: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Existing code first

Damage to pictures is done with the canvas's own transforms and pixel access. For pairing rows look for a small assignment package first (an own greedy pairing by best agreement is glue and also allowed). Rule 14 of the builder's rules applies to anything else that is not specific to this product; `THIRD_PARTY.md` is yours for a row. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S03
    node autobuild/steps/timpu1-checks.mjs docs TIMPU1S03
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S03
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S03          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

No full `pnpm verify` in this step, unless you change a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md`. Then, last:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S03.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S03.json    # only after "exit 0"

and the report line `Verify: exit 0 in <s> s`. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
