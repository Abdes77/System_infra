# TS6BS14a · Repairs of the security review: migrations, the release gate, archive runs, the workflows, messages of the commands

## Outcome

The second of three repair steps. autobuild/reports/TS6B-security-review.md holds the findings; TS6BS14 answered those of coming into service, the staff side and the regions, and handed this step its part with lines `F<n>: TS6BS14a | <file>` in autobuild/reports/TS6BS14.md (the table of the split stands in autobuild/steps/TS6BS14.md). Each is repaired here with a test that fails without the repair, or answered with the reason why not; one that is of the third column goes on with `F<n>: TS6BS14b | <file>`. You did not write the code and you do not judge the report in your own favour: the reviewer decides on a finding you call wrong.

Also here, because no step has run them since the last merge of T11F: packages/server-admin/test/lifecycle/stack.slow.test.ts and export-full.slow.test.ts are in this step's second test check. **Run both first, before you change anything.** A failure there comes from the merges of this branch and is repaired at its cause; the report says which merge.

## What the points were on 25 December 2026

Read in the code, by reading only, but for A1, which a scratch script showed. The review's verdict wins over this list; a point it did not accept is not built.

- **C1** `writeDatabaseIdentity` (packages/db/src/migrate.ts) inserts the id when it is absent, after every file ran, and packages/db/src/versions.ts reads the recorded files only. So a `migrator` credential replaced by one of an empty database gets the empty one migrated and named, the gate is green, and the database that serves tenants never got the release. Repair, **narrower than the list proposes**: "every `active` row without an own id is refused" would break the setups of several slow test files (generated/registry, migrate/all, standby migrate-all, no-leak-commands) and any database an operator registers `active` before its first release, because `register` (packages/db/test/migrate/databases.ts) makes rows `active` on empty databases and `--all` is what migrates them (packages/db/test/generated/registry.slow.test.ts, `beforeAll`). So `migrateTargets` refuses, before the first file, a database that (1) is reached through a registry credential, not named by the environment, (2) is `active` or `draining`, (3) has a row in `platform.database_versions`, so a run has migrated it before, and (4) holds no own id now. No setup and no assertion changes for it; when one would have to, the condition is wrong, not the setup. The gate has the same rule in `databaseVersions`: such a database, and one that holds another id, is `unreachable` (the five statuses stay; versions.slow.test.ts has complete databases without `hosting.settings` and without a versions row, which stay `ok`). What stays open, for the report: a wrong credential stored before the first run that records a version, and a copy that already holds the right id.
  Test, in packages/db/test/migrate/all.slow.test.ts: register `x` with the empty database A; `run({ all: true })` migrates it, gives it its id and writes its versions row; make one more tenant file, `extraFiles`; replace the migrator credential by one of an empty database B; `run({ all: true, extraFiles })` names `x` as failed, and B has neither schema `hosting` nor `meta`. For the gate, the same scene in versions.slow.test.ts: `x` is `unreachable`. Without the repair the first run answers `failed: []` and B holds the id `x`.
- **A1** `commandEnv` (packages/db/src/env.ts) repeats an unknown `--target`, a URL with its password included. A target that contains `:` or `@` gets a fixed sentence without the value; a plain unknown name stays in the message (tests expect it).
- **A4** (finding TS6B-F5 (a); the sharper sequence is at the end of TS6B-isolation-candidates.md) an archive run can end `done` without a drop when the credential was replaced by one of another database (packages/db/src/archive-drop.ts). Compare the database's own id with the run's before the drop; the legitimate case "dropped, then stopped" of archive.slow.test.ts must still end `done`.
- **The release around the gate** (each only when the review accepted it; main's or another track's code may have ended as `FINDINGS`). **C17** the group in ci.yml is per job, so `deploy` of an older push can run after a newer one: job `deploy` asks, before its first deploy command, whether `github.sha` is still the head of `main`, and says plainly why it deploys nothing; a rollback on purpose needs its own switch, written down. **C20** `--all` waits for a held lock without a limit, and `migrate` and `deploy` have no `timeout-minutes`: a lane that waits too long ends as a failed database with its name; the plain run waits as before (migrate.test.ts, "waits for the migration lock as long as another session holds it"). **C22** is true only when `main` gets a database of its own.
- **Locks.** **C19** the file migrator goes on after its connection, and with it the advisory lock, is gone; **C21** the same in packages/db/src/online.ts. `generated/apply.ts` compares the lock's holder in every transaction: do the same, no second way.
- **C18** after a switch-over with only the `STANDBY_*` secrets removed, `--all` and the gate run green on the fenced old primary: both ask `standby.state` first and refuse there; the run of `standby:migrate` on the standbys themselves goes on, and a platform database without that table is no standby.
- **C12** (T11F's archive-drop.ts) a run that lost its lease answers `dropped` although its `done` changed no row, and another run erases its mark.
- **A7** the comment at the top of packages/server-admin/src/lifecycle/export.ts names `exportSourceFor`; the decision is `sourceOf` of branch.ts. **A8** the mutation table of tools/checks/test/ci-workflow/ci-workflow.test.ts ("job migrate has") changes only `STANDBY_URLS`: two rows more, for `STANDBY_REPLICATOR_URLS` and `STANDBY_SOURCE_URLS`.

## Read

- autobuild/reports/TS6B-security-review.md; autobuild/reports/TS6BS14.md (the lines handed to this step) and its review
- for each finding: its files and tests, and the entry in autobuild/reports/TS6B-hardening-list.md (A…) or TS6B-isolation-candidates.md (C…), which name a test and a smallest repair; line numbers there are of 484b13803 or 3c9b4882b, as the list says

## Owns

- point A7's comment in packages/server-admin/src/lifecycle/export.ts, nothing else there
- packages/db/src/env.ts, url-scrub.ts, migrate.ts, migrate-targets.ts, versions.ts, online.ts, archive-drop.ts, dated-parts.ts, logs-switch.ts, records-split.ts, snapshot.ts, generated/**; tools/db/** but create.mjs and databases.mjs; tools/standby/**, tools/neon-mock/**; tools/checks/ci-workflow.mjs, .github/workflows/ci.yml (jobs `migrate` and `deploy`) and generated-migrations.yml with their byte-for-byte copies in tools/checks/ci-workflow/ and the fixtures of tools/checks/fixtures/ci-workflow/ (a workflow, its copy, the literal in its test and the fixtures change together); every other file a line handed to this step names; their tests; docs/DECISIONS.md (new lines at the end)

## Do not change

- autobuild/reports/TS6B-security-review.md and the two lists; packages/*/test/contract/**, docs/contracts/**; an assertion is never loosened; no feature is added

## Rules

- **The test first**: write the test that shows the finding, run it on the unrepaired code (the report gives the failing line), then repair. One that cannot be shown after a real attempt is `not reproduced`, and no code is changed for it; a critical or high one cannot end so.
- The case named for a repair is **new or changed in this step**: the check compares it with the commit the step began at, and a case that stood there before, word for word, proves nothing.
- One line per finding handed to this step (a half that was left too), in the form of TS6BS14: `F<n>: repaired | <file> | <test file> | <title of the case>`, for a low one without behaviour (a comment) `F<n>: repaired | <file> | no test: <why>`; `F<n>: wrong | <file:line>`; for medium and low only `F<n>: not reproduced | <what was tried>` or `F<n>: left | <why, and where it goes>`. `F<n>: TS6BS14b | <file>` hands on what is of the third column. Nothing is handed back.
- Critical and high are repaired. One that cannot be: `STATUS: BLOCKED`, naming it.
- With nothing to repair, change no code and write `Verify: not needed, no code changed` in place of the full run.
- `For HUMAN_TODO:`, `For THREAT_MODEL:` and `For FINDINGS:` as in TS6BS14 (TS6BS16 writes them).
- A database the environment names keeps its behaviour: a fresh local database has no id before its first run, and `pnpm db:setup`, `pnpm db:migrate`, `--target multi --all` and `--target regions` must pass. No test calls `migrate()` on the shared `erp_test`; one that needs a database makes it with packages/db/test/migrate/databases.ts and is a `*.slow.test.ts` file. Put new cases into files this step's checks name in autobuild/plan.json.
- Unset `NEON_API_KEY` in every command. No message, log line, thrown error or stack carries a URL, a password or a key; an error is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.

## Done when

- `node autobuild/steps/ts6b-checks.mjs findings TS6BS14a` prints ok
- `node autobuild/steps/ts6b-checks.mjs ci`, `hourly` and `frozen` each print ok
- the files of this step's two test checks pass, each list with `node autobuild/steps/ts6b-checks.mjs tests <files>`, one after the other; the report gives the seconds of stack.slow and export-full.slow
- `pnpm verify` exits 0: one full run to its end (about 30 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s` (or `Verify: not needed, no code changed`, which the gate accepts only when that is so). A reviewer who changed anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`

## Out of scope

Findings of your own beyond the report (a serious one: repair it and add it as `N1: …`); the code of other tracks in main: `left` with the track's name; documents (TS6BS16). `pnpm kpi:k1` and `pnpm kpi:k2` are run by TS6BS15 on the final code.

## For the reviewer

Read the security review first, then this diff. Does each test fail without its repair (take one out and see)? For C1: does a first `--all` on a row registered `active` with an empty database still pass, can a creation that stopped before its id was written still go on, does a fresh environment database still migrate, and does the gate name the database and not its address? For the workflows: can a normal push still deploy, and does a job that deploys nothing say so? Is every `wrong` and `not reproduced` really so?
