# TIMPU1S01 · Package @erp/intake-docs: skeleton, shapes, and the packages chosen

## Outcome

`packages/intake-docs` exists with the shapes of design 10.1, its limits and its import rules, and every npm package the track uses is installed, tried on one file by a test that stays, and written down. Later
steps add one part each. No reader exists yet and none is faked: the reading process's entry comes in TIMPU1S01B,
`readDocument` in TIMPU1S04.

## Read

- docs/design/part-40-documents.md: 10.1 (it wins over this brief), D3, D14; docs/design/part-40.md: 14.1 (`Cell`, `SourceTable` and its rules), 13.1, 13.2, 13.3
- autobuild/SPEC.md: Q40.400, Q40.401 and its last section, "Corrections of 21 December 2026", which wins over the text above it
- packages/stock/package.json and test/imports.test.ts; packages/egress/tsconfig.json (types `node`)
- tools/checks/layout.mjs; .dependency-cruiser.cjs (`grep -n 'packages/stock\|serverOnly'` and around); tools/checks/pins.mjs (`allowedMajor`); pnpm-workspace.yaml

## Owns

- packages/intake-docs/** (test files: imports.test.ts, shapes.test.ts, packages.test.ts)
- Added lines only: `'intake-docs'` in tools/checks/layout.mjs; in .dependency-cruiser.cjs the folder, an
  `allowed` line with `[]`, `serverOnly`, and the `continue` that keeps the script SDK out (as
  `packages/stock` has); in tools/checks/pins.mjs `officeparser: '8'` and `'@napi-rs/canvas': '1'` with a
  comment each; in pnpm-workspace.yaml two catalog lines and the override; pnpm-lock.yaml through
  `pnpm install`; docs/DECISIONS.md: the heading `## Final build, track TIMPU1` at its end, with lines.

## Interfaces

Facts checked on 21 December 2026:

| Need | Taken | Facts |
| --- | --- | --- |
| Word | `officeparser` 8.9.1, MIT | needs `fflate`, `file-type`, `pdfjs-dist` 6.5.438 (the catalog's version), `@xmldom/xmldom` 0.9 (MIT) and `tesseract.js`, left out by `overrides: "officeparser>tesseract.js": "-"` in pnpm-workspace.yaml; a Word file then parses, with text recognition off, also under `--disallow-code-generation-from-strings` |
| PDF | `pdfjs-dist` 6.5.438, Apache-2.0, in the catalog | in Node import `pdfjs-dist/legacy/build/pdf.mjs`; its folders `standard_fonts/`, `cmaps/`, `wasm/`, `iccs/` are given as paths ending in `/` |
| Drawing | `@napi-rs/canvas` 1.2.1, MIT, in the lockfile | works in this container; `new Image()` with bytes as `src` decodes at once; the platform packages are MIT |
| Size of a picture from its header | `image-dimensions` 2.6.0, MIT, **already in the catalog** (packages/server/src/procedures/builder.ts uses it) | JPEG, PNG, GIF, WebP, AVIF, HEIC; gives the raw size, the turn mark not applied. So `image-size` is not added |
| Kind; zip; HTML and XML; e-mail | `file-type`, `fflate`, `htmlparser2`, `postal-mime` | in the catalog |

- `src/table.ts`: `Cell`, `SourceTable` word for word. `src/types.ts`: every type of 10.1 word for word, and the three below.
  `src/limits.ts`: `DocLimits` and the frozen `DOC_LIMITS` with 10.1's defaults (`maxMemory` in bytes). `src/assets.ts`: the folders
  of `pdfjs-dist`, found with `import.meta.resolve('pdfjs-dist/package.json')` (works in Node and in vitest;
  `createRequire` is refused by the check `egress-only`).
- The runner (decision of the chain session, 21 December 2026: the package itself starts no process, so whoever calls it brings one), in `src/types.ts`, exported from `src/index.ts`:

```ts
/** Starts `entry` in a process of its own. The package ships none (TIMPU1S01B writes here what a runner must do). */
interface ReaderRunner { start(input: { entry: URL; maxMemory: number }): ReaderProcess }
interface ReaderProcess {
  send(bytes: Uint8Array): Promise<void>;                   // settles when taken over
  onData(listener: (bytes: Uint8Array) => void): void;      // the output as it comes, in any pieces
  pause(): void; resume(): void;                            // of the output
  onEnd(listener: (end: { reason: 'ended' | 'memory' }) => void): void;   // once, always
  kill(): void;                                             // at once
}
```

- `src/testing/index.ts` (`@erp/intake-docs/testing`), the shape TIMPU1S02 and S03 fill:
  `type DocGroup = 'clean' | 'text' | 'scan' | 'photo' | 'hand'`; `interface ExpectedTable { table:
  SourceTable; places: (Place | null)[][] }`; `interface ExpectedDocument { id: string; group: DocGroup;
  language: 'en' | 'sv' | 'de' | 'ar'; file: string; format: DocFormat; hint?: 'text' | 'html' | 'eml';
  tables: ExpectedTable[] }`. A document without rows has no table.
- `package.json`: exports `.` and `./testing`; the eight packages as `catalog:` dependencies; `@types/node`, `typescript`, `vitest` as development ones. `tsconfig.json` includes `src` and `test`.
- Counting of places, for every later step (a line each in docs/DECISIONS.md): lines and tables count from 1; `cell.row` and `cell.column` are the indexes, from 0, of `table.rows` and `table.columns`; `cell` is for Word,
  HTML and e-mail tables, a PDF value has its `box`, a value of a text table its `line`, `from` and `to`; `from`/`to` are
  string indexes, `to` excluded. (Lines of a text table are not in `lines`, so their numbers are missing there.)

Test `packages.test.ts`: each row of the table does its job on one small file made in the test (a Word file zipped with `fflate`; a PDF of a few hundred characters written by hand, its text read and its
page drawn with the folders of `assets.ts`; an e-mail; a picture of each kind made with the canvas). `imports.test.ts`: `src` imports only its own files, the package's dependencies and `node:url`, `node:path`, `node:fs`,
`node:buffer`, `node:process`; it refuses `child_process`, `worker_threads` and `cluster` by name. If `officeparser` fails, do not stop: design D3's fall-back is taken,
with its line in docs/DECISIONS.md, and TIMPU1S06 builds it.

## Done when

- `pnpm test packages/intake-docs` passes: every package of the table tried on a file, the import rules, the
  defaults of `DOC_LIMITS`; `@erp/intake-docs` and `/testing` export what is named above
- `tesseract.js` is in neither pnpm-lock.yaml (but for the override) nor node_modules
- docs/DECISIONS.md has the section with a line per package taken, one for "no HEIC", the counting of places, one that   `officeparser`'s own PDF reader was tried and why it is not used (finding E4 of docs/design/part-40-documents-review.md), and one
  that its `engines` ask for Node 22.23.4 or later while the repository says 22.12 (this container has 22.24.0)
- the report has a table `Existing code:` naming for each need of the track (design 13.1, 13.2 and D3; kind,
  text, HTML, e-mail, Word, PDF text, PDF drawing, pictures, zip, hidden text, table finding, counting) the code
  of this repository or the package, or "none found, written here" with what was searched
- the commands of the gate note pass and the report has its lines, the full `pnpm verify` included

## Out of scope

- Any reader, the made-up documents, `docs/ARCHITECTURE.md` (TIMPU1S13).

## Do not change

Every other package, apps/**, templates/**, e2e/**, `vitest.config.ts`, `package.json` of the root, documents other than docs/DECISIONS.md.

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
- Time: all test files of the package together at most 100 s, hooks counted; this step's tests at most 5 s. Never fewer cases to save time.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S01: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Existing code first

This step makes the choice for the whole track (difference 4 of autobuild/CHAIN_D.md). Rule 14 of the builder's rules applies to anything else that is not specific to this product; `THIRD_PARTY.md` is yours for a row. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S01
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S01
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S01          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

The full `pnpm verify` is not in the gate (1,150 to 1,570 s here, 1,000 s allowed). You run it once, last, when all else passes; read only
the tail of its log:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S01.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S01.json    # only after "exit 0"

Start no other verify while it runs, and change nothing but `docs/` and your report after it began. A later attempt needs a run of its own.
Report line: `Verify: exit 0 in <s> s`, never for a run with a red test: a test of this package is repaired; one of another package that this step
does not touch is run alone and noted, then the whole runs again. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
