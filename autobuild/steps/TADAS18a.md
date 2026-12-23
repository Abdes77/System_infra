# TADAS18a · Documents

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1404 Q41.1414 Q41.1428`

## Outcome

Whoever works on the planner next finds what it does, how to change its instruction, how to swap the way knowledge is read, and
how to switch it off.

## Read

- autobuild/steps/TADA-contract.md
- docs/ARCHITECTURE.md, our section; the reports' lines `Provides:`, `Deviations:`, `Screens:`, `Not fixed:` (one `grep`);
  autobuild/SPEC.md: "What changes for people", "Screens for later"
- the last sections of docs/HOWTO.md, docs/RUNBOOK.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md (form)

## Owns

- docs/{ARCHITECTURE,HOWTO,RUNBOOK,BUILD_REPORT,HUMAN_TODO,DECISIONS}.md, autobuild/UI_DEFERRED.md: added sections and lines

## Do not change

- What other tracks wrote; code.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- docs/HOWTO.md: `## Change the planner's instruction` (the one constant, the evaluation, the live run),
  `## Swap the way knowledge is read` (`readBusiness`, its test).
- docs/RUNBOOK.md: "Switch the planner off" (one tenant, all; what goes on running, **also an ad whose fact was archived
  since**); a run that hangs; `plan_waiting`, `plan_invalid`, `brief_incomplete`: what staff do.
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
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS18a` passes; no full `pnpm verify` in this step; the report
  has `Commands checked:`, `Not verified:`

## Out of scope

- KPI readings (TADAS18b).

## Review

By an agent that did not see the work, on Opus at high effort. Take ten statements and check them in the code; run the commands
that spend and change nothing.
