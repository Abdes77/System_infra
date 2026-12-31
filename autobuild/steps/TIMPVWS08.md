# TIMPVWS08 · Acceptance and documents

## Outcome

The track is measured as a whole, and the documents say what it does, how it is run, how a new platform is connected, and what is left for people.

## Read

- autobuild/SPEC.md whole; the reports and reviews of all steps of this track in autobuild/reports/
- `grep -n TIMPVW docs/ARCHITECTURE.md docs/HUMAN_TODO.md docs/THREAT_MODEL.md`: the lines earlier tracks left for this one, each with its section around it; of docs/ARCHITECTURE.md also the head of its section 10 (procedures)
- docs/HOWTO.md, docs/RUNBOOK.md: their heads and one section each, for the form; docs/BUILD_REPORT.md: the newest section
- docs/KPI_LOG.md: the last rows; packages/server/src/intake/connected/*.ts: the heads of the files

## Owns

- The documents below. No code, no test: a defect goes into the report.

## Interfaces

- **ARCHITECTURE**: a section "## Connected platforms in the import (track TIMPVW)": the files and what each does; a slice step by step; the table of verdicts; the state in `progress` and `cursor` with `READ_MAX`; who counts as deleted; profiles before the rules and where the apps register them; the five procedures; the screens and their place in TIMPSC's frame; known limits (no budget of calls a day, no pace over all workspaces, no account id for Google Sheets, marks that do not fit). The older lines that hand something to TIMPVW say in half a line where it was answered.
- **HOWTO**: "Connect a new source to the import": what a new vendor track does (its source, its line in `sources/index.ts`, its expected list and then its file in `templates/crm/intake/connected/`, its row in `all-sources.test.ts`, its texts and its help for a token).
- **RUNBOOK**: "A read that waits or stopped" (TIMPVW): each code with what the person does and what we do; how to see a run without its contents; that a connection stays on after an import until somebody removes it.
- **HUMAN_TODO**: the privacy text names the platforms that can be read; the lines that waited for TIMPVW say that they can be done now. New lines only for what a person alone can do. And one entry of what must be built before a paused connection is switched on (board order 984): the two briefs `PAUSED-*.md` in `autobuild/archive/TIMPVW/steps/`, each in one line with what a customer would see without it.
- **THREAT_MODEL**: only where S07's section and the code differ, and the token in the browser (S06a).
- **BUILD_REPORT**: a section of the track: what was built, the KPIs with figures and commands, what was **not** verified (no live account of any vendor was read; only fakes; the whole browser suite if it was not run whole), deviations.
- **KPI_LOG**: rows of today, step `TIMPVWS08`, for K1, K2, KIMP1, KIMP20 and KIMP22, each number from the run of this step (the tests write theirs to `.tmp/intake-connected/`), with its command.

Simple words, short sentences; no attack described step by step; no name of a customer.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check. **While a whole run is at work** (`/tmp/timpvw-<group>-verify.log` without a last line `exit <n>`) no tests, typecheck, lint or `static` beside it: its time tests go red.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds the last group; this step changes documents only.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS08.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- In this order: `node autobuild/steps/timpvw-gate.mjs figures clear`; `node autobuild/steps/timpvw-gate.mjs tests --slow --wait 1800 packages/server/test/intake/connected 160` with the titles of the gate (`KIMP20: 100 stops`, `KIMP1:`, `CW34:`); `node autobuild/steps/timpvw-gate.mjs locked pnpm kpi:k1 --gate`; `… kpi:k2 --gate`; `node autobuild/steps/timpvw-gate.mjs figures KIMP1-profiles KIMP1-path KIMP20-stops KIMP20-sources KIMP22-sources K1 K2 --log TIMPVWS08` ends well
- `pnpm accept:run --only check:selftest,frozen:reviewed --strict` exits 0. K1 and K2 run beside it: inside it they are cut off after 240 and 100 s, about what they take here
- Every section above is there, and every number in it comes from a command of this step or a report, named beside it
- Each requirement Q40.335 to Q40.349 has a line in the BUILD_REPORT section with the test or file that proves it
- The report has `KIMP1:`, `KIMP20:`, `KIMP22:`, `Deploy:` (what the merge does to the hosted app: no migration, no new variable), `For the chain session:`
- `static` exits 0

## Out of scope

Repairs of code: a defect goes into the report, and the step is not closed over it. Archiving the run (the track session).
