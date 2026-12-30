# TIMPUS10 · The outside reader joined

> **NEEDS TIMPUR IN MAIN.** The run is paused before this step until `origin/main` holds track TIMPUR (`drawCuts` in `@erp/intake-docs`, the runner in
> `packages/server/src/adapters/document-reader.ts`) and is merged into this branch. `node autobuild/steps/timpu-gate.mjs timpur` must exit 0 before
> anything else; if it does not, report BLOCKED. It does not need TIMPS.

## Outcome

The port is `readDocument` and `drawCuts` with TIMPUR's runner, in one file, and stays empty in every server that has no settings for an outside reader: today
all of them. A real page and a real place on it are drawn in a test.

## Read

- autobuild/steps/TIMPU-common.md; autobuild/CORRECTIONS.md 1 to 5; docs/design/part-40.md 15.1 to 15.4, 15.8
- TIMPUR as built, which wins over every document: its spec and closing report (autobuild/archive/TIMPUR/), `adapters/document-reader.ts`, `drawCuts` and its types, its stand-in
- packages/server/src/intake/{document-reader,document-page}.ts; where the job host and the API start (`registerIntakeJobs`, `registerReader`); the reports of TIMPUS01b, TIMPUS03a and TIMPUS06

## Owns

- packages/server/src/intake/document-outside.ts (new), `document-reader.ts` (its copies of `DrawInput` and `DrawnCuts` become the package's types), `document-page.ts`, the one line at each start that fills the port
- packages/server/test/intake/{document-outside.test.ts (new),document-stand-in.ts,document-page.test.ts,document-reader.test.ts}; .dependency-cruiser.cjs (a rule that forbids, made to name the one file); docs/{ARCHITECTURE,HOWTO,RUNBOOK,DECISIONS}.md (this track's sections); autobuild/FABLE_OWED.md

## Do not change

- `packages/intake-docs`, `adapters/document-reader.ts`, `adapters/document-machines.ts`, tools/checks, egress-allow.json. A defect there: a finding for TIMPUR

## Interfaces

- `outsideReader(runner: ReaderRunner): OutsideReader` is `read: readDocument(input, runner)`, `draw: drawCuts(input, runner)` and nothing else. `document-outside.ts` is the only production file with a value import of `@erp/intake-docs`, and only of these two (`timpu-gate.mjs outside` holds it to that).
- The port is filled only when TIMPUR's own function says that the outside reader has all its settings; a missing one leaves it empty, stops no start and is no error. No setting is added or given a value here.
  **TIMPUR may have closed without its binding** (its decision 2: a ruling was missing). Then there is no such function and no runner for a running server: build and test `outsideReader(runner)` against TIMPUR's stand-in, add no line at any start, leave the port empty, and write under `For the chain session:` that this line is owed by whoever lands the binding. Invent neither. `processRunner` is never named: with half the settings, a wrong one, or no machine a document waits as `reader_unavailable`.
- `drawCuts` takes at most 20 `places` and 1 to 20 `strips` (fractions of the turned page), and answers `hiddenText`, always `unknown` until TIMPUR's step S01A is in. A page shown to a person is not held back by it; no picture whose `hiddenText` is not `none` goes to a model. A test holds that `document-page.ts` hands nothing to the model.
- `intake.documents` stays off: this step switches nothing on (15.8).
- What `drawCuts` checks itself (size, order, form of each JPEG) is not checked twice in `document-page.ts`; what it does not check stays (bytes, one picture for one).
- The hosted bundle holds no picture decoder and no parser process: build it as `tools/build/functions.mjs` does and look (CORRECTIONS 1 says how it failed before). Loading `document-outside.ts` loads no canvas.
- `realReader()` of the stand-in now draws with `drawCuts` and the package's own test runner, or TIMPUR's stand-in if it is the better fit.

## Done when

- `timpu-gate.mjs tests packages/server/test/intake/document-outside.test.ts packages/server/test/intake/document-page.test.ts packages/server/test/intake/document-reader.test.ts packages/server/test/intake/document-collect.test.ts` passes: a PDF page, a place on it and a photo really drawn; a value's place shows that value (compare with the made-up document's known box); no settings,
  half of them, a runner that rejects: the port empty or `later`, never a process on this machine
- The hosted bundle builds, and a test or the report shows that it holds neither canvas nor parsers: `Bundle:` with its size before and after
- `timpu-gate.mjs tests packages/server/test/isolation/intake-documents.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/intake.test.ts` passes
- `node autobuild/steps/timpu-gate.mjs timpur`, `outside`, `fences`, `owed TIMPUS10` and `phases` exit 0
- The report holds `Merged:` (the commit of main), `Bundle:`, `Deploy:`, `For the chain session:`, `Not verified:` (no live machine)

## Out of scope

- An account, a key, a deployment, the live trial (TIMPUR's); picture pages through the model (a step of their own, TIMPU-common.md "For the session").
