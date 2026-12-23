# TIMPU2S06 · Running the evaluation

## Outcome

`pnpm test` runs every case through `readPieces` and `toBundle`, and the losses that are our own code's are found and repaired. **No model can be asked here (no key): nothing in this step measures a model.** (Q40.438, and the part of Q40.436 on input tokens)

## Read

- packages/server/test/ai-eval/runner.ts lines 30 to 100 and 246 to 285 (`runStepCase` is the pattern)
- packages/server/test/ai-eval/intake-extract-case.ts, intake-extract-checks.ts, one case of each kind; the header and signatures of the files in packages/server/src/intake/documents

## Owns

- packages/server/test/ai-eval/intake-extract-run.ts, intake-extract.test.ts (new); docs/DECISIONS.md

## Do not change

- `packages/intake/**` and `packages/intake-docs/**` (finished tracks: a fault there goes into the report, under `For TIMPK:` or `For TIMPU1:`), `packages/server/src/adapters/model.ts`, `tools/checks/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure, job or screen.
- A test or check is never weakened, skipped or special-cased to get a pass.
- **The judge** (the cases, case.ts, intake-extract-case.ts, intake-extract-checks.ts, the existing tests) is not changed to get a pass. If a line of it is truly wrong against this brief, the design's rule or the document itself, correct that line and name file, old and new line and the reason, all on lines that start with `Tests corrected:` in your report. Your reviewer confirms each one or undoes it. New cases and tests go into new files or are added.
- packages/server/src/**, with one exception: a fault of src/intake/documents that a case shows gets the smallest repair, with a test in packages/server/test/intake/documents, under `Deviations`. It may be looked at in any document. The two system texts, `LIMITS` and `ESTIMATE` are not touched.

## Interfaces

**The run** (`intake-extract-run.ts`): `runExtractCase(case, document, { live, limits? }): Promise<ExtractOutcome>` does what TIMPU's job will do: `planPieces`, `estimateReading`, `startState`, then `readPieces` with a deadline 20 s away, the state through JSON, again and again until the ending is final (more than 400 calls is a failure), then `toBundle` and `placesOf`. It puts `intakeExtractHooks` in place (runtime, daily counter and usage without a database; `ready` and `ask` on the stand-in only) and takes them away in a `finally`. On the stand-in `ask` sets `setMockFixtures` just before `askModel`, matched on the whole user text, with `expectedOpening`, `expectedPiece` or the case's `obeys`. It sums usage and seconds, and catches what the console got.

**The tests** (`intake-extract.test.ts`), under a `describe` that says "harness on the stand-in, not a quality reading". All documents are read once, by one reading process. Titles are read by a command of the next step, so they are exactly:
- `[<kind>] intake.extract.<name>`, one for each case; a case with `proof: "model"` ends in ` (live only)`.
- `[invented] <document id> <n>`, one for each `text` document with rows and each `clean` one that has a turn: the same reading, with `n` invented values mixed into the answers, at least one in every row given and 100 in all. The test counts how many reach the bundle and wants 0.
- `[tokens] <document id>`, one for each `text` document: the sum of `textTokens(system + user)` over the requests really sent lies between half and twice the stand-in's own count of the same input. Input only: the stand-in has no thinking, so its output says nothing. **The comparison of all used tokens with the estimate (Q40.436) needs a live run and is not measured.**

**The ceiling.** With the stand-in's right answers every row of every document should be right. Where one is not, a piece border, a context rule or the value lookup loses it: name each cause and repair what is ours. The figure is called "ceiling" everywhere, never quality.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU2S06').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu2s06-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpu2s06-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPU2S06.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPU2`, one line each, starting `- TIMPU2S06:`.
- **A test with a time limit that fails** is run once more alone, with nothing else running: if it passes, its figure goes into the report under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `intake-extract.test.ts` passes: every case, at least 100 invented values and none in a bundle, the input tokens
- `pnpm test packages/server/test/ai-eval` passes; KX1, KX2 and KX7 count the same cases as before
- the report has `Ceiling:` (by half, group and language), `Invented:`, `Input tokens:` (lowest and highest ratio) and `Case findings:`

## Out of scope

- cli.ts, the report, the sizes and the KPI command (TIMPU2S06B). Changing the instructions, sizes or factors for a figure of the stand-in.
