# Spec of track T10P: the print engine and the PDF renderer

Part 10 of `docs/plan/BUILD_ORDER.md`, first piece of work group F7 of `docs/plan/ROADMAP.md`.
The design is `docs/design/part-10.md` (sections 2.7 to 2.12, 4.1, 5 "T10P", 8, 9); it holds the
exact names and this spec points at them. Step ids are `T10PS01` to `T10PS11`. No migration, no
online step. Branch `claude/final-build-t10p`. Needs: nothing; it starts on `main` as it is
(the MVP and track T00).

Words: a *document* is one self-contained HTML text that becomes a PDF. `DocNode` is the
document tree (design 4.1). The *renderer* is Gotenberg, a packaged Chromium that turns HTML
into PDF; the *stand-in* is `tools/print/renderer.mjs`, which answers Gotenberg's route with the
pre-installed Chromium; the *fake* is the adapter's mode for fast tests.

## Where the track starts

- The MVP draws the PDF of one record in the browser (`packages/runtime/src/print/`,
  `@react-pdf/renderer`, feature `records.pdf`). It stays unchanged.
- There is no package `@erp/print`, no server-side PDF, no renderer and no spreadsheet writer.
- `tools/e2e/browser.mjs` chooses the Chromium of the browser suites; `pnpm verify` starts no
  browser (part 0, Q0.8).
- Adapters live in `packages/server/src/adapters/` and are exported from its `index.ts`.

## Requirements

- **Q10.1 Package.** `packages/print` (`@erp/print`) with the entries of design 4.1; listed in
  `tools/checks/layout.mjs`, `.dependency-cruiser.cjs` and `docs/ARCHITECTURE.md` §2 with
  `print -> records (/expr, /model), config` and `print` allowed for `blocks`, `runtime`,
  `builder`, `server`; `pnpm check:imports` passes. Dependencies `fflate` (MIT) and, if chosen,
  `qrcode-generator` (MIT) pinned in the catalog and `tools/checks/pins.mjs`;
  `pnpm check:licences` passes; any copied file is in `THIRD_PARTY.md`.
- **Q10.2 Document model.** `DocNode`, `ImageData`, `SvgNode`, `PAPER_SIZES`, `PRINT_LIMITS` as
  design 4.1. Every MVP `PrintNode` value is a valid `DocNode` (a type test and a runtime test
  over the MVP blocks' print outputs).
- **Q10.3 HTML builder.** `buildDocument` as design 4.1: doctype, `lang`, `dir` (right to left
  for `ar`, `he`, `fa`, `ur`), the Content-Security-Policy `<meta>`, `@page` size and margins,
  logical CSS only (`pnpm check:logical-css` covers the package), header and footer documents
  with the classes `pageNumber` and `totalPages`, a screen rule that shows the page width and
  page breaks. Every text is escaped; the only address ever written is `data:`; a colour that is
  not `#rrggbb` is dropped; limits of `PRINT_LIMITS` refuse with `PrintLimitError`. Snapshot
  tests of the HTML for at least eight sample trees (English and Arabic).
- **Q10.4 Escaping holds.** A corpus of at least 200 hostile strings (markup, `</style>`,
  comment and CDATA starts, `javascript:`, CSS `url(` and `@import`, right-to-left and zero-width
  marks, very long strings) placed in every text member of every node kind never produces an
  element, attribute or address that the input did not ask for (tested by parsing the output
  with `happy-dom` and comparing element and attribute lists).
- **Q10.5 Drawings.** `chartSvg` (bar, stacked bar, line, pie; at most 50 categories and 8
  series; a `<title>`; mirrored for right to left), `barcodeSvg` (Code 128 by own code; QR by
  the MIT library or own code, error correction M), `svgToString`; an attribute outside the
  allow-list is dropped; tests decode the Code 128 bars back to the value and compare the QR
  modules with known vectors.
- **Q10.6 Formatting.** `formatValue` and its helpers as design 2.12; a test proves the same
  output as `packages/blocks/src/fields/format.ts` for every field type in `en` and `ar-XB`.
- **Q10.7 E-mail builder.** `buildEmail` gives table-based HTML with inline styles and no
  outside address, and a plain-text version; snapshot tests.
- **Q10.8 Spreadsheet writer.** `buildXlsx` as design 2.26 and 4.1; the test unzips the file with
  `fflate`, reads the XML and finds every value with its type; no cell is written as a formula;
  sheet names are cut and cleaned; the file opens in the format's schema rules that the test
  checks (content types, relationships, workbook, sheets, styles).
- **Q10.9 Walk.** `definePrint`, `collectNeeds`, `buildTree` as design 4.1 (`visibleWhen`,
  features, migration, slots, a failing block left out and counted); tests with toy definitions.
- **Q10.10 Renderer adapter.** `packages/server/src/adapters/pdf.ts` as design 4.1: modes from
  `PDF_RENDERER_URL`, basic authentication from `PDF_RENDERER_AUTH`, the Gotenberg form fields,
  start and end margins mapped by direction, the error codes, the timeout, `pdfa` true only when
  confirmed; the fake writes the HTML into `FAKE_PDF_DIR` and returns a valid one-page PDF with
  the document's text; `readFakePdfs`. Tested against a local HTTP server that imitates
  Gotenberg (no browser). The Gotenberg field names are checked against gotenberg.dev if it can
  be reached; otherwise kept and the line of design section 8 is added to `docs/HUMAN_TODO.md`.
- **Q10.11 Stand-in and image.** `tools/print/renderer.mjs` (`pnpm print:renderer`) as design
  4.1, started by `pnpm dev:stack` (targets `dev` and `e2e`) with `PDF_RENDERER_URL` set for the
  API and the worker; port `PORTS.pdfRenderer` 3120; it stops with the stack.
  `tools/print/Dockerfile` with the pinned Gotenberg image, the Noto fonts and the flags of
  design 4.1 (checked as Q10.10). `.env.example` lines for the four variables of design 8.
- **Q10.12 Lock-down.** `e2e/print/lockdown.spec.ts`: the hostile document of design section 5
  (T10P) through the stand-in reaches no canary and no address, and the stand-in's `/__blocked`
  lists the attempts (so the test is not empty); `e2e/print/render.spec.ts`: a two-page sample's
  text, page count and an Arabic line read back with `pdfjs-dist`; `pnpm print:samples` writes
  the sample PDFs to `.tmp/print-samples/`; `pnpm test:live pdf` runs the hostile document and a
  sample against `PDF_RENDERER_URL` and prints what to check (design 8).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KP1 two-page sample through the stand-in, p95 of 10 runs | at most 3 s | `pnpm test:e2e e2e/print/render.spec.ts` |
| KP2 requests leaving the renderer for the hostile document | 0 | `pnpm test:e2e e2e/print/lockdown.spec.ts` |
| K6 shell size and navigation | not worse | `pnpm kpi:k6 --gate` |
| K1, K2 | unchanged (no tenant code) | `pnpm accept:run --only kpi:k1,kpi:k2` |

## What changes for people using the app

Nothing. The engine is used by tracks T10A and T10B.

## Frozen clauses changed

None.

## Out of scope

Print blocks and templates (T10A), report blocks (T10B), any procedure, table or job, PDF/A
production by the stand-in (Chromium cannot), deploying the renderer (owner task), pixel
comparison of documents (design 11: samples are looked at by the owner).

## Decisions taken by default

- QR: the MIT library `qrcode-generator` if the registry has it with that licence; otherwise an
  own encoder for versions 1 to 10, byte mode, error correction M.
- `pdfjs-dist` (Apache-2.0) is a development dependency used by the browser suites only; if its
  Node build does not load, the step reads text with a minimal stream inflater over `fflate` and
  says so in its report.
- Fonts named in the CSS: `"Noto Sans", "Noto Sans Arabic", "DejaVu Sans", sans-serif`; the
  stand-in uses what the machine has.
- Margins default to top 20, end 15, bottom 20, start 15 mm; paper A4 portrait.
- The stand-in serves one request at a time; a second waits.
- If part 8's check `egress-only` is on this branch after a merge of `main`, `packages/server/src/adapters/pdf.ts`
  is added to `tools/checks/egress-allow.json` with the reason "the platform's own PDF renderer at
  the fixed address `PDF_RENDERER_URL`" (design 4.1; `autobuild/CHAIN.md`, rule 10).

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T10PS01 | Package and model | build | `packages/print` with `package.json`, `tsconfig`, entry `src/index.ts` (types, `PAPER_SIZES`, `PRINT_LIMITS`); layout, dependency rules, `docs/ARCHITECTURE.md` §2 line; `packages/print/test/model.test.ts`. Proven by `pnpm verify` | sonnet, high | opus, medium | Q10.1, Q10.2 |
| T10PS02 | Value formatting | build | `src/format.ts`, `test/format.test.ts` comparing with the blocks' formatter. Proven by the test | sonnet, high | opus, medium | Q10.6 |
| T10PS03 | HTML builder | build | `src/html/{build,css,escape}.ts`; snapshot tests; `test/escape.test.ts` with the hostile corpus in `test/fixtures/hostile.json`. Proven by the tests, `pnpm check` | opus, high | fable, high (isolation: escaping is the renderer's first wall) | Q10.3, Q10.4 |
| T10PS04 | Charts and barcodes | build | `src/svg/{chart,code128,qr,serialize}.ts`; tests. Proven by the tests | opus, high | opus, medium | Q10.5 |
| T10PS05 | E-mail and spreadsheet | build | `src/email.ts`, `src/xlsx.ts`; `fflate` pinned; tests. Proven by the tests, `pnpm check:licences` | sonnet, high | opus, medium | Q10.7, Q10.8 |
| T10PS06 | Walk | build | `src/walk.ts`; `test/walk.test.ts`. Proven by the test | sonnet, high | opus, medium | Q10.9 |
| T10PS07 | Renderer adapter | build | `packages/server/src/adapters/pdf.ts`, export line; `packages/server/test/adapters/pdf.test.ts` with the imitation server; `.env.example` lines. Proven by the test, `pnpm check` (env-example) | opus, high | opus, medium | Q10.10 |
| T10PS08 | Stand-in and image | build | `tools/print/renderer.mjs`, `tools/print/Dockerfile`, `pnpm print:renderer`, port and start in `tools/dev/{lib,stack}.mjs`. Proven by `pnpm dev:stack --target e2e --no-seed` reaching `/health` (stopped afterwards) and `pnpm verify` | opus, medium | opus, medium | Q10.11 |
| T10PS09 | Lock-down and samples | test | `e2e/print/{lockdown,render}.spec.ts`, `tools/print/samples.mjs` (`pnpm print:samples`), `pnpm test:live pdf` entry in `tools/test/live.mjs`; `pdfjs-dist` pinned; `minPassed` raised. Proven by `pnpm test:e2e` | opus, high | fable, high (isolation: no request leaves the renderer) | Q10.12 |
| T10PS10 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k6 --strict`; `pnpm accept:run --only kpi:k1,kpi:k2`; `node tools/accept/run.mjs --floor`; KP1 and KP2 from the browser suite; the latest run of GitHub job `e2e` read | opus, medium | opus, medium | all |
| T10PS11 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (the package, the renderer path), `docs/RUNBOOK.md` (the renderer service, its flags, the live check), `docs/HOWTO.md` ("How to add a print block": `definePrint` plus a screen definition), `docs/HUMAN_TODO.md` (design 8), `docs/BUILD_REPORT.md`, `THIRD_PARTY.md` if needed. Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order and dependencies: T10PS01 first. T10PS02, T10PS04, T10PS05, T10PS06 need only T10PS01 and
may run in any order; T10PS03 needs T10PS02 (it formats nothing itself but shares the test
fixtures) and T10PS04 (it embeds `svgToString`). T10PS07 needs T10PS03 (`BuiltDocument`).
T10PS08 needs T10PS07. T10PS09 needs T10PS08. T10PS10, T10PS11 last, in that order.
