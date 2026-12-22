# TADVS10A · [needs TADS] Documents

- Mark: needs TADS.
- Requirements: Q41.2035. Print it: `node autobuild/steps/tadv-checks.mjs req Q41.2035 Q41.2021 Q41.2030`

## Outcome

Who offers the next event, adds a meter, runs the system or asks who can read a tenant's spending finds the answer written down.

## Read

- autobuild/steps/TADV-contract.md; autobuild/SPEC.md, "Decisions taken by default" and "Screens for later"
- the reports by one command: `grep -nE -A6 "^[-*\` ]*(Provides|Deviations|Screen|For T09A|For TADI|For the chain session):"
  autobuild/reports/TADVS*.md`
- docs/ARCHITECTURE.md, the workflow section and TADS's section; docs/WORKFLOWS.md, "`event`"; docs/HOWTO.md, "Offer an event to
  workflows", "Add an advertising meter"; docs/RUNBOOK.md, the entry of the switch tool; docs/THREAT_MODEL.md and docs/API.md,
  what this track wrote
- autobuild/UI_DEFERRED.md, the last table (the form)

## Owns

- docs/{WORKFLOWS,HOWTO,ARCHITECTURE,RUNBOOK,DECISIONS,BUILD_REPORT}.md: added sections and lines of this track;
  autobuild/UI_DEFERRED.md: one row

## Do not change

- Code. What other tracks wrote. docs/HUMAN_TODO.md: the owner has nothing to do. docs/design/**. docs/API.md and
  docs/THREAT_MODEL.md: who may read the spending was written and reviewed in TADVS07; a wrong sentence there goes into the
  report.

## Interfaces and what is settled

- ARCHITECTURE: a last section with exactly the heading
  `## Advertising: events for workflows, the public report, meters (track TADV)`: the seven files, the path of an event to a run,
  who may read the report, what a meter promises, the two switches.
- RUNBOOK: a section with exactly the title "Switch advertising events or the public report off for all tenants": the commands as
  the tool has them, that it takes up to 30 seconds, that events of that time are not made up for.
- BUILD_REPORT: a section with exactly the heading `## Advertising: events, public report, meters (track TADV)`: what the track
  gives, without the readings (TADVS10B adds them); what is not there: keys when T09A is not in `main`, the meter
  `advertising.leads` when TADI is not.
- DECISIONS: the ten decisions of the spec, one line each, and those of the plan (autobuild/PLAN_REVIEW.md, "Differences from the
  spec").
- UI_DEFERRED: the row of the spec's table "Screens for later"; the step is TADVS05A.
- Read `docs/WORKFLOWS.md` "`event`" as a customer's administrator would, and mend what needs explaining. No sentence promises
  what is not in the code.

## Done when

- the report has `Places:` with every document of Q41.2035 and the heading or line it got
- the gate finds the three headings above, `events-off` in docs/RUNBOOK.md, the row `| TADV | TADVS05A |` in
  autobuild/UI_DEFERRED.md, the lines `- TADVS10A:` in docs/DECISIONS.md, this track in docs/THREAT_MODEL.md and docs/API.md, and
  `Places:` in the report; `node autobuild/steps/tadv-checks.mjs tests packages/workflow/test/corpus.test.ts` passes
- `C needs`, `C clean`, `C scope` and the three `--only` phases pass (no code changed, so no full run)

## Out of scope

- Readings (TADVS10B).
