# TADAS18a · Documents

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1404, Q41.1414, Q41.1428. Print them in full:
  `node autobuild/steps/tada-checks.mjs req Q41.1404 Q41.1414 Q41.1428`

## Outcome

Whoever works on the planner next finds what it does, how to change its instruction, how to swap the way knowledge is read, and
how to switch it off.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- docs/ARCHITECTURE.md, our section; the reports' lines `Provides:`, `Deviations:`, `Screens:`, `Not fixed:` (one `grep`);
  autobuild/SPEC.md: "What changes for people", "Screens for later"
- the last sections of docs/HOWTO.md, docs/RUNBOOK.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md (form)

## Owns

- docs/{ARCHITECTURE,HOWTO,RUNBOOK,BUILD_REPORT,HUMAN_TODO,DECISIONS}.md, autobuild/UI_DEFERRED.md: added sections and lines

## Do not change

- What other tracks wrote; code.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- docs/HOWTO.md: `## Change the planner's instruction` (the one constant, the evaluation, the live run),
  `## Swap the way knowledge is read` (`readBusiness`, its test).
- docs/RUNBOOK.md: "Switch the planner off" (one tenant, all; what goes on running); a run that hangs; `plan_waiting`,
  `plan_invalid`, `brief_incomplete`: what staff do.
- docs/BUILD_REPORT.md: `## Final build, track TADA`: what it adds, what is not met or not verified, and the line: "Deploy:
  migrations 4140 and 4141 run; no variable is needed; nothing new runs until `advertising.planner` and `advertising.text` are
  on, and the first is switched on only when TADP is in `main` too." (4142 when it was written.) The readings come with
  TADAS18b.
- docs/HUMAN_TODO.md: 41-TADA-1 (the live run with a model key, its command, and what is done when p95 is above 15 seconds),
  41-TADA-2 (photos per tenant), each with where and how.
- autobuild/UI_DEFERRED.md: the two rows of the spec under TADAS13.
- ARCHITECTURE says plainly what the AI cannot change and what still can go wrong.

## Done when

- `node autobuild/steps/tada-checks.mjs docs` passes
- every command and path named in the new text exists (the report lists them)
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs docs`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS18a` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Commands checked:`,
  `Not verified:`

## Out of scope

- KPI readings (TADAS18b).

## Review

By an agent that did not see the work, on Opus at high effort. Take ten statements and check them in the code; run the commands
that spend and change nothing. A reviewer does not run the full `pnpm verify`.
