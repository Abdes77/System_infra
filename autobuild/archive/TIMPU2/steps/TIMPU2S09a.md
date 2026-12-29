# TIMPU2S09a · Acceptance and documents

## Outcome

The track is measured, documented and ready for its pull request. The reader of any of its documents knows that nothing has been measured with a real model. (Q40.440, and the proof of Q40.430 to Q40.439)

## Read

- docs/ARCHITECTURE.md section 6j (the form); docs/BUILD_REPORT.md, the last section; docs/HOWTO.md "Add an AI task" and "Run the AI evaluation"; docs/HUMAN_TODO.md items 12.TIMP-4 and 12.TIMP-9
- `grep -hE '^(- )?(KIMP|Ceiling|Used and estimated|Sizes|Fixed input|Risk|Left open|For TIMPU|Interface|Endings|State size|Model ids|Edit|Test corrected)' -A6 autobuild/reports/TIMPU2S0*.md`; the headers of packages/server/src/intake/documents/*.ts

## Owns

- docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/HOWTO.md, docs/HUMAN_TODO.md, docs/DECISIONS.md: added lines only
- docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/suites.json: only by the commands below (and the one deletion named there)

## Do not change

- Every source file and test. A fault found here is reported, not repaired: `STATUS: BLOCKED` with what fails, if it stops the acceptance.

## What to write

- **ARCHITECTURE**, a new section at the end, heading `## Rows out of a document's text (track TIMPU2)`: the files and what each does; the way of a document (`planPieces`, `estimateReading`, the confirmation of the caller, `startState`, `readPieces` until its ending is final, `toBundle`, `placesOf`); the table of endings (`hidden_only` among them) and what the caller does at each; that lines perhaps hidden are left out by `visible.ts` and how the person is told; what is sent and what never (file name, hidden text, tenant, records); why an invented value cannot reach a cell, and the two things the code cannot stop (a false value that stands in the document itself; a model's own words as the name of a column, marked `column_named_by_ai`); limits; money (a request a page, tokens a turn, the budget); the state is plain JSON and holds no value; where the evaluation lives.
- **HOWTO**: under "Run the AI evaluation" the lines for `intake.extract` (stand-in, live, `node tools/kpi/intake-extract.mjs`, the sizes command and the rule of the halves: tune on `tune`, read once on `read`), and one on adding a case.
- **HUMAN_TODO**: 12.TIMP-4 has the live run already: **add no second one**. Add under it, indented: the sizes command with `--live`, that `node tools/kpi/intake-extract.mjs --step <id> --report <file>` then writes KIMP33, the estimated cost of $25 to $40 for 3 repeats of the whole design's set, and which model ids do not work on the EU route (docs/RUNBOOK.md). Under 12.TIMP-9 one line: this track's code asks the model only when `intake.documents` is on.
- **BUILD_REPORT**, last section, heading `## Final build, track TIMPU2`: what was built; the readings; what was not verified, with these words: `quality with a real model is not measured: no key`; answer times, costs and the sizes of the pieces likewise (`calculated, not measured`); the stand-in's score named as a ceiling, not a quality reading; the picture cases left to TIMPU3; whether used tokens stay within half and twice the estimate, likewise. Then **the two edits in the finished packages**, agreed by the chain session, in one of two wordings. Look: `grep -c "'document'" packages/intake/src/table.ts`.
  - 1: a paragraph that starts `Edits made:` and names packages/intake/src/table.ts, packages/intake-docs/src/table.ts with its dependency line, and the corrected cases of packages/intake-docs/test/imports.test.ts, and packages/intake-docs/src/process/host.ts with its test (TIMPU2S08D: the reading process no longer reads `packages/intake` or a development package through a link) (the report of TIMPU2S08B has them).
  - 0: a paragraph that starts `Edits owed:` with the same files, that they wait for track TIMPU1's final head (step TIMPU2S08B), and that `DocumentBundle` in packages/server/src/intake/documents/types.ts stands in for them until then.

## Readings

- The gate wants exactly one row of this step per KPI: **before you repeat a reading, delete this step's own earlier row of that KPI** from docs/KPI_LOG.md, never another step's.
- `node tools/kpi/intake-extract.mjs --step TIMPU2S09a` once: KIMP33I and KIMP35 with their values, KIMP33 "not live". No figure of a stand-in run is ever called quality.
- `K6_STEP=TIMPU2S09a pnpm kpi:k6 --gate` once (a feature key is part of a package the app loads); compare with `git show origin/main:autobuild/kpi.json`.
- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`. The spec names `--only verify,…`; that entry stops after 1,000 s, less than a full run needs here, so your own full verify takes its place, as in the tracks before. Write it as a decision.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU2S09a').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it took 49 minutes on this machine and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu2s09a-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpu2s09a-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPU2S09a.md` (the readings' commands write `autobuild/kpi.json`). Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPU2`, one line each, starting `- TIMPU2S09a:`.
- **A test with a time limit that fails** is run once more alone, with nothing else running: if it passes, its figure goes into the report under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.

## Done when

- `pnpm verify` exits 0 (run by you as above, after the documents are written; the report has `Verify: exit 0`)
- docs/KPI_LOG.md has exactly one `TIMPU2S09a` row for each of KIMP33, KIMP33I, KIMP35 and K6; the last three are at target, KIMP33 is null and "not live"
- `pnpm accept:run` as above, `node tools/checks/findings.mjs --report` and `node tools/checks/report.mjs` exit 0
- the documents have the sections above, with no line removed from any of them
- the report has `KIMP33: not live`, `KIMP33I:`, `KIMP35:`, `K6:`, `Edits made:` or `Edits owed:` (as in BUILD_REPORT), `Deploy: nothing`, `Deleted files: none`, `Frozen: none` and `For the chain session:` (what TIMPU must pass and gets; that a run checks `intake.ai` itself since TIMPU2S08C; what `hidden` and `hidden_only` tell the person; what TIMPU3 adds; the open risks)

## Out of scope

- The pull request, the lane into `main`, archiving the run: the orchestrator's (autobuild/COORDINATION.md section 3).
