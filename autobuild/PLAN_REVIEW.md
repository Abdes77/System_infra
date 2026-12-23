# Plan review of track TS6B

The planning agent (opus, high) wrote the plan from `autobuild/SPEC.md` and `docs/design/part-30.md`. Three read-only critics (opus, high) reviewed it on 22 December 2026: completeness and architecture (A), step design (B), model, effort and cost (C). Round 1 is below. The first plan had 17 steps, this one has 16: the CI step went into
TS6BS08, so the old TS6BS10 to TS6BS17 are now TS6BS09 to TS6BS16. Findings name steps by their new number. Each finding was checked against the code first (this branch, the TS6A checkout, `ab.mjs`, the installed driver, the OpenAPI file of `@neondatabase/api-client` 2.7.3).

## A. Completeness and architecture

| # | Mark | Finding | Outcome |
| --- | --- | --- | --- |
| A1 | MUST | A second database on one PostgreSQL server takes the first offline | Applied. TS6BS01 rule 0 (`server_in_use`, before anything changes), TS6BS10 stage 3 (same host and port as an environment URL or another row), tests in both, RUNBOOK sentence, question 5 of the security review |
| A2 | MUST | A new shared database takes tenants before jobs and copies serve it | Applied. `accepts_new` stays false for both kinds; TS6BS11 prints the `pnpm db:databases set` line; RUNBOOK warning until TS6C, checked by `docs`; DECISIONS line in TS6BS10 (deviates from design 2.10) |
| A3 | MUST | One registry row without a reachable database breaks the staff's alerts | Applied in TS6BS09, which is about lists of databases: only `active` and `draining` rows, ids without a dispatch URL left out with a log line, a retired database's isolation alert clears. `parts-tick.ts` reads the same list and gets the same filter |
| A4 | SHOULD | Removal is impossible in the two cases it exists for | Applied. Exactly two cases in TS6BS10: `active` of a deleted tenant with no row left in schema `tenant`, `restored` in a database of kind `restore`; each tested, near misses too; DECISIONS line (extends Q30.28) |
| A5 | SHOULD | Removal does not check that it looked at the database it drops | Applied: `readDatabaseIdentity` before anything is read; test with a credential that points elsewhere |
| A6 | SHOULD | Neon projects get one day of restore history | Applied: explicit `history_retention_seconds` 2592000, a clear error when the plan refuses it, the stand-in checks it. The live test asks for 6 hours, since the account is on the free plan |
| A7 | SHOULD | An incomplete project search can pay for a second project | Applied: `unavailable_project_ids` (its name in the API) means ask again, then fail; the stand-in can answer it |
| A8 | SHOULD | `DATABASE_SECRET_KEYS` is lost with `--target` and in a plain local run | Applied: `registryEnv` in TS6BS07, used by TS6BS08 to TS6BS11, a `--target` test in 08 and 11 |
| A9 | SHOULD | The pooled dispatch credential does not fit the workers | Applied: direct host for `erp_dispatch`, DECISIONS line in TS6BS01 (deviates from design 2.10 and Q30.28), ARCHITECTURE |
| A10 | SHOULD | Stored connections do not verify the certificate | Applied: `verify-full` for Neon and required for `postgres` unless loopback; RDS's authority through `NODE_EXTRA_CA_CERTS` in the RUNBOOK. Against real hosts it stays unchecked |
| A11 | SHOULD | Staff cannot take a stuck `preparing` database out of the release | Applied: `preparing` to `disabled` allowed in TS6BS13, RUNBOOK says that the id is then spent |
| A12 | SHOULD | The security review misses A1, A2, A3 and A5 | Applied: eleven questions, the two fleet files in its reading list |
| A13 | SHOULD | What a created database lacks until TS6C is written nowhere | Applied: a RUNBOOK paragraph with fixed words, checked by `docs` |

## B. Step design

| # | Mark | Finding | Outcome |
| --- | --- | --- | --- |
| B1 | MUST | Nothing stops the run before TS6A is in | Applied: `ab.mjs pause` before the last gate of TS6BS05, order of commands in `autobuild/steps/ORCHESTRATOR_NOTES.md`. Read in `ab.mjs` and tried on a small run: the gate works while paused, `current` is null afterwards, and the next step's `base` is the HEAD after the merge. The alternative (leaving the late steps out until a replan) was not taken: the plan would then fail its own requirement check |
| B2 | MUST | The acceptance gate runs `pnpm verify` against 1,000 s | Applied with C3: `skip_verify`, `fullrun` reads `.tmp/verify/vitest.json` as TADF did |
| B3 | MUST | `frozen.mjs --reviewed` fails on a shallow clone | Applied: the check `frozen` fetches the full history first when the clone is shallow. It passes here now |
| B4 | MUST | "A target with a problem throws" breaks tests on the shared database | Applied: only the online steps, `db:logs switch` and a row of `db:parts` fail; reading commands show "not reached" as today |
| B5 | MUST | TS6BS09 contradicts itself on async | Applied: the option functions stay synchronous and unchanged; the two step files and `db:logs switch` put the longer list in |
| B6 | MUST | The staff test's rows disturb parallel tests | Applied by B4 (the critic's second way): no reading command stops on such a row, and TS6BS13 now depends on TS6BS09. The file stays on the shared test database, because `authDb('admin')` reads the process's platform URL; a further scratch database would also have put the staff test outside `pnpm verify` |
| B7 | MUST | The `docs` check fails a reviewer who corrects a sentence | Applied: compared with the merge base of main |
| B8 | SHOULD | Reviewers are not told about the line their gate needs | Applied in every reviewed brief that needs a full run; only a first line `No changes needed.` counts |
| B9 | SHOULD | The stand-in's host has a port | Applied: `localhost`, the port in the URIs only |
| B10 | SHOULD | The check script is not guarded | Applied: in `protect` of every step |
| B11 | SHOULD | `test:split` in the strict run is an unmeasured risk | Applied with C4: this track's folders as a check of its own |
| B12 | SHOULD | K readings logged under the wrong step | Applied: `K3_STEP` to `K6_STEP`, `K4_STEP` in TS6BS07 too |
| B13 | SHOULD | `tools/checks/report.mjs` already fails on main | Checked, it does ("no row for suite kpi:ai"). TS6BS16 adds the row if it is still missing |
| B14 | SHOULD | SPEC.md's outline has other step ids | Applied: one line in TS6BS15 and TS6BS16 |

## C. Model, effort and cost

| # | Mark | Finding | Outcome |
| --- | --- | --- | --- |
| C1 | MUST | Failed steps climb to Fable | Applied: `models` is haiku, sonnet, opus. A replan must not add Fable back |
| C2 | MUST | Fable is planned as a builder | Applied: one read-only Fable agent, started by the orchestrator (notes, stop 2; prompt in `autobuild/steps/TS6B-security-review.prompt.md`); TS6BS14 on opus repairs, and needs no full run when it changed no code; THREAT_MODEL rows went to TS6BS16; the 70 % rule stands in the notes |
| C3 | MUST | The acceptance gate cannot pass on time | Applied, see B2 |
| C4 | MUST | The strict run includes the whole `test:split` | Applied, see B11 |
| C5 | MUST | Many database migrations in `pnpm verify` | Applied: every new test that creates or migrates a database is `*.slow.test.ts`; `neon` is stopped after two stages only. In place of a separate `testtime` check, `tests` fails a new ordinary file over 20 s. The pure parts stay in ordinary files, so `pnpm verify` still runs them |
| C6 | MUST | TS6BS02 is too weak on sonnet | Applied: opus, high |
| C7 | SHOULD | The versions step is too weak, the CI step too small | Applied: one step, opus, high |
| C8 | SHOULD | The acceptance gate repeats the long runs and overwrites readings | Applied: the gate reads the records (`suites`: `pass`, and later than the last commit) |
| C9 | SHOULD | The documents step pays for a full verify | Applied |
| C10 | SHOULD | The early diffs are read three times | Applied: no own review for TS6BS04; the reviewer of TS6BS06 reads its own diff and TS6BS04 |
| C11 | SHOULD | Paging and waiting loops written twice | Applied: `neonPages` and `neonUntil` in TS6BS03, used by TS6BS05 |
| C12 | SHOULD | `tenantDatabaseIds` is not mentioned | Applied: named with the one difference (a missing credential must stop a step); `probe.mjs` left out |
| C13 | SHOULD | Gate checks repeat each other | Applied. In TS6BS08 the check `ci` looks at the job and the three fixtures |
| C14 | SHOULD | Every brief repeats typecheck, lint and check after verify | Applied: only the gate runs them |

No finding was rejected as a whole. Three were met in another way than proposed: B1 (pause, not a shortened plan), B6 (the reading commands were repaired, not the staff test moved), C5 (a limit per file inside `tests`, not a `testtime` check).

## A skipped slow suite cannot pass

vitest leaves `*.slow.test.ts` out without `ERP_SLOW_TESTS=1` and still exits 0 when another named file ran; it also ignores a path that matches nothing. So the check `tests` sets the variable itself, needs every named file to exist and to have run, a least number of passed cases, and none skipped. `suites` requires both acceptance commands to start
with the variable, each named path to exist, and a `pass` recorded after the last commit.

## The validator's warnings

- "the last step should be kind accept": the documents come last by `autobuild/CHAIN.md` (step 3, "The last steps"), because they quote the readings of the acceptance step.
- "milestone M3 has 4 steps but no integrate step": TS6BS12 runs creation, migration, versions and the command together against a real database, and TS6BS14 with its review and the Fable review before it read the whole path; a further step would read the same code a fourth time.

## Second look and the tracks beside this one (23 December 2026)

TS6BS01 and TS6BS02 were built by then and were not changed. The architecture critic (opus, high) read TS6BS09 and TS6BS10 once more; the chain session asked for the join with T11F and TS7A; the reports of the two built steps were read. Every point was checked on the branches (`claude/final-build-t11f` 62abd3b87, `claude/final-build-ts7a` b1de598a5, `claude/final-build-ts6a` 9f7967a79).

| # | Mark | Finding | Outcome |
| --- | --- | --- | --- |
| D1 | MUST | A removal that stops halfway can never be finished | Applied in TS6BS10: `removing: 'true'` in `provider_ref`, committed before the host is called; the next run goes on from there; a test that stops between the drop and the rows |
| D2 | SHOULD | A creation that broke off cannot be removed and costs money at Neon | Applied, and made narrower than proposed: only without a row in `platform.database_versions` and only when the environment does not name the id, because a database registered by hand can have data and no credential. For `local` without a reference nothing is dropped (see F1). For `postgres` the host and port are looked at before stage 1; a late `server_in_use` leaves the `preparing` row |
| D3 | SHOULD | Online steps and the owner's commands lose `DATABASE_SECRET_KEYS` | Applied: `online.ts` in TS6BS09, `registryEnv` in all four, a `--target` case; `registryEnv` (TS6BS07) carries `NEON_API_KEY` and `NEON_API_URL` too |
| D4 | SHOULD | The `server_in_use` test cannot be written | Applied: the test-only `roles` and `isLoopback`, the second refused without the first |
| D5 | SHOULD | A `disabled` database is skipped in silence | Applied: a log line in `migratorDatabaseIds`; the RUNBOOK names `pnpm db:migrate --database` and `pnpm db:logs switch` before it is enabled again |
| E1 | asked | T11F has a stand-in for Neon already | TS6BS04 extends that file. T11F's exports, options, port, control routes and "a project exists on first use" stay; its tests are frozen for the step. TS6BS03 takes the code out of the restore source as T11F leaves it (`readyWithinMs`, `closeRun`, its rule for the stand-in's host stay there). TS6BS05 waits for branch and endpoint, as that source does. All three first check `ready-t11f` |
| E2 | asked | Does `early` hold after the merge of T11F | Yes: it compares with the merge base of main. Its list now also has the files TS6A's own merge of main added. With TS6A merged it answers ok, so one merge can serve both stops |
| E3 | found | T11F adds lists of databases | TS6BS09 also covers `finishArchiveRuns`, `partsDatabasesOf` and `platformDatabaseIds` (which T11F's archive runs share); without that an audit month of a registry database would never be dropped |
| E4 | asked | TS7A makes `pnpm standby:migrate` the command of job `migrate` | TS6BS08: `pnpm standby:migrate --all`, then `pnpm db:versions --gate`. Today `standby:migrate` would drop `--all` without a word, so both commands read one function, `migrateFlagsFromArgs` (TS6BS07). With a standby and a registry database the environment does not name it refuses. Every rule of the check stays; the run line it requires becomes exactly the one with `--all`. DECISIONS line for the deviation from Q30.24. Without TS7A in main the step builds the design's form, and the notes say who joins them |
| F1 | from TS6BS02 | `remove` of `local` drops `erp_db_<id>` whoever owns it | TS6BS10 never calls `remove` to clean up, and removes a `local` row without a credential only when it has a reference (`create` stores one only after it checked the owner) |
| F2 | from TS6BS01, TS6BS02 | Notes for later steps | Taken over: credentials only for `created` and `passwordSet`; the import cycle and late options in TS6BS05; `tsx` in TS6BS11; a server that logs statements holds the plain passwords (RUNBOOK and threat model, TS6BS16); the time of a full `pnpm verify` is about 27 minutes |

Rejected: nothing. One part of D2 was not taken as proposed ("no migrator credential: `remove` may run", without a further condition), for the two reasons above.

Uncertain: T11F, TS6A and TS7A can still change before they merge. TS7A's own rehearsal and tests were read, not run. A branch of a created project has no database of its own in the stand-in; track TS6E decides that.
