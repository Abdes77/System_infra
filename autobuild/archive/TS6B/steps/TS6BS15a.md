# TS6BS15a · Acceptance on the merged tree: the strict list measured once more

## Outcome

Main ac70546eec was merged into this track after the readings of 30 December 2026, so none of them counts any more (chain F's chain session, 31 December 2026; order 1197: no check is changed). You measure the track's acceptance once on the merged tree and write it down from the files. This step **repairs nothing**: when a suite fails, write `STATUS: BLOCKED` with its name and reading.

**The rules are items 1 to 8 of autobuild/steps/TS6BS15.md**, with every exact form of a report line given there. Where that file and this one disagree, this one wins:

- The report is autobuild/reports/TS6BS15a.md, and the checks are called with `TS6BS15a`. `K4_STEP=TS6BS15a`.
- The text at the top of TS6BS15.md about its second and third attempt is history. The earlier readings (autobuild/reports/TS6BS15.md, autobuild/failed/) serve for two things only: as records of how slow a suite can be (the slowest run on record sets a limit), and for the table "not worse than before".
- Figures that main has changed (number of suites, sums, floors, counts of tests and cases) are read from today's tree, never copied from TS6BS15.md or an old report. Compute both sums first. Entries that main lowered or raised stay as main has them.
- `test:e2e` stopped by its limit is reported by the coordinator's decision of 30 December 2026, 15:09 UTC (docs/DECISIONS.md, the TS6BS15 lines), in the line form `test:e2e: missed on time, GitHub's browser jobs passed | stopped at <n> s | <what it reached> | GitHub's run <id>`. The id is the orchestrator's to add. A failed test in the record is `STATUS: BLOCKED`.

- Main 833fdb67bb was merged after a first round of readings on 31 December 2026 (part of it stands in the BLOCKED report of this step and in `.tmp/ts6bs15/`). That round is an earlier reading now: it serves as a record of slowness and for the comparison, never as a result.
- `test:a11y` may be stopped by its limit of 566 s (board order 1258): it is then run once to its end and recorded openly; no limit is changed for it, and it is not run again and again.

## Order of work

1. The short suites that decide the list (`registry`, `regions-guard`, `migrate-all`, `hosts`, and those of the `SLOWEST` table whose limit is lowered), before any K1 or K2 run. Settle `tools/accept/suites.json`, then write `.tmp/ts6bs15/list-final` (one line, the two sums) and **end your turn with a message that the list is final**. The orchestrator commits the list alone and starts GitHub's run; that is the one run of this track. It then sends you on.
2. The strict run and the rest of items 3 to 8, one command at a time and nothing beside them: these are measurements of time. Start a run that takes more than ten minutes detached, writing to `.tmp/ts6bs15/`, say what you started and end your turn; the orchestrator waits and sends you on (order 1007). Nobody asks every few minutes.
3. The report. It is `STATUS: DONE` with the line `Verify: open, the orchestrator adds GitHub's run`.

You commit nothing and push nothing. `NEON_API_KEY` is unset in every command. After the list is final no file outside autobuild/ and docs/ is changed. No limit is raised but by the rule for `registry` and `regions-guard`.

## Read

- autobuild/steps/TS6BS15.md, autobuild/reports/TS6BS15.md, autobuild/reports/TS6BmergeMainac705.md, autobuild/reports/TS6BmergeMain833fd.md; the TS6BS15 lines of docs/DECISIONS.md

## Owns

- autobuild/reports/TS6BS15a.md, tools/accept/suites.json, docs/acceptance/**, autobuild/kpi.json, docs/KPI_LOG.md (added rows), docs/DECISIONS.md (added lines)

## Do not change

- anything else

## Done when

- `node autobuild/steps/ts6b-checks.mjs frozen` and `... floor` print ok (`floor` and `suites` once the run's id is in the report); every line and table item 8 of TS6BS15.md asks for is in the report
- the report says what was not verified, and which readings are worse than an earlier one
