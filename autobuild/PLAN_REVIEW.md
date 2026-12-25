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

## Replan of 23 December 2026

By a planning agent (opus, high) after TS6A's head 9b907688 was merged into this branch (b02dd3164). TS6BS01 and TS6BS02 are done and unchanged. No requirement was dropped; where one is split, both steps cover it.

**The order.** T11F may take long, so everything that can be built and proven without it comes first: TS6BS06 to TS6BS13, then stop A, then TS6BS03, 04, 05, 09a, 05a, then stop B, then TS6BS14 to TS6BS16. Steps keep their ids, so the numbers no longer rise. New milestones M4 (Neon and T11F) and M5.

| What moved | From | To |
| --- | --- | --- |
| Every Neon case of creation, removal, the command, "like main" and the search for credentials; KDB4 for the stand-in; the review of TS6BS04; region `ca` refused by the command | TS6BS06, 10, 11, 12 | TS6BS05a (new, kind integrate) |
| Archive runs (`finishArchiveRuns`), `partsDatabasesOf`, the archive tick: T11F's files | TS6BS09 | TS6BS09a (new) |
| Correcting the later briefs against TS6A's final code | TS6BS06 | done here; TS6BS06 is now of kind build |

**The seams for Neon until then.** `HostKind` includes `neon` and `hostFor('neon')` refuses with one fixed sentence (TS6BS06, opened by TS6BS05); `CREATABLE_HOSTS` in `create.ts` refuses it before anything is written, also when the adapter exists (TS6BS10, opened by TS6BS05a); `registryEnv` already carries the two variables (TS6BS07); the pooler host and the reference are opaque, `hostFor` is injectable (TS6BS10).

**What TS6A's final code changed in the briefs.**
- `setDatabase(sql, args, ctx)` takes `{ vars, keys, secrets }`, `requireMigrated(sql, id, vars, keys, secrets)`; the keys are read apart from the URLs; `readStdin`, `checkCredentialUrl` and the formatting stay in the tool (TS6BS06, 11).
- `databaseUrl` and `listDatabases` cache (5 minutes, 60 seconds) and ask through `platform_api`: owner code reads the rows itself with `openCredential` (TS6BS07, 10).
- `datedPartsDatabaseIds` is asynchronous and includes the registry: the hourly parts look is already half repaired (TS6BS09), and T11F's rule breaks without a word from git when both are merged (stop A, TS6BS09a).
- `createScratch` takes only prefixes `erp_ts6a_<letters>_` and makes one database that is platform and `main` in one (all slow tests).
- Line ranges, the scratch platform of the staff tests, the sections TS6A wrote in HOWTO, RUNBOOK, THREAT_MODEL and HUMAN_TODO: three sentences there become untrue with this track and get an added line each (TS6BS16).
- `tools/checks/ci-workflow.mjs` says nothing yet about the commands of job `migrate`; the old brief leaned on TS7A's rules. TS6BS08 now describes the form without TS7A in full and keeps the one with it.

**Findings of TS6A.** F1: TS6BS06, a role check of the stored `client` and `admin` credentials in the gate that opens a database, and stage 6 of `db:create`; the start-up check keeps reading the environment. F2: TS6BS08, `--all` and the gate in CI; a registered database in use that the job cannot reach makes it red. F6: no command over the whole registry runs on the shared test database; whole-list rules are tested on a
scratch platform, `databases.list` only by the file's own rows. F5: see the split check below.

**Decided while replanning.** One `servedDatabaseIds()` for all fleet lists instead of three queries (TS6BS09). Test files that use `erp_multi_platform` take a lock and delete their rows, because the gate runs `--target multi --all` over it.

**ts6b-checks.mjs.** Every command was looked at for "compared with main".
- `docs` compared with the merge base of main: TS6A's changed lines would count as this track's. Now it reads every head merged into this branch and main's own (`foreignHeads`), and a line one of them dropped is not this track's loss. Tried in a scratch clone: now, with TS6A landed in main, with T11F merged, with both landed and main merged; a changed line of TS6A is found each time.
- `report` took "files of this step" from a diff that could hold a merge; now from the step's own commits. `frozen --reviewed` compares nothing with main (record lines, their reports, merges in the history of HEAD): it was right and passes. `suites` and `fullrun` compare with the last commit. TS6BS15 compared K3 and K5 to K7 with main's `kpi.json`; it now takes the file it starts from, which holds TS6A's newer readings.
- `early` is out of every remaining step; the command answers ok for the two finished steps that name it, and its file list is gone.
- New `gate`: the report line first, then the named tests beside typecheck, lint and check. These are the two lanes of `pnpm verify` on this machine (`lanesFor`), so one vitest run at a time uses the shared test database. Six test files with the three phases took 92 s. K1, K2 and K4 stay alone. It does not empty `.tmp/verify`, so a second try of the acceptance gate still finds the record.
- New `split`: `pnpm test:split` over the test folders and files this track writes or changes, with their normal limits; every failure counts. `packages/db/test` as a whole could not pass, because `packages/db/test/contract/sql-isolation.test.ts` fails by time in split mode on main too (TS6A-F5). A first version ran that file again with 60 s a case; the coordinator had it removed, because no limit is raised to get a pass. The
  file is now not run in split mode, and the report of TS6BS15 and the pull request say "not verified in split mode"; `pnpm verify` runs it with its normal limits.
- The parts of `gate` and `static` keep the limits they had as checks of their own (tests 1,500 s, typecheck and lint 600 s, check 900 s); `suites` no longer takes a failed K3, K5, K6 or K7 command for a reading. No other raised limit, retry or exception was found in the script, the plan or the briefs.
- Found by the split check: five tests of TS6A fail in a container whose `multi` databases are new, in plain `pnpm test` too, because the global setup leaves the flag `logs` of target `multi` at `v2`. With the flag set to `legacy` for one run, every path of the list that exists today passed (129 files); the flag was put back. TS6BS06 repairs the setup before anything else. Three paths of the list do not exist yet.

**Models.** Opus high for the database, concurrency and work across packages (TS6BS06 to 10, 12, 13, 03, 05, 09a, 05a, 14); sonnet medium for TS6BS11, 04, 15, 16. Every review is opus high. No Fable in `plan.models`; the one security review is started by hand (stop B).

**The validator's two warnings** are those answered above; for M3 the later TS6BS05a, of kind integrate, runs the whole path once more.

**Uncertain.** T11F was read at b230194b2, with four of its steps to go; its names and the conflicts listed in the notes can change. Whether TS7A comes with T11F's head. How long the slow files take together: the timeouts of the gates are estimates. Nothing of Neon or RDS was tried.

## Replan after the merge of T11F (23 December 2026)

T11F's reviewed commit b230194b2 is in this branch (702481b8f) beside TS6A; TS6BS01, 02, 06 and 07 are done and unchanged. This section replaces the order, the seams for Neon and stop A of the section before it.

**The order.** Nothing waits, so the Neon host comes before what uses it: TS6BS08, 09, 09a, 03, 04, 05, 10, 10a, 11, 12, 13, stop B, 14, 15, 16. Creation, removal, the command, "like main" and the credential search are built for all three hosts at once. Gone with the waiting: TS6BS05a, `CREATABLE_HOSTS`, the refusals of `neon` that a later step would have replaced, the check `ready-t11f`, stop A. `HOST_NOT_BUILT` is built already and goes in TS6BS05.

| Change | Why |
| --- | --- |
| TS6BS05a is dropped, TS6BS10 split into TS6BS10 (creation) and TS6BS10a (removal) | the same number of steps, but no code written to be opened later; the one place that drops a database gets its own reviewer |
| TS6BS09 takes T11F's archive runs; TS6BS09a is now the staff server | one step for all lists would touch 13 source files in three packages; so each is one side: the owner's commands, and server-admin |
| The review of TS6BS04 | with TS6BS05, its first user |

**The merge agent's findings.**
- The export's project: confirmed in packages/server-admin/src/lifecycle/branch.ts (`exportProjectIdFor`) and packages/db/src/snapshot.ts (`adminUrls`). TS6BS09a takes the fallback to `NEON_PROJECT_ID` away and makes a branch only for a database whose admin connection the environment names; every other export reads live, through `getTenantDb`, which reaches a sealed database. One expectation of T11F's branch.test.ts changes with the behaviour. An environment database that shares the platform's project needs its own variable from then on.
  For TS6E: branches from the registry's `provider_ref`, snapshots through a sealed credential, the own-id check inside a snapshot; for TS6D: an export whose tenant moves.
- `configuredOf` and `partsDatabasesOf` await already; `platformDatabaseIds` stays exported (TS6BS09a).
- Archive months copied for registry databases and dropped by nobody: closed in TS6BS09, with a case that fails without the change.

**From the reports of TS6BS06 and TS6BS07.** `migrate({ databaseId })` resolves when the database failed, so stage 5 looks at `result.failed`; `--database` does not migrate the platform; the gate asks for `erp_<role>` by name, so tests with scratch roles end before stage 4 (TS6BS10). A pooled or malformed registry URL is `unreachable` in `db:versions` and stops a whole `--all` run (TS6BS08, RUNBOOK). The two limits of the gate went into the security review. packages/db/test/migrate/databases.ts is the helper of the later tests. No test of the later steps migrates a shared test database (TS6B-F2).

**`frozen --reviewed`** is red in this branch until T11F's archive is in main. The check `frozen` runs the same command and lets one missing report pass, T11FS01's, and only because it reads that report in T11F's reviewed commit and finds the frozen file of the record line named there. Every other line of the command is a fault, also one of an unknown kind. Tried in a scratch clone: another missing report, a report that does not name its file, a changed frozen file and a record line for another file are all found.
Today it still names `TS6BmergeT11F.review.md`, which the merge's reviewer is writing. The suite `frozen:reviewed`, the command without help, moved from TS6BS15 to the closing.

**`docs`** now looks at what the steps' own commits and the working tree take away from other tracks' lines, no longer at what the merges and their repair did: the merge's review corrects lines of docs/ARCHITECTURE.md at this moment. Tried: a line taken by a step or in the working tree is found, one a merge repair changed or a step's own line is not.

**The validator's warnings**: M2 and M4 have no integrate step. TS6BS12 runs creation, migration, versions and the command together, TS6BS13 comes after all lists, and the security review and TS6BS14 read the whole path.

**Uncertain.** T11F's last steps are not here (its documents, two measurements); what they change in branch.ts or in the texts is met at the closing. Nothing of Neon or RDS was tried.

## Replan after the merge of main b97228fce (23 December 2026)

`main` b97228fce (TS6A, TS7A, TS10A, T12G and eight more tracks) is in this branch (a909c34c5); TS6BS01, 02, 06, 07 and 08 are done and unchanged. T11F is still the one track that is here and not in main. The heads, names and line numbers of the briefs that follow were compared with that commit.

**One new step, TS6BS09b.** Main brought lists that come from the environment's URLs only. Per list:

| List | Owner | Safe until then? |
| --- | --- | --- |
| `generated/apply.ts` (generated tables, parity) | **this track, TS6BS09b** | no: a move on a registry database was one log line and exit 0, also in the hourly job. Now it is made, or is a failed item and the job is red |
| `tools/db/typemoves.mjs` (`status`) | this track, TS6BS09b | it changes nothing, but it is where an operator looks for the same gap |
| `generated/replay.ts` | TS6D, which gives it the URLs of a move | yes: `database_unknown`, thrown |
| `REPORTING_TENANT_DATABASE_URL_<ID>` | the environment, on purpose | yes: without a copy the database itself is read |
| `tools/standby/**` | TS7C | yes: `standby:migrate --all` refuses by name |
| the queue (`dispatchDatabaseIds`), the worker, the feed's expiry, the nightly copy | TS6C | as before: no tenant is placed there before TS6C (RUNBOOK) |

It is a step of its own because it changes a workflow's secrets and the check that guards them, which TS6BS09's reviewer should not meet in passing. docs/contracts/tenancy.md §8.4 is kept: a lost connection still ends the phase. The merge's review wrote a case that pins the skip in all.slow.test.ts; it and one case of apply.test.ts change with the behaviour, and the brief names both.

**A standby and `pnpm db:create`.** Both a refusal and a warning, because the command cannot see every case. `STANDBY_URLS` in its environment: refused before anything is made. The list only in GitHub: the platform database's own mark (`standby.state.role` `primary`) gives a warning before the first stage; no refusal, because the mark stays after a switch-over when no standby is left. The RUNBOOK line says the same for a database registered by hand and for a standby set up later.

**The rest.**
- TS6BS12 compares the schemas `standby` and `meta` (with `generated_migrations`) and what stands in them; 98 tenant files, compared as lists.
- TS6BS13: exempt from T12G's rule, since both procedures read platform rows only; the guard logged.test.ts is in its gate, and in that of TS6BS09a, whose file it names by line.
- TS6BS15: both sums are full (12,585 of 12,600 and 16,195 of 16,200 s), and new core suites count in both, so the room comes from core suites; the brief names the widest. `tools/accept/run.mjs` starts a real run on any call but `--floor` and `--check`.
- TS6BS16: `tools/checks/report.mjs` fails on main (two rows of `test:split`, the first `fail`, the reading `pass`); one honest row above, no row or reading changed.
- The security review reads the staff access of the merge (question 12) and the merge's review last; `findings` asks for those files.
- ts6b-checks.mjs: with TS6A in main the comparisons give the same answers (`docs`, `report`, `frozen` tried); new: `hourly`. The exception for T11FS01's report stays until T11F lands.

**For the trunk (TS7C or TS10B).** With a standby, `standby:migrate` leaves the generated phase out, but the hourly workflow does not get `STANDBY_URLS` and would run it on the primary. Not changed here.

**Uncertain.** The merge's review was not finished when this was written. The seconds in docs/acceptance/suites.json are older readings; TS6BS15 measures again.

## Replan for the join with TS7B (24 December 2026)

Track TS7B (tenants in regions, b0c04a8bf) lands before this one and left the join to it (autobuild/specs/TS7B-JOIN.md). Written before the merged tree existed, from b0c04a8bf, main b069e2035 and 484b13803.

**Three new steps.** TS6BS13a (J1: one way to `na1`, one role check, the guard over this track's connections) and TS6BS13b (J2: `na` in `NEON_REGIONS`, no database in an unknown region, findings TS7B-F5 and F6, the answer on F3), as the join file asks. TS6BS14a, the second half of the repairs: two reading agents left 17 open points beside what the security review will find, in two sets of files (creation, registry, removal; migrations, gate, archive, messages, staff), more than one context holds. The review writes its own findings before it opens the two lists.

**Where the join file was corrected** is said in the two briefs: the migration target, `db:databases set` has no `--note`, the numbers of the suites.

**ts6b-checks.mjs.** New: `join`, `regions`; `findings` covers two steps, asks for the files of the join, for every merge review and for a verdict on each open point, and holds a repaired finding to a named test that exists. `docs` asks for the lines of the join. `suites` asks for `regions-guard` and `regions-signup`, and takes a `fail` of `kpi:k1` or `kpi:k2` **by time only** when a complete run passed and the report says so in fixed words (orders 327 and 402). This is the one place where a check accepts something it refused before; every other suite, a failed case and a leak are refused as before.

**Compared with the merge of main, 6a3dca297.** The patch applies; platform migration 3115 is free; one copy of the role check, with `JSON_TYPES`; TS6C is not there; the seven `deploy-*` fixtures still need TS6BS13a; every test file named in plan.json exists but the two `add-database*` files that TS6BS13b makes; 112 suites, 12,594 s core and 15,849 s in all. Not run there: any test, `docs`, `frozen`, K1 and K2 with their seconds.

### Second round: an independent critic (24 December 2026)

Eleven points, each compared with the code of 484b13803 and of the merge of TS7B, af3fe6ef2; all applied, one in another form.

1. `join` and TS6BS13a missed the owner commands' wrapper `connect(`: archive-drop.ts, generated/apply.ts, generated/replay.ts and online.ts were in no list. Added, with `postgres<…>(`; 27 files at 6a3dca297. Not by `\bconnect\(`, which also takes `client.connect()` of mail-socket.ts: the pattern leaves method calls out, so no exception list is needed.
2. C1's repair refused databases registered `active` before their first migration, as several slow test files do. Of the two ways out the narrower condition was taken: refused only when `platform.database_versions` shows that the database was migrated before. No setup and no assertion changes. The recipe is corrected; what stays open is named in the brief.
3. to 5. The security prompt bars, by path, the repair briefs, PLAN_REVIEW.md, FINDINGS.md and the reports until its own findings are on the disk; questions 14 to 17 ask without the answer, the repair or a step, and question 3 too, which gave away A5; what needs a step report comes after the lists.
6. The new `na` case of registry.slow.test.ts needs the file's `tenant()` and `move()` to take a region: `tenants_place` asks for a database of the tenant's region.
7. TS6BS13b runs the other users of `addDatabase` and `register` in a second test check (two more files than the critic named: registry-rows.slow, migrate-all.slow).
8. `findings`: the case that proves a repair must be new or changed since the commit the step began at.
9., 10. A6 and A7 stand in TS6BS14a's column and list of files. The staff side (C2, C5, half of A9) moved there from TS6BS14.
11. `docs` looks for the five Q31 ids in this track's own section of BUILD_REPORT.md (TS7B's section has the same ids), for the sentence on the warning, and compares the names of `OPENING_WAITS_FOR` in RUNBOOK with the list in the code.

**Added after the review of the merges.** Its finding F2 (`oauthForward` answers 500 for a tenant of another region) goes into `OPENING_WAITS_FOR` in TS6BS13b, by the id FINDINGS.md gives it; `regions` reads the id there, `docs` compares the RUNBOOK with the list. The repair stays out: it lies in packages/server/src/connectors and needs another way to hand on the code, since hop 1 chooses the parameter's name by the connection it may not read.

### Third round: three second readings, and the queue's key ring (25 December 2026)

Three agents read deletion, roles and migrations at 3c9b4882b without the lists (5, 5 and 9 points; nothing was run). Each point was compared with the code before it entered; none had to be dropped.

- **One list.** All stand in autobuild/reports/TS6B-isolation-candidates.md. Doubles are merged, the sharper sequence and the higher severity kept: roles F1 is C2 with the staff half of A9, roles F2 is C4, migrations 1 is C3 (now high), migrations 4 is C1's gate half, deletion 4 is A4. New: C9 to C22, each with the track that caused it. The driver's use of a `user` in a URL's query (C13) was looked up in postgres 4.2.0. C11 rests on an answer of Neon nobody has seen; the list says so.
- **Verdicts.** `findings` asks for all of C1 to C23. A point ends as `FINDINGS` only with "not this track's: …"; a cause in this track's own code is accepted as a finding, and a low or medium one may still be `left` with its reason. This is stricter than before. `findings review` reads the form of the review alone, so a wrong form is seen at stop B and not by a builder who may not touch the report.
- **A third repair step, TS6BS14b.** Up to 32 points in three sets of files. TS6BS14: into service and staying there (11 points, most of one cause). TS6BS14a: migrations, gate, workflows (12, several small, five perhaps not this track's). TS6BS14b: making and removing (9, among them C9, the one path that deletes live data). Handing on goes forward only. Every test file the two old gates named stands in one of the three; new in them: isolation-probe, fleet/isolation, tools/db/databases, migrate and online. TS6BS15 depends on TS6BS14b.
- **One check for C2, C3 and C16** is in TS6BS14's brief as a proposal to weigh, with what speaks against each form (`erp_admin` may write the row; tests set `active` by plain SQL; a trigger sees no checkout). The builder decides with the tests of each point.
- **The key ring of `dispatch`** (orders 606, 615, 625): autobuild/steps/TS6B-dispatch-keys.md, outside plan.json until pull request 220 is in main; ORCHESTRATOR_NOTES.md has both ways on. The plan entry given there was tried with `validate` on a copy. Two things found while writing it: `pnpm db:create` itself stores a `dispatch` credential for every server, which the rule of order 615 forbids for a hosted one (C23); and without the ring the drain pass of the client and staff projects serves only databases their environment names, so a hosted database that only the registry knows has no background work while no worker is hosted. The brief says both.

### Fourth round: an independent critic of the repair briefs (25 December 2026)

13 MUST and 14 SHOULD, each compared with the code of e873f8321 (the key ring's with 220's head 8cbf1905f). All but the parts named under "Where the plan differs" are applied. Nothing was run but `validate`, `node --check` and `findings` on a scratch copy with made-up reports (green, and red for each new rule). TS6BS13a and TS6BS13b are unchanged.

- **The candidates list** has a line "Corrected on 25 December 2026" in the entries C2 to C7, C9 to C11 and C13 to C23 where a test or a repair idea was wrong; that line wins, and the briefs say so. New there: "Prepared lines for autobuild/FINDINGS.md", P1 to P9.
- **M8, the one check.** TS6BS14 lists seven conditions, each with a case: closing is always possible, no login while the row is locked, no path passes it by (inserts too), staff cannot run the gate, when it stops being true, what the rows of today get, setups and not assertions. Several small checks are named as equal, one for each point.
- **M1, C11.** "Gone" is believed after an earlier run's own note that it asks for the deletion, with the stored migrator credential reaching the database no more, or on the operator's word. **M2, C9.** A refused removal takes its mark out, and only for a finding that is certain.
- **M3, M4.** No frozen contract and no start-up check changes: C14 is read on the connection C13's repair opens, or is left. The probe gets the expected line of a role; `erp_owner` is a line for HUMAN_TODO, because nobody has seen what Neon gives it.
- **M5, M6 and main's other points.** C12, C17, C18, C19, C21 and C22 are proposed as FINDINGS with proof and repair (P1 to P4, P6, P7). TS6BS14a keeps C20 with numbers: 20 minutes for a lock (the hourly job may hold it for 15), 90 and 60 minutes for the two jobs, which had GitHub's 360.
- **M10.** `findings` now asks for a line and a case of its own for each accepted point, a slow test file that a check of the step runs, the same proof for the half behind `here:`, and `C23: repaired` in any case. The rows of an `it.each` belong to its case (S11). All stricter than before but the last, which corrects a refusal nobody could satisfy.
- **M11.** stack.slow.test.ts is out of TS6BS14a's second check, where no other step had it either; it is run before and after the step, its red cases are recorded by title, and `findings` refuses a red case outside the last 8 days of a month or one that is new. It is run again at the closing. TS6B-F10 (all.slow.test.ts) is repaired in TS6BS14a, in the setup.
- **M12, M13, S12, S13, the key ring.** The staff process does not get the ring: `worker_down` judges such a database by the workers' note. `reseal` works ring by ring and judges "unchanged" by opening. Eight test files more in the gate.

**Where the plan differs from the critic.** M1: the project's organization id is not stored, because which Neon call tells a key its own organization could not be checked; the credential and the operator's word need no such answer. M2: the foreign reference stays when the mark goes, so that no `projectId` is lost; the next run looks again. M5, M6: no repair here, by the coordinator's decision. M10: a case may also stand in an ordinary test file outside the gate, since the full `pnpm verify` the gate asks for runs it; the danger was in slow files only. S14: no fourth step; when TS6BS14 has no room, A5's first half and C14 are left (P8, P9), in TS6BS14b C8 (P8), each only when the review calls it low; C3's sequence B goes with C17 (P2), the silent database of C20 is P5.

### Fifth round: a second critic, on the corrections and on TS6BS13b (25 December 2026)

2 MUST and 12 SHOULD, each compared with the code of a642ac976. All are applied, N1 with one part in another form. Nothing was run but `validate`, `node --check` and `stackProblems` alone on made-up report lines; no test, no database.

- **TS6BS13b.** N2: the constraint of 3115 is called `databases_id_check` and stands in packages/db/src/schema/platform.ts too, which the step now owns; functions.test.ts compares the two and is in its gate already, so plan.json stays as it is for this step (none of its protected paths covers the file). S1: the database the new case for TS7B-F3 needs. S2: only the control plane asks `unlistedRegion`. S3: TS6B-F10 is named with the way out. S4: 50 minutes, also in TS6BS14, 14a and 14b. S5: of the two ways the stricter one, `'TS6B-F6'` goes into `OPENING_WAITS_FOR` and `LEFT`.
- **N1, C23.** The printed line says that no `dispatch` credential is stored and none is to be stored, and never names `set-credential`; a case asserts it. Corrected in TS6BS14b and in the candidates list. TS6B-dispatch-keys.md takes the line and its assertion out again and names the new ring as the first thing to set; TS6BS16 names the password as well.
- **S6 to S9.** C11: only `3D000` counts as "gone". C9: the note goes out with the mark, is bound to its `projectId`, and `setDatabase` refuses to write it. C23's exception goes by `credential`, with a role list that has `dispatch`. TS6BS14 and TS6BS14b own platform.ts for a new column or check, and functions.test.ts is in both gates.
- **S10.** Titles are split at ` || `. After the step a red case must have been red before or be the dated one, also when nothing was red before; TS6BS14a says the same. Stricter than before; the other change corrects a refusal of a right report.
- **S11, S12.** C17 accepted as high is repaired as P2 names it, or the step is `BLOCKED`. The attributes of `erp_owner` are read on a trial project before the first hosted `pnpm db:create`.

**Where the plan differs from the critic.** N1 asks for `DISPATCH_TENANT_DATABASE_URL_<ID>` in the two workers' environment only. Order 615, which holds for every chain, and TS6BS16 name the client and staff projects too, because their drain pass does the background work while no worker is hosted. The briefs follow the order; a URL there gives that project the queue's role on that one database, not on all. Changing it needs a new order.

**Seen and left.** TS6BS15.md also says "about 30 minutes" for the full run; it is not in the critic's list.

### Sixth round: the security review against the repair briefs (25 December 2026)

autobuild/reports/TS6B-security-review.md (a9fb2fa15; it read 743aee5a8) has 29 findings: 2 high, 13 medium, 14 low. TS6BS14 was being built, so its brief is unchanged; TS6BS14a.md and TS6BS14b.md, two gates in plan.json and three checks are. Each finding was compared with the code. Nothing was run but `validate`, `node --check`, `ci`, `docs` and `findings`, the last on a scratch copy with made-up reports (green, and red for each new rule); no test, server or database.

**Who owns what**, by the table of TS6BS14.md: a point by its row; a finding without a point by its file; one in two columns, when it is not high, by the first later step that fits.

| Finding | Severity | Point | Files | Step |
| --- | --- | --- | --- | --- |
| F1 | high | C9 | packages/db/src/create.ts | TS6BS14b |
| F2 | medium | A9 | registry-write.ts (and what staff open) | TS6BS14 |
| F3 | medium | C2 | server-admin procedures/databases.ts | TS6BS14 |
| F4 | medium | A5 | registry-write.ts, tools/db/databases.mjs | TS6BS14 |
| F5 | medium | A3 | platform migrations 3000, 3113 | TS6BS14 (new migration) |
| F6 | medium | A2 | create.ts | TS6BS14b |
| F7 | low | A1 | env.ts; the `--note` of databases.mjs and create.mjs; typemoves.mjs | TS6BS14a |
| F8 | medium | none | server-admin fleet/alert-rules.ts, fleet/alerts.ts, lifecycle/alert-rules.ts | TS6BS14, **not in its brief** |
| F9 | medium | none | hosts/roles.ts (TS6BS14) and create.ts (TS6BS14b) | TS6BS14b, **between two columns** |
| F10 | low | none | generated/apply.ts | TS6BS14a |
| F11 | low | none | ci.yml, job `migrate` | TS6BS14a |
| F12 | low | none | create.ts, tools/db/create.mjs, docs/RUNBOOK.md | TS6BS14b answers, TS6BS16 writes |
| F13 | low | A4 | archive-drop.ts | TS6BS14a |
| F14 | low | A6 | hosts/postgres.ts | TS6BS14b |
| F15 | medium | C1 | migrate.ts, versions.ts | TS6BS14a |
| F16 | medium | C3 | registry-write.ts, migrate.ts, create.ts | TS6BS14; its second sequence goes with C17 |
| F17 | low | C4 | create.ts (stage `active`), registry-write.ts | TS6BS14 |
| F18 | low | C5 | server-admin procedures/databases.ts | TS6BS14 |
| F19 | low | C6 | create.ts, registry-write.ts | TS6BS14b |
| F20 | low | C7 | `resealCredentials`, databases.mjs | TS6BS14b |
| F21 | low | C8 | create.ts | TS6BS14b |
| F22 | medium | C10 | create.ts, hosts/neon.ts | TS6BS14b |
| F23 | medium | C11 | hosts/neon.ts, create.ts | TS6BS14b |
| F24 | medium | C13 | registry-write.ts, databases.mjs | TS6BS14 |
| F25 | low | C14 | registry-write.ts | TS6BS14 |
| F26 | medium | C15 | isolation-probe.ts | TS6BS14 |
| F27 | high | C16 | registry-write.ts, migration 3002, migrate-targets.ts | TS6BS14 |
| F28 | low | C20 | migrate.ts, ci.yml | TS6BS14a |
| F29 | low | C23 | hosts/roles.ts, create.ts | TS6BS14b, in any case |

TS6BS14 hands on 17: F7, F10, F11, F13, F15 and F28 to TS6BS14a; F1, F6, F9, F12, F14, F19 to F23 and F29 to TS6BS14b. **Where two steps meet:** F4 and F15 look at the same wrong credential, when it is stored (TS6BS14) and at each release (TS6BS14a); F5 and F19/F22/F23: the note of TS6BS14b must be closed to `erp_admin` as TS6BS14 closes the mark; F7's `--note` lies in files of the two other columns and is TS6BS14a's by its row. No repair is asked for twice.

**What changed in TS6BS14a.** F10 and F11 are new. F10 rewrites two cases that pin the opposite; the contract's sentence on a lost lock stays true, so nothing frozen changes. F11 replaces a rule of ci-workflow.test.ts that asked for the job's `env` by a stricter one. F7 has two places more, F15 a second case for the gate, F13 "or none". C1 stays narrower than the review's repair, with the reason; its own test passes. A7 and A8 are out: "no defect" is not built.

**What changed in TS6BS14b.** F9 is new, with the way to test it on the one server all tests share. F1 has the review's own test with two registries, F19, F22 and F23 one note that only the migrator writes, F6 its exact look, F21 a lock that refuses instead of waiting, F12 its answer. The corrected entries of C9 and C11 stay where the review asks for less ("nothing found, go on as today").

**C17.** The verdict is `FINDINGS`, high, main's code. The fifth round's rule "accepted as high is repaired here" has no case any more and is out: chain F brings it to the keeper, TS6BS14a writes the line and touches no group, `needs`, `if`, step or command. F16's second sequence hangs on the same line.

**The checks, all stricter than before.** `findings` asks TS6BS14a for a line under `For FINDINGS:` for each point of its row with that verdict (C12, C17, C18, C19, C21, C22), refuses one that is called repaired, and refuses a change of ci.yml beyond `env`, `timeout-minutes` and comments (compared with the step's base, or with main when its repair came in); what it asks for this track's own findings is unchanged. `ci` looks for the secrets in the steps that need them and refuses one in the job's `env`; it is red until F11 is repaired, and no check of a step before TS6BS14a that is still to run names it. `docs` asks that each RUNBOOK heading the code names is there (F12).

**For the reviewer of TS6BS14**, because its brief does not say it, or says it for less: F8 as a whole; F5's column rights for `erp_admin` (the brief has only the guard on the mark); F4 is medium, so A5 may not be `left` as a low point, and it covers `dispatch`, `backup` and `verify-full` in `set-credential`; F16 also for as many files with another digest, and by checksum; F24's list of allowed query parameters.

### Seventh round: pull request 220 is in main, two steps more (25 December 2026)

Main 25691b4a5 holds track TS6C. It is merged into this branch after TS6BS14 and before TS6BS14a (ORCHESTRATOR_NOTES.md, "After TS6BS14"). Compared by reading and with `git merge-tree`; no test, server or database was run.

**The two waiting briefs are steps.** autobuild/steps/TS6B-dispatch-only-workers.md is TS6BS14c, TS6B-dispatch-keys.md is TS6BS14d, between TS6BS14b and TS6BS15 (which now depends on TS6BS14d); build `opus` high, review `fable` high as the briefs say, so `fable` is in `plan.models`; at 70 % of the week's Fable usage the reviews are `opus` high with a line in FABLE_OWED.md. "Leave it to a repair track" (the ready line for TS6B-F12) is out: the id was never written into FINDINGS.md and is free.

**Their claims against main as merged** (they were written from 8cbf1905f). The product files they name (queue.ts, registry.ts, seal.ts, migration 3023, worker.ts, lane.ts, drain.ts, facts.ts, both cron routes, alert-rules.ts, health.ts, gate.ts, procedures/jobs.ts) did not change between the two commits, so the line numbers and the names hold in main. What did change the briefs:

| What | Where |
| --- | --- |
| the overwritten note `jobs.serves:<kind>` is already main's finding TS6C-L2-4 | TS6BS14c asks for no line |
| 220's documents say "do not store this one yet" and that readiness wakes a sleeping database | an added line beside each: TS6BS14d, TS6BS14c |
| TS6BS14 asks each database on its own (F8, `askEach`, `notReached`) | TS6BS14c keeps it; a database behind on migrations is one that could not be asked |
| TS6BS14's gate opens every stored credential with the old ring, `dispatch` too | TS6BS14d gives it the new ring; without it such a database does not come into service |
| registry-rows.slow.test.ts pins `no_dispatch_url` | named in TS6BS14c, in the gates of both |
| tools/db/regions-target.mjs stores no `dispatch` credential, it sets the variable | out of TS6BS14d |

**Chain F's own repair.** C12, C17, C19 and C21 are built on main in `claude/chain-f-repairs-18` (not at GitHub yet when this was written). TS6BS14a builds none of them and names that repair in their lines; C18 and C22 stay plain lines. Both change migrate.ts, online.ts, archive-drop.ts and ci.yml: TS6BS14a changes the lines of its findings only, and the notes say what the join has to keep.

**F29 (C23)** is settled by the merge or its repair, at the latest in TS6BS14b, which looks first. TS6BS14d takes the exception out again.

**The checks.** `findings` asks the four lines of chain F for the name of that repair. For F29 and C23 a case counts that was written since before the merge of 25691b4a5 and that main does not have; every other finding is still held to the commit its step began at. The merge reviews the security review must name are those that were there when it was last written: a later merge has its own review, and one that is written again, on Fable, has to name that one too. TS6BS16's paragraph "Put no tenant on a database that only the registry knows" no longer waits for TS6C but for the workers, the ring and the copy.

**Not settled here.** TS6BS14c is a long brief at the limit of one step; when its builder runs out of room, sections 1 to 3 come first and section 4 (the notes of readiness) is the part that can stand alone.

### Eighth round: the prepared merge of main (25 December 2026)

Read: autobuild/reports/TS6BmergeMain25691.md and the code at 759e126ee. No test was run, there or here.

- **Decided: the second way is closed too.** TS6BS14b makes `pnpm db:databases set-credential --role dispatch` refuse a server that is not a loopback one, red test first in tools/db/databases.test.ts; `findings` asks for its line. `reseal` gets no refusal: `resealCredentials` only seals rows that are there. TS6BS14d takes this refusal and the exception of `db:create` out together.
- **`worker_down`.** An active database without a usable `dispatch` access raises it, critical. `db:create` ends `active`, so the alert can come before anybody could set the variable: its line, TS6BS14d's and the runbook (TS6BS16) say to set `DISPATCH_TENANT_DATABASE_URL_<ID>`, or store the credential, before the database is opened to tenants, and that the alert is expected until then.
- **The acceptance run.** `registry` (36 s) and `regions-guard` (83 s) are measured first in TS6BS15; `suites` asks for a pass of `registry` and for a limit of at least 1.5 times the reading of both. The core sum has 4 s of room.
- **The join with TS6BS14**, with the tests its migrations 3012 and 3013 break and `OPENING_WAITS_FOR`, stands in ORCHESTRATOR_NOTES.md. The report numbers no points across its parts, so all its open points were taken in.
- **Line numbers** in TS6BS14c are those of 759e126ee; TS6BS14a, TS6BS14b and TS6BS14d cite none. What the merge changed in meaning: the workers' note is one per region now, so the staff process has to read that of the database's region (TS6BS14c), and `no_dispatch_url` is gone.
- **The check `docs`** read the lines of other tracks from the heads merged on the first-parent line. A merge prepared on a branch of this track would have made its own lines count as foreign ones: such a head is left out, and the merges inside it are read.
