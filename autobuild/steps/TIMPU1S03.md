# TIMPU1S03 · Scans, photos and handwriting; the counting

## Outcome

The other 26 documents: pages that hold only a picture, damaged as an office scanner or a telephone damages
them, with the place of every value on the picture. And `scoreExtraction`, the one way every later track counts
right, missing, wrong and invented values: a wrong count here would hide invented data.

## Read

- docs/design/part-40-documents.md: section 9 whole ("Counting" is the rule), D5, D11; autobuild/SPEC.md: Q40.413, Q40.414
- autobuild/steps/TIMPU1S02.md ("Interfaces": the table of the 60 and the script's rules hold here too)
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
  (as TIMPU1S02 does) and send them through the same transform as the picture; the script draws three of them per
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
  TIMPU1S02's brief, 5 of them without rows, together at most 12,000,000 bytes
- `documents.test.ts` covers the new groups (kind by bytes, size, a `box` inside 0 to 1 for every value); `score.test.ts`
  passes with at least 12 cases
- you looked at every new picture once with three of its boxes drawn: the box holds the value
- THIRD_PARTY.md has the font's row (source, version, Apache-2.0, "none" or the change); `Rule 14:` is in the report
- the full `pnpm verify` was run and its line is in the report (gate note)

## Out of scope

- Reading any of them (TIMPU1S07, S09); a model.

## Do not change

Everything outside the paths of "Owns"; the files, data and expected results of `clean` and `text`.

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
  damaged files of TIMPU1S11 at most 35 s of them; `documents.test.ts` and `score.test.ts` together at most 5 s. Never fewer cases to save time:
  read a document once per file, not once per test; take small documents.
- `docs/DECISIONS.md`: a line `- TIMPU1S03: ...` for each choice the brief left to you, at the end of the
  section `## Final build, track TIMPU1`.
- Shared files get added lines only, and only those a brief names. If more than that seems needed, stop,
  do the rest, and report it.

## Existing code first (builder rule 14 of autobuild/RULES.md)

Damage to pictures is done with the canvas's own transforms and pixel access. For pairing rows look for a small assignment package first (an own greedy pairing by best agreement is glue and also allowed). If you find a fitting piece this brief does not name (installed package first, then the npm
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
`cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S03.json`. The report states its true exit code in one of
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
