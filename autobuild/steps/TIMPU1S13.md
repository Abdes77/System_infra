# TIMPU1S13 · Acceptance and documents

## Outcome

The track's two KPIs and its speed are read once more from the finished package and written down, one full `pnpm verify` has really ended with exit 0, and the
shared documents say what exists, how to add a kind of document, and what waits for the owner.

## Read

The shared documents are large (docs/DECISIONS.md over 2 MB): never open them whole; take a section with `awk -v h='<heading>' '$0==h{s=1;print;next} /^## /{s=0} s' <file>`, a place with `grep -n`.

- autobuild/SPEC.md: Q40.415, KPIs, "Corrections"; docs/design/part-40-documents.md: section 1, D3, 10.1; autobuild/steps/TIMPU1S14.md
- of autobuild/reports/TIMPU1S*.md and *.review.md: `grep -h -A3 'Existing code:\|Rule 14:\|Design gaps:\|Deviations\|Repairs:\|Open:'`
- docs/ARCHITECTURE.md: `## 2. Dependency rules` (the list and the point on `packages/regions`), `## AI evaluation toolkit (track TEVL)` as a model; docs/HOWTO.md: `## Add a country pack` (its form); docs/BUILD_REPORT.md: its last section `## Final build, track ...`; docs/HUMAN_TODO.md: `## Country pack: United States (track T14U)` (its form);
  the first 8 lines of docs/KPI_LOG.md; the track's section of docs/DECISIONS.md; the last rows of THIRD_PARTY.md

## Owns

- Added lines only: docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/DECISIONS.md (in this track's section), docs/KPI_LOG.md, docs/HUMAN_TODO.md, THIRD_PARTY.md (a row the reports show is missing)

## Interfaces

1. Run `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S13`; the lines are in `.tmp/timpu1-tests.log`. Copy `KIMP31:`, `KIMP32 attacks:` and `KIMP32 damaged:` into the report exactly; `Speed: <start>, <lines>, <drawing>`; `Test time: <s> s`.
2. docs/KPI_LOG.md: one row each for KIMP31 and KIMP32 (`| <today> | TIMPU1S13 | KIMP31 | <the line without its name> | target met; ... |`; KIMP32's reading holds both lines without their names), the same figures as in the report; never a second row on a retry. Not into `autobuild/kpi.json`.
   The gate refuses a missed target: then report `STATUS: BLOCKED` with the printed line.
3. docs/ARCHITECTURE.md: `intake-docs   -> (none)` in the list of section 2 and a point below it (what may import it: nothing yet; server-only through `serverOnly`; no script SDK); a section `## Reading documents (track TIMPU1)` at the end: what it reads and answers, exact first, the entry, the parent's side and `ReaderRunner` (what a runner must
   do, that none ships, that the entry refuses `fetch` but nothing refuses `node:net`), hidden text, limits, places and their counting, going on by `resume`, pictures and bands, the testing entry with the 60 documents and `scoreExtraction`, what is left out. For a server that will use it: `pdfjs-dist`'s folders, `@napi-rs/canvas`'s binary and the entry file must be deployed beside the bundle.
4. docs/HOWTO.md: a section `## Add a kind of document` (the kind, the reader's contract, one entry in `src/core.ts`, `readMany` in tests, hidden text, limits, a made-up document and `make-documents.mjs`, attacks and damaged files).
5. docs/HUMAN_TODO.md: a section `## Reading documents: allow the reading process (track TIMPU1)` at the end, for the owner, in plain words:
   - the decision: may this one file start a process in production? The two changes exactly as autobuild/steps/TIMPU1S14.md has them, and that TIMPU1S14 is written and not built;
   - until then: no production code can start the reading process, so nothing in production may read a document through this package; TIMPU cannot go live, and TIMPU2's and TIMPU3's measurements that start from files need a runner in their own test code;
   - the way that needs no change of a check, described and not built: the reader as a service of its own, as the PDF renderer is (`PDF_RENDERER_URL`, packages/server/src/adapters/pdf.ts): a small container or function whose platform sets memory and time, holding only the entry, with no secret and no way out to the network; the server gets a `ReaderRunner` that speaks to it over
     HTTPS with the platform's key. It keeps the measured limits, adds the refusal of the network, costs a service to run and one entry in `tools/checks/egress-allow.json` of the kind the renderer has (say so: that is a change of the list, though not of its rule). Add any other way the reports name.
6. docs/BUILD_REPORT.md: a section `## Final build, track TIMPU1` at the end, in the form of the last one: what was built, the steps, TIMPU1S14 waiting, commands with results, the KPI table with target and reading, "Not verified" (real scans and photos; handwriting is a font; PDF producers other than Chromium and LibreOffice; any runner but the one of the tests; the hosted build), "What changes for people using the app: nothing yet".
7. docs/DECISIONS.md, one line each if missing: the packages taken and left out, no HEIC, unsure means no table, the runner as a parameter (`ReaderRunner`) and who decided it, each design gap the steps settled; and how the acceptance measures `verify` (item 8), citing autobuild/CHAIN_C.md difference 5 and difference 8.
8. The spec's acceptance is `pnpm accept:run --only verify,check:selftest --strict`. Its `verify` suite stops at 1,000 s, and `pnpm verify` takes 1,150 to 1,570 s here with every test passing; so the gate runs `check:selftest` and the reviewed checks through `accept:run`, and your full run to its end stands for `verify` (as in tracks T14C and T14U). No limit is raised.
   You do not run `accept:run`; the gate does.
9. The clone must be a full one (`git rev-parse --is-shallow-repository` prints `false`), else the frozen check fails: if not, report it, change nothing.

The report also has: `Deploy: nothing` (no variable, no start-up check, no migration), `Deleted files:` (`git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`: none), `Waiting for the owner:` (item 5 in short, the exact two changes included), `For the chain session:` (design gaps and contradictions of the reports, one line each).

## Done when

- the documents of items 2 to 7 have their lines and nothing in them was removed
- the report has the lines above, equal to what the tests printed
- the commands of the gate note pass and the report has its lines, the full `pnpm verify` included

## Out of scope

- Repairs; `pnpm test:e2e`, merging `main` and the closing message (the track session, `autobuild/CHAIN.md`).

## Do not change

packages/**, tools/**, apps/**, templates/**, e2e/**, root configuration, `.dependency-cruiser.cjs`, `docs/acceptance/**` (the gate's run writes it) and every document not named under "Owns". A failure is reported, not repaired: `STATUS: BLOCKED` with the command and the last thirty lines of its output.

Exception, in every step: `packages/intake-docs/test/shapes.test.ts` lists exactly what the package's two entries export. A step whose brief
makes an entry export a new name adds that name to the list there (the list stays exact and complete; no other line of the file changes).

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S13
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S13
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S13          # last, after the report is written
    node autobuild/steps/timpu1-checks.mjs final
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

The full `pnpm verify` is not in the gate (1,150 to 1,570 s here, 1,000 s allowed). You run it once, last, when all else passes; read only
the tail of its log:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S13.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S13.json    # only after "exit 0"

Start no other verify while it runs, and change nothing but `docs/` and your report after it began. A later attempt needs a run of its own.
Report line: `Verify: exit 0 in <s> s`, never for a run with a red test: a test of this package is repaired; one of another package that this step
does not touch is run alone and noted, then the whole runs again. Leave no process running.
