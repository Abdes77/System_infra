# TIMPU1S13 · Acceptance and documents

## Outcome

The track's two KPIs and its speed are measured once more on the finished package and written down, one full `pnpm verify` has really
ended with exit 0, and the shared documents say what now exists and how to add a kind of document.

## Read

- autobuild/SPEC.md: Q40.415, KPIs, "Decisions taken by default"; docs/design/part-40-documents.md: section 1, D3, 10.1
- autobuild/reports/TIMPU1S01.md to TIMPU1S12.md with their reviews: `Existing code:`, `Rule 14:`, `Design gaps:`, `Deviations:`, limits, findings
- docs/ARCHITECTURE.md: section 2 (the list and the points on `packages/regions` and `packages/ai-evals`), the section `## AI evaluation toolkit (track TEVL)` as a model; docs/HOWTO.md: "Add a country pack" (its form);
  docs/BUILD_REPORT.md: the last section `## Final build, track ...`; docs/KPI_LOG.md lines 1 to 8; docs/DECISIONS.md, the section of this track; THIRD_PARTY.md, the last rows

## Owns

- Added lines only: docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/DECISIONS.md (in this track's section), docs/KPI_LOG.md, THIRD_PARTY.md (a row the reports show is missing)

## Interfaces

1. **Before you start:** this step needs a real exit 0 of `pnpm verify`, so the branch must hold pull request 103 of `main` (it repairs packages/server/test/limits/import-start.test.ts). The track session merges that `main` before it issues this step. Check with
   `git log --oneline HEAD | grep -m1 'pull request #103'` and `pnpm test packages/server/test/limits/import-start.test.ts`. The second form of the `Verify:` line that earlier steps could use is **not** accepted here.
2. `pnpm test packages/intake-docs`; take the lines `KIMP31:`, `KIMP32:`, `Speed lines:`, `Speed drawing:`, `Speed process:` from its output and the time of all its files together.
3. docs/KPI_LOG.md: a row each for KIMP31 and KIMP32 (`| <today> | TIMPU1S13 | KIMP31 | <reading> | target met |`, or `target missed; <what>`); never a second row on a retry. Not into `autobuild/kpi.json` (the KPIs of the product).
4. docs/ARCHITECTURE.md: `intake-docs -> (none)` in the list of section 2 and a point below it (what may import it: nothing yet, TIMPU2 and TIMPU come first; server-only through `serverOnly`; no script SDK); a section `## Reading documents (track TIMPU1)` at the end: what it reads and answers, exact first, its own process and what kills it, hidden text, limits, places and their counting, going on by `resume`, pictures and bands, the testing
   entry with the 60 documents and `scoreExtraction`, what is left out. For a server that will use it: `pdfjs-dist`'s folders (fonts, character maps, WebAssembly) and `@napi-rs/canvas`'s binary for its platform must be deployed beside the bundle, and the child's entry file must be built and named.
5. docs/HOWTO.md: a section `## Add a kind of document` (the kind, the reader's contract, one entry in `src/core.ts`, the process, hidden text, limits, a made-up document and `make-documents.mjs`, the hostile set).
6. docs/BUILD_REPORT.md: a section `## Final build, track TIMPU1` at the end, in the form of the last one: what was built, the steps, commands with results, the KPI table with target and reading, "Not verified" (real scans and real photos; handwriting is a font; PDF producers other than Chromium and LibreOffice), "What changes for people using the app: nothing yet".
7. docs/DECISIONS.md, one line each if missing: the packages taken and left out, no HEIC, unsure means no table, the reader's own process (and that no `worker_threads` worker is used), each design gap the steps settled; and how the acceptance measures `verify` (item 8), citing autobuild/CHAIN_C.md difference 5 and difference 8.
8. The spec's acceptance is `pnpm accept:run --only verify,check:selftest --strict`. Its `verify` suite stops at 1,000 s, and `pnpm verify` takes 1,150 to 1,570 s on this container with every test passing; so the gate runs `check:selftest` and the reviewed checks through `accept:run`, and your full run to its end with exit 0 stands for `verify` (as in tracks T14C and T14U). No limit
   is raised. If your run ends under 1,000 s, say so. You do not run `accept:run`; the gate does.
9. Last: the full `pnpm verify` in the background after `pg_ctlcluster 16 main start`; after its exit 0 `cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S13.json` and the line `Verify: exit 0 in <s> s`.

The report also has these lines: `KIMP31:`, `KIMP32:`, `Speed:`, `Deploy: nothing` (no variable, no start-up check, no migration), `Deleted files:` (what
`git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints: nothing), `For the chain session:` (design gaps and contradictions of the reports, one line each).

## Done when

- the documents of items 3 to 7 have their lines; nothing in them was removed; `node tools/checks/kpi-log.mjs KIMP31` and `KIMP32` exit 0
- `pnpm test packages/intake-docs` passes; a missed target is written as missed
- `node tools/verify.mjs --only check` exits 0
- the report has the lines above
- one full `pnpm verify` ended with exit 0 and its line is in the report

## Out of scope

- Repairs; `pnpm test:e2e`, merging `main` and the closing message (the track session, `autobuild/CHAIN.md`).

## Do not change

packages/**, tools/**, apps/**, templates/**, e2e/**, root configuration, `.dependency-cruiser.cjs`, `docs/acceptance/**` (the gate's run writes it) and every document not named under "Owns". A failure is reported, not repaired: `STATUS: BLOCKED` with the command and the last thirty lines of its output.
