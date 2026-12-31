# TIMPVWS07 · Harden

## Outcome

Projects, procedures and the job were read as somebody would who wants another workspace's data, or whose rights ended meanwhile. What was found is repaired, each with a test that fails without the repair. This is the server as it goes live: after this step nobody changes it without another independent review.

## Read

- autobuild/SPEC.md whole; docs/design/part-40-sources.md section 5 and part-40-sources-review.md; docs/THREAT_MODEL.md, the parts on sources (from about line 1590) and on the intake
- `git diff $(git merge-base origin/main HEAD) -- packages apps templates`: all product code of this track; packages/server/src/intake/sources/run.ts (`openSource` checks no person)
- packages/server/test/isolation/intake-cases/*.ts, test/intake/connected/*.ts; autobuild/FABLE_OWED.md (the form of a row), autobuild/FINDINGS.md (the form of a finding)

## Owns

- Repairs in the product files of this track; `test/intake/connected/harden.test.ts` (new); cases in `test/isolation/`
- One row in `autobuild/FABLE_OWED.md`: `| TIMPVW | TIMPVWS07 | second look at isolation and permissions of the connected import (review done on Opus) | <commits> |`; findings outside this track in `autobuild/FINDINGS.md`; `docs/THREAT_MODEL.md`: a section "Connected platforms in the import (track TIMPVW)"

## Do not change

A check, a limit or a test to make something pass. Shared files of other tracks beyond the lines of the SPEC's table.

## Interfaces

None new. Ask at least:

1. **Rights that end in between**: the member removed, the right taken, a key off, the workspace closed, the project closed or being removed: between `choose` and `start`, between two slices, between the call and the commit, during a pause, at the resume by somebody else.
2. **Another workspace, another person**: every id in every input; an event that names a run of another workspace or of another kind; the hourly limit, `connection_busy` and the wait of a second project as a way to learn of a colleague's project.
3. **Another account**: a sign-in at each point between the first check of a slice and its last commit; marks and deleted ids of an earlier account; links of a project; a source without an account id.
4. **A hostile vendor**: endless pages, cursors, waits, notices, deletions; keys and names that are long, equal after cleaning, or words of the language; sizes near each bound of `READ_MAX`.
5. **Two at once**: two chains of one run, a table emptied by the other one, two runs that wait for each other, a cancel during a commit, a restore of the workspace, the erasure of a person before and after its object was read, a close of the account.
6. **What is written**: tokens, the vendor's texts, hosts, names of tables in audit rows, events, logs and errors.

A repair changes the least that closes the hole. What belongs to another file or track becomes a finding with file, line and proposal. Public repository: findings and the threat model name the weakness and its answer, not the steps to use it.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check. **While a whole run is at work** (`/tmp/timpvw-<group>-verify.log` without a last line `exit <n>`) no tests, typecheck, lint or `static` beside it: its time tests go red.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS07.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- `harden.test.ts` passes with `right:`, `workspace:`, `account:`, `bound:`, `at once:`, two of each, and the whole folder with its slow file (`KIMP20: 100 stops`); each repair has a test, and the report says that it failed before
- The report lists the six questions with what was tried and seen, under `Findings:` ("none" for a question is an answer with its proof)
- `node autobuild/steps/timpvw-gate.mjs locked pnpm kpi:k1 --gate` and `… kpi:k2 --gate` exit 0 and cover the five procedures and `intake.collect` (the whole isolation folder runs there, so no brief runs it twice)
- `autobuild/FABLE_OWED.md` has the row; `docs/THREAT_MODEL.md` has the section, and its older lines that wait for this track say where they were answered
- `static` exits 0

## Out of scope

New features, the preview, screens, other tracks' findings.

## Note for the reviewer

Started by the chain session, independent: read the code before the report. The same six questions, and what the builder did not ask. This review counts as the one of docs/REQUIREMENTS.md section 12 only with the row in FABLE_OWED.
