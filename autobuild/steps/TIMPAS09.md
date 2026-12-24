# TIMPAS09 · Acceptance and documents

## Outcome

The track is measured, documented and ready for its pull request. The reader of any of its documents knows that the quality with a real model has not been measured. (Q40.67, and the proof of Q40.60 to Q40.66)

## Read

- autobuild/SPEC.md Q40.67, the KPI table
- docs/ARCHITECTURE.md section 6j (form, and what `@erp/intake` says already); docs/BUILD_REPORT.md, the last section, "track TIMPK"; docs/HOWTO.md "Run the AI evaluation"
- docs/HUMAN_TODO.md items 12.TIMP-4 and 12.TIMP-8; docs/design/part-40.md section 11, the bullet "The privacy notice"
- `grep -hE '^(- )?(KIMP|Ceiling|Rules only|Calls per file|Risk|Left open|For TIMPS1|For TIMPK|Interface|Retries|Request and answer size)' -A3 autobuild/reports/TIMPAS0*.md`

## Owns

- docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/HOWTO.md, docs/HUMAN_TODO.md, docs/DECISIONS.md: added lines only
- docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/suites.json: only by the commands below (and the one deletion named there)

## Do not change

- `packages/intake/**` (finished, track TIMPK's), `packages/server/src/adapters/model.ts`, `packages/server/src/ai/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- **Never open** `packages/intake/test/fixtures/held-out/` or `fixtures/fresh/`, nor print a cell, header, id or miss of them: figures only.
- Every source file and test. A fault found here is reported, not repaired: `STATUS: BLOCKED` with what fails, if it stops the acceptance.

## What to write

- **ARCHITECTURE**, a new section at the end, heading `## The AI's part in mapping a file (track TIMPA)`: the five files and what each does; the path of a call (checks, one turn, types, merge, `stillToAsk` as `{ table, from }[]` that the caller stores unread, `dropped`) and the contract for its caller (the rules in a job, the model turn in a request with `{ plan, stillToAsk }` of the project; what "nothing asked yet" and "done" look like; what a plan cannot show; `check: 'signs'`);
  what of a file is sent at each `samples` value; the rule that no text of the model reaches the plan; limits; usage and allowance; the fallback model's second request; where the evaluation lives.
- **HOWTO**: under "Run the AI evaluation" one line for `intake.map` (stand-in, live, readings: `node tools/kpi/intake-map.mjs`), and one on adding a case.
- **HUMAN_TODO**: 12.TIMP-4 has the command of the live run already: **add no second one**; add one indented line under it: which constants to lower first if answers take over 20 s, and that `node tools/kpi/intake-map.mjs --step <id> --report <file>` then writes KIMP2. Under 12.TIMP-8 one indented line with the privacy note: column names and at most 5
  example values a column go to the AI provider, 20 whole rows a sheet only if an administrator allows it, nothing of the cells with `names`, nothing at all when switched off.
- **The currency a header names, amounts in thousands, and the plan's size** (TIMPAS08B, TIMPAS08C1, TIMPAS08D and TIMPAS08E, repairs in `packages/intake` that the chain session ordered): one line for each in the new ARCHITECTURE section and one in the BUILD_REPORT section, with what is left open; and under `For the chain session:` that a plan currency that is not the workspace's must be shown to the person before the import. Also there: what `check: 'signs'` and `check: 'unread'` ask the person ("look at this", not "no cell can be read"), and the screens this track owes (none built; no row in autobuild/UI_DEFERRED.md).
- **BUILD_REPORT**, last section, heading `## Final build, track TIMPA`: what was built, the readings, what was not verified ("quality with a real model is not measured: no key"; answer time likewise), the ceiling named as what it is; and, in a small table, the fresh tables: rules alone, and rules plus stand-in, with the sentence "with the stand-in's right answers: a ceiling, not a quality reading; not measured with a real model", and the calls per file.

## Readings

- The gate wants exactly one row of this step per KPI: **before you repeat a reading, delete this step's own earlier row of that KPI** from docs/KPI_LOG.md, never another step's.
- `node tools/kpi/intake-map.mjs --step TIMPAS09` once: KIMP8 with its value, KIMP2 "not live". No figure of a stand-in run is ever called quality.
- `pnpm exec vitest run packages/server/test/ai-eval/intake-map-fresh.test.ts` once: copy its figures; nothing is changed for them.
- The cost per file of 3 tables: requests, characters and estimated input tokens; the price in money is "not live".
- `K6_STEP=TIMPAS09 pnpm kpi:k6 --gate` once (a feature key is part of a package the app loads); compare with `git show origin/main:autobuild/kpi.json`.
- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`. The spec names `--only verify,…`; that entry stops after 1,000 s, less than a full run may need here, so your own full verify takes its place (as in TIMPK). Write it as a decision.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS09').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas09-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas09-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS09.md` (the readings' commands write `autobuild/kpi.json`). Decisions go at the very end of docs/DECISIONS.md, under `## Final build, track TIMPA`, one line each, starting `- TIMPAS09:`.
- Reviewer: run this step's checks and the commands whose figures the documents quote, and compare each figure and each claim with what they print and with the code; try to find a sentence that is not true. List in your report, under `Ran:` and `Read:`, what you ran and what you read. After a change run this step's checks; the full verify only if you changed more than documents.

## Done when

- `pnpm verify` exits 0 (run by you as above, after the documents are written; the report has `Verify: exit 0`)
- docs/KPI_LOG.md has exactly one `TIMPAS09` row for each of KIMP2, KIMP8 and K6; KIMP8 and K6 are at target
- `pnpm accept:run` as above, `node tools/checks/findings.mjs --report` and `node tools/checks/report.mjs` exit 0
- the documents have the sections above, with no line removed from any of them
- the report has `KIMP8:`, `KIMP2: not live`, `Fresh:` (rules alone, rules plus stand-in, that sentence, calls per file), `K6:`, `Cost per file:`, `Deploy: nothing`, `Deleted files: none`, `Frozen: none` and `For the chain session:` (what TIMPS1 must pass and gets, what TIMPK should know, the open risks)

## Out of scope

- The pull request, the lane into `main`, archiving the run: the orchestrator's (autobuild/COORDINATION.md section 3).
