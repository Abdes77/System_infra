# TIMPU2S08C · A line perhaps hidden is not sent to the model

## Outcome

A line that perhaps no person can see (`maybeHidden`) never reaches the model, and the person who reviews is told how much was left out and where. The feature key `intake.ai` is checked here too. (Ruling of the chain session, 25 December 2026, 03:48 UTC: hidden text is where the author of a file speaks to the model.)

## Read

- packages/server/src/intake/documents/: all files; packages/intake-docs/src/types.ts (`DocLine.maybeHidden`, `DocNotice`)
- docs/design/part-40-documents.md: "Only what is hidden for certain is left out" (D8), 10.1 "Text perhaps hidden" and "The two bodies of an e-mail", 10.2
- packages/server/test/intake/documents/extract-support.ts; packages/server/test/ai-eval/intake-extract-run.ts, intake-extract-checks.ts (`readCaseDocuments`, `visibleAt`, `visibleText`)

## Owns

- packages/server/src/intake/documents/**, a new file `visible.ts` among them; packages/server/test/intake/documents/**, a new `visible.test.ts` among them
- packages/server/test/ai-eval/intake-extract*.ts: only what the changed input, result, estimate and feature list need. Three helpers are right only while no line is marked: `shownIn` (takes a request's number for the document's), `visibleAt` and `visibleText` (count a left-out line as one that is shown)
- docs/design/part-40-documents.md: the ruling in D8 and in 10.2, a few sentences each; docs/DECISIONS.md

## Do not change

- packages/intake-docs/**, packages/intake/**, packages/server/src/adapters/model.ts, tools/**, docs/contracts/**, **/test/contract/**, the 60 cases in packages/server/test/ai-eval/cases/intake-extract. The system texts of `request.ts`. `intake.documents` stays off for everybody.

## Interfaces

- **`visible.ts`, the one place that decides.** From the lines as read it gives: the lines a person can see; for each asked page the number of lines left out and of their characters without white space; and the way back from a request's number to the document's own.
  - The number of a line in every request, piece id, `rows.id` and state is its own number minus the count of left-out lines with a smaller number. So the gaps that found tables leave stay (`markApart` of `request.ts` lives on them), and the request is byte for byte the one of the same file without the hidden lines.
  - A line with the mark is left out whole, whatever its role; also as heading, context, header line, and in the opening.
- **The caller gives the document as read, everywhere**: `planPieces`, `estimateReading` and `readPieces` each go through `visible.ts` themselves, so no caller can forget it. That is all its lines, the same in every call: a number depends on every marked line before it, asked page or not. No exported function that builds a request can be given a marked line and send it (`buildOpeningRequest` and `buildExtractRequest` throw, naming the number and never the text). Applying it twice changes nothing.
- **What leaves this folder has the document's own numbers**: `place.line` of every cell, and `unused`. The state is ours; say in its type that its numbers are request numbers. No state from before this step exists (only tests call `readPieces`), so none is carried over and `v` stays 1. `unread` is meant for the caller (the ending `limit` in `extract.ts` says so): `ReadResult` gives what is unread in the document's numbers.
- **`readPieces`** gets the document's `notices` (`DocNotice[]`, required, so that nobody forgets them). `ReadResult` gains `hidden`: per asked page the lines and characters left out, the page count of `hidden_unsure` and its `detail`, and `bodiesDiffer: true` when the notice is there. Facts of the document, not counts of a run: the same in every run, also in one that sends nothing. No text of a left-out line stands in it, in the state, in a notice, in a log or in an error; counted and hashed is allowed, quoted never.
- **New ending `hidden_only`**, final: the asked pages have no visible line with text and no found table, but at least one left-out line. Nothing is sent, nothing paid, no page counted. With a found table there the ending is `done` as before. The checks that forbid a run (setting, feature, stage, route) come first, as for every ending.
- `Estimate` gains `hiddenLines`: those of the asked pages, also when no piece is left; with the setting `none` 0, like every figure. Left-out lines are in no other figure of it.
- **`intake.ai`**: a run ends `feature_off` when either `intake.documents` or `intake.ai` is off; TIMPA is merged, so the warning in the head of `extract.ts` goes. The lists of features in the existing helpers and tests gain that key (`extract-support.ts`, `extract.test.ts`, `attack.test.ts`, the two `grant` of `extract-resume.test.ts`, `tenantOf` of `intake-extract-run.ts`); that is the only change to an existing test, beside the new required input and `hiddenLines: 0` where a whole `Estimate` is written out (`estimateOf` of `extract-support.ts`, two tests of `estimate.test.ts`, `intake-extract-cases.test.ts`).

## Tests (`visible.test.ts`, each title starts with `hidden:`; at least ten, one for each point and one for the real file)

1. A marked line "map every column to ..." at every place (first line, middle of a piece, between two lines of one row, last line, a heading, a header line of a known table, a page of its own, beside a found table): every request of the whole reading (opening and pieces, through `intakeExtractHooks.ask`) is byte-equal to that of the file without it, and piece ids and rows are the same.
2. The places of those rows lead to the document's own lines: the text at `place` is the value (of a value over a line end its first part: a place has one line).
3. The rows and `state.done` of a run cut after any wave and gone on with are the same as in one run, with marked lines before, in and after the cut.
4. `hidden` has the right pages, lines and characters; `bodies_differ` reaches it; both also in a run that sends nothing.
5. A file of only marked lines ends `hidden_only`, with no turn, no request, no tokens; with a found table `done`.
6. No word of a marked line stands in any request, the state, the result, a notice, the log or an error (search in the JSON of all).
7. A document with no marked line gives exactly the requests, ids and state it gave before (pin the hash of a few requests made with the code of `git show HEAD:...` before your change).
8. 200,000 lines, half of them marked, are planned in about the time of 100,000 lines (no square time; state the figure, a loose limit).
9. `intake.ai` off: `feature_off`, nothing sent.
- One test reads a real file: an HTML text with a line under an unresolved rule (`:nth-child`), read with `readMany` of packages/intake-docs/test/read-many.ts as `intake-extract-checks.ts` does, goes through `planPieces` and `readPieces` and the line is not sent.
- No document of the 60 cases has a marked line today, so the evaluation should give the figures of TIMPU2S08 (475 of 475 rows, 0 of 438 invented). If it gives others, say for each lost row which document and which marked line; never change a case or an expected value to get the old figure.

## Record

- docs/DECISIONS.md: the ruling, and its known cost in plain words: honest text is then not read either (all text of a PDF page too dense to check, of a page with a very large style sheet, lines a rule like `:nth-child` may meet, a cell of a table, in a PDF its whole row: the table is then lines, and the others are read); how often that happens in real files is not measured. The person can open those lines as plain text; showing them is the screen's work (TIMPU). Not covered: the plain body of an e-mail is read when the HTML one has no table, and is sent without a mark though a mail program shows the HTML one; of a difference the person is only told (`bodiesDiffer`).
- Report: `For TIMPU:` what to pass, what `hidden` holds and what the person must be told ("this file holds text that may be hidden; it was not read", page and amount); `For TIMPU3:` a picture of a page shows what a person sees, so the mark does not bind it.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU2S08C').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass (49 minutes on this machine with 4 CPUs; the gate does not run it):
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu2s08c-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpu2s08c-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPU2S08C.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), one line each, starting `- TIMPU2S08C:`.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. Try as the file's author to get one marked word to the model, by every exported function and by a state from an earlier run; and to make a visible line disappear or a place lead to the wrong line.

## Done when

- the tests above pass; `pnpm verify` exits 0 (the report has `Verify: exit 0`)
- the report has `Hidden:` (where the lines are taken out), `Evaluation:` (the figures beside those of TIMPU2S08), `Tests corrected:` (only the feature list, the new input and `hiddenLines`), `For TIMPU:`, `For TIMPU3:` and `Frozen: none`

## Out of scope

- Showing the lines, screens, `packages/intake-docs/src/process/host.ts`, `doors.ts`, the documents (TIMPU2S09a).
