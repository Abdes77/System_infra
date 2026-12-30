# TIMPURS13 · Acceptance and documents

## Outcome

The track is measured once more as a whole, and the documents say what was built, what was tried only here, and what the live trial still has to show. (Q40.713)

## Read

- autobuild/SPEC.md: "Decided here", "What the live trial needs, and what it tries", "What stays off", "KPIs of this track", "What other tracks have to know", and of the requirements Q40.700, Q40.706, Q40.709, Q40.711 to Q40.715
- autobuild/reports/TIMPURS12.md whole; of the other reports the labelled lines, by one command: `grep -nE -A3 '^(KIMP6[0-5]|K1|Interface|Repairs|Moved|Moved titles|Not reached by the walk|Not provable here|Promises|Conditions|Not run live|Points|Machines|When a package changes|Seconds added|Time notes|Verify notes|For the chain session|For FABLE_OWED):' autobuild/reports/TIMPURS*.md` (TIMPURS01.md is the blocked first try, TIMPURS01R.md counts); the reviews beside them only where a line there is not clear
- the last section of docs/BUILD_REPORT.md (the form); docs/ARCHITECTURE.md, section "Reading documents (track TIMPU1)" and the lines near its beginning that name `intake-docs`; docs/HUMAN_TODO.md items 12.TIMP-11 and 12.TIMP-12
- docs/design/part-40.md section 15; docs/design/part-40-documents.md D8, D14 and 10.1

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md, docs/KPI_LOG.md, docs/DECISIONS.md: added sections and lines, and in ARCHITECTURE the sentences this track made untrue
- docs/design/part-40.md section 15 and docs/design/part-40-documents.md: only lines the track made untrue, each with "(TIMPUR)" behind the change
- .env.example (only if the binding is built and lacks a line)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- **Named exception** to autobuild/RULES.md (no step edits `docs/design/**`) and to the line above: the designs stay as they are, **except the two files under "Owns"**, and there only the lines this track made untrue (Q40.713). No other design, and nothing else in these two.
- No product code and no test: a fault is reported as `STATUS: BLOCKED` with the case that shows it.
- **No document says that a document is safe because it was read**, that the machine's network is closed, or that anything holds on the host: that is what the trial is for.

## What is built

Look first which files are there: `packages/server/src/adapters/document-machines.ts` (the binding, S10), `tools/reader-trial/` (the trial command, S11). Both are expected. When one is not there, its step stopped at a condition of the ruling: say everywhere "the binding is not built" or "the trial command is not built", with the condition from its report, and name no command or setting as if it were there.

## What each document gets

- **ARCHITECTURE**: section `## The document reader outside the server (track TIMPUR)`: the two layers and `Machines`; the way of a job from start to deletion; both ways of answering; the clocks and the 14 s; what the server believes and what not (`drawCuts`, details, names, kinds); `hiddenText`: what it says, that it is about text objects only, that all but `none` means "hold back", and that a reader that lies can say `none`; the image folder and its list; `document-runner.ts`, `document-machines.ts` with its one fixed host, and `readingWith` for a consumer (one object serves one region; registering it, by TAS12's adapters/document-reader.ts, is a later step); what is not shown yet. **Until the trial has passed, reading stays off and a document answers `reading_off`.** In the TIMPU1 section: `drawCuts` in place of the three functions, `host.ts` as S09 left it, "For a server that will use it" (nothing beside the bundle any more).
- **HOWTO**: `## Change what the document reader's image holds`: after a change of a package or of `src/`, the command that makes `machine-reads.ts` anew and the test that fails otherwise; a new base with its digest; how a new fixed `detail` is added.
- **HUMAN_TODO**: only what this track made untrue. 12.TIMP-11 is answered: yes on 26 December 2026 (order 976), and the Pro plan is there (docs/ACCOUNTS.md), so nothing is left for the owner; say that in its line. 12.TIMP-12 leaves the list: its two limits are point 13 of the trial command, and one sentence says that and where it stands (docs/BUILD_REPORT.md, track TIMPUR). **The trial is no work for the owner and gets no item here**, nor does its project, token or image; the words `reader:trial` do not stand in that file.
- **docs/design/part-40.md 15.6 to 15.8**: the ruling is given (order 1022); points 4, 11 and 12 of the trial as in the spec's table; at most 20 machines and none with an open network; 12.TIMP-12 no longer named as open work.
- **BUILD_REPORT**: `## Final build, track TIMPUR`, the last section: a table of the KPIs (KIMP60 to KIMP65, K1) with target, reading and how it was measured ("with the stand-in" where so); steps not built; findings open; the seconds the track adds to `pnpm verify` (the sum of the reports' `Seconds added:`) against the budget of 120 (S01R alone has about 36); `Not verified:` with the 13 points, the command, what has to be there before it, and that it was not run; frozen clauses changed: none; migrations: none; `Deploy: nothing`.
- **KPI_LOG**: one row for each of KIMP60 to KIMP65: `| <date> | TIMPURS13 | <id> | <reading> | <target met or not; with the stand-in> |`. Not in autobuild/kpi.json.

## Measure

**Long commands** (the tests of the track, the acceptance, the verify): start each detached with its own log and wait with one background command (`until tail -n 1 .tmp/<name>.log | grep -q '^exit '; do sleep 10; done`); write the documents meanwhile, but none while the full verify runs.

- All tests of the track in one run; copy the printed lines `KIMP60:`, `KIMP62:`, `KIMP63:`, `KIMP64:`, `KIMP65:`; KIMP61 is cuts-caller.test.ts (0 decodes, because loading the canvas fails there). Only figures of this run go into the table.
- The full `pnpm verify` of this step is the track's own full run: start it after the last document is written. It holds K1 (0 leaks); read its line from the log.
- `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild'`: only what S09 moved.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS13').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs13-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs13-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS13.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS13:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 0 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.

## Done when

- `pnpm verify` ends with exit 0 on the tree as it stands (`Verify: exit 0`), and the KPI lines of this run are in the report
- the documents above have their sections, in the wording that fits, with no lines of other tracks removed
- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` and `node tools/checks/findings.mjs --report` pass
- docs/DECISIONS.md has a line `- TIMPURS13:`
- the report has `KIMP60:` to `KIMP65:`, `K1:`, `Built or not:`, `Deleted files:`, `Frozen: none`, `Deploy: nothing` and `For the chain session:`: the spec's section "What other tracks have to know"; **still owed before the merge: the isolation review on Fable, once (order 1022), started by the chain session**; the trial: `pnpm reader:trial`, not run, and what has to be there first (an empty Vercel project of its own in the team `vanyre-ai`, a token limited to it, the image pushed to its registry, what points 1, 4 and 6 need), all of it Claude's work and none of it the owner's; `intake.documents` stays off until it has passed whole, with the reason `reading_off`

## Out of scope

- The live trial, any key, switching anything on.
