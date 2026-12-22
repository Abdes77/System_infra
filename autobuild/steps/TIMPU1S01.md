# TIMPU1S01 · Package @erp/intake-docs: skeleton, shapes, and the packages chosen

## Outcome

`packages/intake-docs` exists with the shapes of design 10.1, its limits and its import rules, and every
npm package the track uses is installed, tried on one file by a test that stays, and written down. Later
steps add one part each. No reader exists yet and none is faked: the reader's process comes in TIMPU1S01B,
`readDocument` in TIMPU1S04.

## Read

- docs/design/part-40-documents.md: 10.1 (it wins over this brief), D3, D14; docs/design/part-40.md: 14.1 (`Cell`, `SourceTable` and its rules), 13.1, 13.2, 13.3
- autobuild/SPEC.md: Q40.400, Q40.401 and its last section, "Corrections of 21 December 2026", which wins over the text above it
- packages/stock/package.json and test/imports.test.ts; packages/egress/tsconfig.json (types `node`)
- tools/checks/layout.mjs; .dependency-cruiser.cjs lines 1 to 90, 215 to 250; tools/checks/pins.mjs
  (`allowedMajor`); pnpm-workspace.yaml; tools/checks/licences.mjs lines 1 to 60

## Owns

- packages/intake-docs/** (package.json, tsconfig.json, src/index.ts, table.ts, types.ts, limits.ts,
  assets.ts, src/testing/index.ts, test/imports.test.ts, shapes.test.ts, packages.test.ts)
- Added lines only: `'intake-docs'` in tools/checks/layout.mjs; in .dependency-cruiser.cjs the folder, an
  `allowed` line with `[]`, `serverOnly`, and the `continue` that keeps the script SDK out (as
  `packages/stock` has); in tools/checks/pins.mjs `officeparser: '8'` and `'@napi-rs/canvas': '1'` with a
  comment each; in pnpm-workspace.yaml two catalog lines and the override; pnpm-lock.yaml through
  `pnpm install`; docs/DECISIONS.md: the heading `## Final build, track TIMPU1` at its end, with lines.

## Interfaces

Facts checked on 21 December 2026 (check what you rely on again, cheaply):

| Need | Taken | Facts |
| --- | --- | --- |
| Word | `officeparser` 8.9.1, MIT | needs `fflate`, `file-type`, `pdfjs-dist` 6.5.438 (the catalog's version), `@xmldom/xmldom` 0.9 (MIT) and `tesseract.js`, left out by `overrides: "officeparser>tesseract.js": "-"` in pnpm-workspace.yaml; a Word file then parses, with text recognition off, also under `--disallow-code-generation-from-strings` |
| PDF | `pdfjs-dist` 6.5.438, Apache-2.0, in the catalog | in Node import `pdfjs-dist/legacy/build/pdf.mjs`; its folders `standard_fonts/`, `cmaps/`, `wasm/`, `iccs/` are given as paths ending in `/` |
| Drawing | `@napi-rs/canvas` 1.2.1, MIT, in the lockfile | works in this container; `new Image()` with bytes as `src` decodes at once; the platform packages are MIT |
| Size of a picture from its header | `image-dimensions` 2.6.0, MIT, **already in the catalog** (packages/server/src/procedures/builder.ts uses it) | JPEG, PNG, GIF, WebP, AVIF, HEIC; gives the raw size, the turn mark not applied. So `image-size` is not added |
| Kind; zip; HTML and XML; e-mail | `file-type`, `fflate`, `htmlparser2`, `postal-mime` | in the catalog |

- `src/table.ts`: `Cell`, `SourceTable` word for word. `src/types.ts`: every type of 10.1 word for word.
  `src/limits.ts`: `DocLimits` and the frozen `DOC_LIMITS` with 10.1's defaults (`maxMemory` in bytes). `src/assets.ts`: the folders
  of `pdfjs-dist`, found with `import.meta.resolve('pdfjs-dist/package.json')` (works in Node and in vitest;
  `createRequire` is refused by the check `egress-only`).
- `src/testing/index.ts` (`@erp/intake-docs/testing`), the shape TIMPU1S02 and S03 fill:
  `type DocGroup = 'clean' | 'text' | 'scan' | 'photo' | 'hand'`; `interface ExpectedTable { table:
  SourceTable; places: (Place | null)[][] }`; `interface ExpectedDocument { id: string; group: DocGroup;
  language: 'en' | 'sv' | 'de' | 'ar'; file: string; format: DocFormat; hint?: 'text' | 'html' | 'eml';
  tables: ExpectedTable[] }`. A document without rows has no table.
- `package.json`: exports `.` and `./testing`; the eight packages as `catalog:` dependencies;
  `@types/node`, `typescript`, `vitest` as development ones. `tsconfig.json` includes `src` and `test`.
- Counting of places, for every later step (a line each in docs/DECISIONS.md): lines and tables count from
  1; `cell.row` and `cell.column` are the indexes, from 0, of `table.rows` and `table.columns`; `cell` is for Word,
  HTML and e-mail tables, a PDF value has its `box`, a value of a text table its `line`, `from` and `to`; `from`/`to` are
  string indexes, `to` excluded. (Lines of a text table are not in `lines`, so their numbers are missing there.)

Test `packages.test.ts`: each row of the table does its job on one small file made in the test (a Word file
zipped with `fflate`; a PDF of a few hundred characters written by hand, its text read and its page drawn with
the folders of `assets.ts`; an e-mail; a picture of each kind made with the canvas). `imports.test.ts`: `src`
imports only its own files, the package's dependencies and `node:url`, `node:path`, `node:fs`,
`node:buffer`; `node:child_process` in `src/process/host.ts` alone. If `officeparser` fails, do not stop: design D3's fall-back is taken,
with its line in docs/DECISIONS.md, and TIMPU1S06 builds it.

## Done when

- `pnpm test packages/intake-docs` passes: every package of the table tried on a file, the import rules, the
  defaults of `DOC_LIMITS`; `@erp/intake-docs` and `/testing` export what is named above
- `tesseract.js` is in neither pnpm-lock.yaml (but for the override) nor node_modules; `node
  tools/verify.mjs --only check` passes, `layout`, `pins`, `imports` and `licences` included
- the shared files have added lines only
- docs/DECISIONS.md has the section with a line per package taken, one for "no HEIC", the counting of places, one that
  `officeparser`'s own PDF reader was tried and why it is not used (finding E4 of docs/design/part-40-documents-review.md), and one
  that its `engines` ask for Node 22.23.4 or later while the repository says 22.12 (this container has 22.24.0)
- the report has a table `Existing code:` naming for each need of the track (design 13.1, 13.2 and D3; kind,
  text, HTML, e-mail, Word, PDF text, PDF drawing, pictures, zip, hidden text, table finding, counting) the code
  of this repository or the package, or "none found, written here" with what was searched
- the full `pnpm verify` was run and its line is in the report (gate note)

## Out of scope

- Any reader, the made-up documents, `docs/ARCHITECTURE.md` (TIMPU1S13).

## Do not change

Every other package, apps/**, templates/**, e2e/**, `vitest.config.ts`, `package.json` of the root, documents other than docs/DECISIONS.md.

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
  damaged files of TIMPU1S11 at most 35 s of them; this step's tests at most 3 s. Never fewer cases to save time:
  read a document once per file, not once per test; take small documents.
- `docs/DECISIONS.md`: a line `- TIMPU1S01: ...` for each choice the brief left to you, at the end of the
  section `## Final build, track TIMPU1`.
- Shared files get added lines only, and only those a brief names. If more than that seems needed, stop,
  do the rest, and report it.

## Existing code first (builder rule 14 of autobuild/RULES.md)

This step makes the choice for the whole track (difference 4 of autobuild/CHAIN_D.md). If you find a fitting piece this brief does not name (installed package first, then the npm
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
`cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S01.json`. The report states its true exit code in one of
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
