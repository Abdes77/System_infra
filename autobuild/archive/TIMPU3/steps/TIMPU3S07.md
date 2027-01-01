# TIMPU3S07 · Acceptance and documents

## Outcome

The track is measured, documented and ready for its pull request. Whoever reads its documents knows that no real model has seen a picture yet, and that nothing in a running server does this. (Q40.458, and the proof of Q40.450 to Q40.456)

## Read

- docs/ARCHITECTURE.md, section "Rows out of a document's text (track TIMPU2)" (the form); docs/HOWTO.md "Add an AI task" and "Run the AI evaluation"; docs/HUMAN_TODO.md item 12.TIMP-4; docs/BUILD_REPORT.md, the last section; docs/design/part-40-documents.md, D8, D16 and section 10.2
- `grep -hE '^(- )?(Interface|Hidden|Held back|Seam|State size|Work|KIMP|Ceiling|Places|Sizes|Risk|Left open|For TIMPU|For TIMPUR|Errors kept|Tests corrected):' -A6 autobuild/reports/TIMPU3S0*.md`; the headers of the new files in packages/server/src/intake/documents/

- **Start from the draft**: `git apply --3way autobuild/handoff/TIMPU3/TIMPU3S07.patch && git reset -q` (nothing else staged), then autobuild/handoff/TIMPU3/TIMPU3S07-NOTES.md: its blanks and doubts. The draft was written before TIMPU3S06 ended: correct it by TIMPU3S06.md, TIMPU3S06.review.md, TIMPU3S06B.md and, if there, TIMPU3S06B.review.md; take the ceiling figures from this step's own evaluation.
- Pull request 331 (track TIMPUR: `drawCuts`, `hiddenText` of the real reader) is not in main and is not waited for. HUMAN_TODO `TIMPU3-2` and the report's `For the chain session:` name what follows when it is: page-source.ts hands on what `drawCuts` says; `LIMITS.bandOverlapRows` becomes 150; `expect.lost` goes out of picture-scan-03 and picture-scan-11.

## Owns

- docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/HOWTO.md, docs/HUMAN_TODO.md, docs/DECISIONS.md, docs/design/part-40-documents.md: added lines only
- docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/suites.json: only by the commands below, but for the one deletion named there

## Do not change

- Every source file and test. A fault found here is reported, not repaired: `STATUS: BLOCKED` if it stops the acceptance.

## What to write

- **ARCHITECTURE**, a new section at the end, heading `## Rows out of pictures (track TIMPU3)`: the new files and what each does (picture-loop.ts too, and `state.openPictures` beside `state.open`); the way of a picture page (look, turn, bands or whole, halving, the own look of a page without rows, joining, the heading above a piece); `PageSource`, that only test code implements it today, and that `drawCuts` of track TIMPUR takes its place in one file; the hidden rule in its six points, the three values of `hiddenText`, and what the person is told (`pictures_held`, `pictures_held_back`); what goes to the model with a picture and what never; that no code can check a value read from a picture, how it is marked (`marksOf`) and that its place is approximate; the limits and the estimate, which counts every picture page as sent; that the server decodes no picture. Under a line `Security notes:`: the rule on hidden text knows text objects only, faint writing inside a scan or a photo is not found, and what bounds it (no tools, every value marked as not checked, nothing written before a person confirms).
- **HOWTO**, under "Add an AI task": sending a picture to the model (`files` of a user message, the two types, the limits, what an error keeps, `pictureTokens`). Under "Run the AI evaluation": the picture cases, their halves, the sizes command.
- **HUMAN_TODO**, under 12.TIMP-4, indented, no second item: `TIMPU3-1` the same live run gives KIMP34 (`node tools/kpi/intake-extract.mjs --step <id> --report <file>`), and before it the sizes command with `--live` (`intake-extract-picture-sizes.ts`); `TIMPU3-2` (Claude, before `intake.documents` is switched on for anybody): the reader outside the server must say `hiddenText` of each drawn page (Q40.715, step TIMPURS01A) and its `PageSource` must hand it on; until then the value is `unknown` and no page of a PDF is sent as a picture, only photos. Its limit stays: text objects only.
- **BUILD_REPORT**, last section, heading `## Final build, track TIMPU3`: what was built; the readings; what was not verified, with the words `quality with a real model is not measured: no key` and `calculated, not measured` (costs, times, band sizes); the stand-in's score named `a ceiling, not a quality reading`; Q40.457 and whose it is now; what the design said differently (D8) and that the ruling wins; which evaluation documents are `none` and how that was measured; faint writing that is part of a scan's or photo's own pixels cannot be told by code.

- **docs/design/part-40-documents.md**: one correcting line each, added right after the paragraph it corrects, nothing else touched, each starting `*Corrected by TIMPU3S07:*`. D8: a picture page is sent only when its drawing shows no text that may be hidden (`hiddenText` `none`, Q40.715), else it is held back and told. D16: beside the bands of a picture page no page number, line or notice is sent, and a page held back is not sent at all. 10.2: the ending `pictures_held`, `hiddenText` checked on every draw, and `PageSource` in place of `bytes` in `readPieces`.

## Readings

- **Before you repeat a reading, delete this step's own earlier row of that KPI** from docs/KPI_LOG.md, never another step's: the gate wants exactly one each.
- `node tools/kpi/intake-extract.mjs --step TIMPU3S07` once: KIMP33 and KIMP34 "not live", KIMP33I, KIMP35.
- `KX_STEP=TIMPU3S07 pnpm kpi:ai --gate` once: KX1, KX2 and KX7, the other AI tasks.
- `intake-extract-picture-sizes.ts` once without `--live` (exit 0, about 15 s; its seconds mean nothing): no test covers `measureBands`. Say so in HUMAN_TODO `TIMPU3-1`: run it on the stand-in before the paid live run.
- None of these may run beside another or beside other tests.
- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`. The spec names `--only verify,…`; that entry stops after 1,000 s, less than a full run needs here, so your own full verify takes its place, as in TIMPU2. Write it as a decision.

## Working on this machine

- **A session may be cut off.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests.
- `pg_ctlcluster 16 main start && pnpm db:setup` once before any test.
- **Slow commands finish sooner, without running less.** `pnpm typecheck`, `pnpm lint` and `pnpm check` at the same time take 77 s, in turn 142 s: one call, a log and an exit code each. Never two `vitest` runs at once, nor one beside a KPI, an evaluation or a full verify: they share one database. One `vitest` run beside **one** lane that does typecheck, lint and check in turn is fine; `pnpm verify` does the same. While you work, run only the files you touch. A script you write to check or measure something ends in about a minute, unless a reliable answer needs longer.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU3S07').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes about 90 minutes here and the gate does not run it:
  `mkdir -p .tmp; nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu3s07-verify.log 2>&1 & echo $! > .tmp/timpu3s07-verify.pid`
  and then **one** background command that waits (`run_in_background`, time limit 2 hours): `until tail -n 1 .tmp/timpu3s07-verify.log | grep -q "^exit " || ! kill -0 "$(cat .tmp/timpu3s07-verify.pid)" 2>/dev/null; do sleep 10; done; tail -n 1 .tmp/timpu3s07-verify.log`. If the last line is no `exit <code>`, the run was cut off: say so under `Verify notes:` and start it again. Change nothing meanwhile. Not again when that log ends with `exit 0` and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test. Two known faults of main's tests (order 1278): brand-pictures.test.ts red with `picture_broken`, and a case at its 5 s limit while the database refuses connections beside door-marks.test.ts: name them, do not search for them and do not change them.
- **A test with a time limit that fails** is run once more alone: if it passes, its figure goes into the report under `Time notes:`; if it fails alone, the code is too slow. The defaults are 5 s a test and 10 s a hook; no test of this track sets another.
- A line of an existing test that you change or remove is named under `Tests corrected:` with the path of its file and the reason; else the line reads `Tests corrected: none`.
- Under `autobuild/` write only `autobuild/reports/TIMPU3S07.md` (the readings' commands write `autobuild/kpi.json`). Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 5 MB: never open it whole), under `## Final build, track TIMPU3` (add the heading if it is not the last one), one line each, starting `- TIMPU3S07:`.
- No live model call, no key, no server started, nothing pushed, no commit.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- every check of this step passes, and `pnpm verify` exits 0 (run by you as above, after the documents are written; the report has `Verify: exit 0`)
- the report has `KIMP33: not live`, `KIMP34: not live`, `KIMP33I:`, `KIMP35:`, `KX1:`, `KX2:`, `KX7:`, `Deploy: nothing`, `Deleted files: none`, `Frozen: none` and `For the chain session:` (what TIMPU must pass, gets and tells the person before and after; which file changes when `drawCuts` merges, and that scans are held back until `hiddenText` comes with it; the open risks)

## Out of scope

- The pull request, the lane into `main`, archiving the run: the orchestrator's.
