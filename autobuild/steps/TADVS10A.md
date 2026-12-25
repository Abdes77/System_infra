# TADVS10A · [needs TADS] Documents

- Mark: needs TADS.
- Requirements: Q41.2035. Print it: `node autobuild/steps/tadv-checks.mjs req Q41.2035 Q41.2021 Q41.2030`

## Outcome

Who offers the next event, adds a meter, runs the system or asks who can read a tenant's spending finds the answer written down, and
the tracks that build the screens find what theirs must offer.

## Read

- autobuild/steps/TADV-contract.md; autobuild/SPEC.md, "Decisions taken by default" and "Screens for later"
- the reports by one command: `grep -nE -A6 "^[-*\` ]*(Provides|Deviations|Screen|For the screens|For TADI|For the chain session):"
  autobuild/reports/TADVS*.md`
- docs/REQUIREMENTS.md section 23 (the rule on screens)
- docs/ARCHITECTURE.md, the workflow section and TADS's section; docs/WORKFLOWS.md, "`event`"; docs/HOWTO.md, "Offer an event to
  workflows", "Add an advertising meter"; docs/RUNBOOK.md, the entry of the switch tool; docs/THREAT_MODEL.md and docs/API.md,
  what this track wrote

## Owns

- docs/{WORKFLOWS,HOWTO,ARCHITECTURE,RUNBOOK,DECISIONS,BUILD_REPORT}.md: added sections and lines of this track

## Do not change

- Code. What other tracks wrote. autobuild/UI_DEFERRED.md: screens are built now, no row is added (builder rule 16).
  docs/HUMAN_TODO.md: the owner has nothing to do. docs/design/**. docs/API.md and
  docs/THREAT_MODEL.md: who may read the spending was written and reviewed in TADVS07; a wrong sentence there goes into the
  report.

## Interfaces and what is settled

- The free half is described already (TADVS00): the seven jobs and the two shapes of a workflow's body in docs/ARCHITECTURE.md, the section
  "Offer an event to workflows" in docs/HOWTO.md. Read them against the code and add only what changed after the pause; nothing
  is written twice.
- ARCHITECTURE: a last section with exactly the heading
  `## Advertising: events for workflows, the public report, meters (track TADV)`: the seven files, the path of an event to a run,
  who may read the report, what a meter promises, the two switches.
- RUNBOOK: a section with exactly the title "Switch advertising events or the public report off for all tenants": the commands as
  the tool has them, that it takes up to 30 seconds, that events of that time are not made up for.
- BUILD_REPORT: a section with exactly the heading `## Advertising: events, public report, meters (track TADV)`: what the track
  gives, without the readings (TADVS10B adds them); what is not there: the meter `advertising.leads` when TADI is not in `main`, the
  screens (TUI04, TADU1), a staff procedure for the two switches (TADO).
- DECISIONS: the ten decisions of the spec, one line each, and those of the plan (autobuild/PLAN_REVIEW.md, "Differences from the
  spec").
- **The screens (differs from the spec, whose table "Screens for later" goes to `autobuild/UI_DEFERRED.md`).** The report has a section
  with exactly the heading `## For the screens`, for the track session to pass on, with two parts, each beginning a line with the id
  of its track; names of code stand in backticks:
  - **TUI04, the workflow editor:** the trigger "When something happens": choose one topic of the list (`WORKFLOW_EVENTS`; which keys must
    be on), choose values for `where` (which inputs, how many names and values at most, compared as they stand), the role is required
    (`run_as_required`), what `input.<name>` offers in a formula; how the list and the run history word the kind `event`; the
    procedures it uses (`builder.*`, `workflows.*`) and their refusals.
  - **TADU1, the customer's Results screen:** `advertising.public.report` is a procedure for programs and has no page of its own; where the
    key `advertising.public` is on, the screen may link to its section in docs/API.md; that the screen reads `advertising.results`, the
    same figures, and says "spent", never "billed".
- **For the chain session** (the track session passes it on; nothing of it is changed here): docs/WORKFLOWS.md, "Feature keys", says that a
  run whose key is off fails when a step starts; in the code the key of a `schedule` or `webhook` trigger is not asked again there, only
  a step's own and, since TADVS05A, the topic's of an `event`. Read it in the code first and give the sentence with file and line.
- Read `docs/WORKFLOWS.md` "`event`" as a customer's administrator would, and mend what needs explaining. No sentence promises
  what is not in the code.

## Done when

- the report has `Places:` with every document of Q41.2035 and the heading or line it got
- the gate finds the three headings above, `events-off` in docs/RUNBOOK.md, the lines `- TADVS10A:` in docs/DECISIONS.md, this track in
  docs/THREAT_MODEL.md and docs/API.md, and `Places:` in the report; `node autobuild/steps/tadv-checks.mjs tests
  packages/workflow/test/corpus.test.ts` passes
- `node autobuild/steps/tadv-checks.mjs screens TADVS10A` passes: the section `## For the screens` names both tracks and, for each, the
  procedures and choices above (it fails without the section and for each word that is missing); autobuild/UI_DEFERRED.md is as in `main`
- the report has `For the chain session:`
- `C needs`, `C clean`, `C scope` and the three `--only` phases pass (no code changed, so no full run)

## Out of scope

- Readings (TADVS10B).
