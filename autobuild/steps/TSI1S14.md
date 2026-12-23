# TSI1S14 · Documents

## Outcome

Whoever makes the next automation improvable needs only one recipe, and whoever reads the architecture finds what is there and what is switched off.

## Read

- autobuild/steps/TSI1-common.md; autobuild/steps/TSI1-contract.md; autobuild/steps/TSI1-decisions.md; autobuild/reports/TSI1S*.md and *.review.md: the lines `For the documents:`, `Deviations:`, `Contract changed:`, `Repaired:`, `Frozen files changed:`
- packages/server/src/automations/*.ts (heads and exports), packages/server/src/knowledge/automation.ts, automation-run.ts, packages/server-admin/src/automations/*.ts (heads)
- docs/ARCHITECTURE.md lines 128 to 155 (the import list and its bullets) and the section "Automations with versions (track TSI0)"; docs/HOWTO.md, "Add an AI task" and "Add a definer function" (length and tone); the last 20 lines of docs/DECISIONS.md

## Owns

- docs/HOWTO.md: a new section `## Make an automation improvable` at the end, at most 60 lines
- docs/ARCHITECTURE.md: a new section `## Versions of automations on the server (track TSI1)` at the end, at most 130 lines; in the import list only the bullet and line about `packages/automations` (now `server` and `server-admin` import it) and the two lines of `server` and `server-admin`
- docs/DECISIONS.md: a block `## Track TSI1 (every automation as numbered versions)` at its end
- docs/RUNBOOK.md: a short section `## Switch an automation to the version of the code` at its end (where the switch is, what it does, from when, how to see that it works, what to do when the admin app cannot be opened: nothing runs differently then, because a process without a state runs its own base)

## Do not change

- What other tracks wrote; docs/design/**, docs/REQUIREMENTS.md, docs/OPEN_QUESTIONS.md, docs/plan/**, CLAUDE.md, docs/README.md, autobuild/UI_DEFERRED.md; code, tests, readings. docs/KPI_LOG.md was written by S13.

## Interfaces

- **The recipe**, for tracks that have never seen this one (TWS4, TCH, part 39, TSI5, TSI6): what is a part and what stays fixed (nothing about data, permissions, limits, model); the unit and its id (no personal data, at most 120 characters); acts and the three kinds of limits with one example each; figures, the early one, the one that names the winner; `toolNames`; the files (`automation.ts` data only,
  `automation-run.ts`, the entry in `definitions.ts`, the line in `exceptions.json`); recording today's requests **before** the change and the byte-for-byte test; `withVersion`, `mayAct` before each act, `noted(change, v, outcome)`, `VersionFailure`, `noteQuiet`; `results` with `meanBefore` (credit only for what this version stored; the job cuts a ratio at 10); raising `format` with `upgrade`; the commands that prove it. The example is `knowledge.extract`, by path.
- **The architecture section**: the tables and who may write what; the three functions; how one run goes, with what happens at each point when it is killed; what happens when the state cannot be read; how a deployment moves the pointer; the switches; the job, the queueing and the retention; the procedures and permissions; the two pages; what is off (`automations.trials`, `automations.replay`) and what TSI2 to TSI4 add; how it is proven
  (the readings with their targets, also a missed one).
- **Decisions**: one line each, `2026-12-23, track TSI1, P<n>: <choice>. Rejected: <what and why>` for P1 to P26 as far as they hold in the code, then what builders and reviewers decided. A decision that concerns another chain begins with `For the chain session:`.
- The line for the merge, in the report: `Deploy: migrations 4400 to 4402 run; no variable, no start-up check; nothing behaves differently`.
- Plain words, short sentences; only what the code does today.

## Done when

- `node autobuild/steps/tsi1-checks.mjs docs` exits 0: the four headings are there, the recipe has at most 60 lines and names every file and function above, the architecture section names the five platform tables, the tenant table, the three functions, both keys, both permissions and the two pages, the decisions name P1 to P26, no line of another track is gone
- every path and name in the new texts exists (search each one)
- `node tools/verify.mjs --only check` exits 0

## For the reviewer

Only two texts: the recipe in docs/HOWTO.md and the section in docs/RUNBOOK.md. Five tracks will build from the recipe without asking (TWS4, TCH, part 39, TSI5, TSI6). Follow it in your head for an automation that answers customers, beside packages/server/src/knowledge/automation.ts, automation-run.ts and the exports of packages/server/src/automations/with-version.ts and note.ts:
is every name right, is it clear when a limit is `never`, when `output` and when `most`, when `noteRun` is called and when `VersionFailure` is thrown, what must never be a part, what a figure may claim? Follow the RUNBOOK section with the pages open. Correct the texts; name a fault of the code in the report.

## Out of scope

- A repair of the code, also a small one: name it in the report.
