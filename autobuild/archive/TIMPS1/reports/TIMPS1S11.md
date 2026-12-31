STATUS: DONE

# TIMPS1S11: the independent review

Second attempt: the gate refused the first for one thing, a change of the protected file `.dependency-cruiser.cjs` (two doubled lines I had taken out). The file is restored; no other code changed, and the whole run below is that of the first attempt, made with those lines out.

I built and reviewed no earlier step. My list of trials was made first. I then opened one earlier report, `TIMPS1S07.review.md`, while the first trials ran and before I repaired point 12 (it names the trials of S07, so mine on `targetsFor` partly repeat them), and searched the others for notes to this step after the trials.

Verdict: approve. No way was found to read, change or learn the content of a colleague's or another workspace's import. Two faults in rights were repaired, and ten conditions that no test held have a test now.

Findings:

1. **Repaired (point 12). A type a person may update but neither read nor create was offered as a target.** The store answers every update of a record that may not be read as not found (permissions.md 4.3), so every row of such a plan would have failed. `targetsFor` (`packages/server/src/intake/targets.ts`) now takes a type when the person may create it, or may read and update it. The matrix of part 40 holds these roles now, and a pair of roles where one reads and the other updates. Without the repair `part-40.test.ts` and `plan.test.ts` fail.
2. **Repaired (point 2). The audit log told a reader how many records an import wrote, whatever types they may read.** The rows of `intake.run.settle` (`written`, `refused`), `intake.run.clear_ledger` (`writes`) and `intake.project.delete` (`links`) name no type, and `audit.list` and its export gave them whole. The rule of T12GS06b cuts such counts for who does not read every record of every type. Two lines in `COUNTS_OF_ALL` of `packages/server/src/procedures/audit.ts` do it. Test in `packages/server/test/procedures/audit.test.ts`; it fails without either line.
3. **Tests added for conditions that nothing held** (the code was right): the lock of a run (`moveRun`: with both its locks out, a run that ends during a cancel became `done`, and no test failed); a run that ended before its cancel; `runAtWork` for paused and ended runs; progress saved under another project; a project closed while a file is announced; a file dropped while it is scanned; a source whose file is of another kind; a row with a result called `skipped`; orphaned staging whose project is back; files of another kind in the sweep.

Examined:

"Tried" means run; "read" means only read. Trials are listed below.

1. **Tables.** Tried: asked the catalog of the test database. All nine have row security on and forced, the one policy `tenant_isolation` for reading and writing, `tenant_id` first in the primary key and in every index, and rights for `erp_client` and `erp_admin` only (no TRUNCATE). Read: every line of CORRECTIONS.md against migrations 4000 to 4006; all are there.
2. **`ownProject` first.** Tried: its owner condition and that of `listProjects` out; tests fail. Read: every procedure, audit entry, event and feed row; none holds a name or a cell. Finding 2 came from here. Two things remain by design: who may read the audit log sees that a person has a project (ids, action, person), and `too_many_projects` counts the open projects of the workspace, so a member can infer that others have some.
3. **Jobs.** Tried: the kind, the state and the project of a run, the person who left, the billing stage and a cancel, each out; tests fail, `runAtWork`'s state only since this step. Read: a job takes only `runId` from its payload, and reads the owner and their rights anew in every slice.
4. **File kind.** Tried: the kind changed to `attachment`, and the kind out of each query; tests fail. Read: every other reader of `tenant.file_objects`; each asks its own kind or takes only ids it made itself. An exchange after `complete`: the link signs size, type and hash and refuses a file that exists, in S3 and in the local store (read). Quota: tried for both ways in. As read, and as with ordinary uploads, two starts at the same moment both see the use from before.
5. **Staging, `cursor`, `progress`, plan.** Read: `RunView` gives whole numbers and `replaced` only; `no-values.test.ts` looks through every table, queue, log and error report. Tried: `answered` without withholding; it fails.
6. **The mark.** Tried: type, record, state, version, `setsOff` and the line in `workflows-trigger.ts`, each out; tests fail. Read: nothing in `src` inserts into `intake_writes` yet (TIMPS will), and no procedure read here answers a command id of the ledger.
7. **`settleRun`.** Tried: every guard, both locks together, and the sweep's early take; tests fail. The suite also runs it twice, at once, late and with the command log emptied.
8. **Targets and plan.** Tried: hidden, locked, numbered, unread and unreachable types, `plan.save` with errors, `intake.ai`, `useAi`, and `ai.sends` ignored; tests fail. Read: `off` asks nobody, and the levels go through `mayLeave` alone.
9. **Restore.** Tried: each of its statements, the entry in `REPLAY_REQUIRED` and the import in the engine; tests fail. A paused run taken up again and the lock and `run_active` of `startIntakeRun` (two starts at once): tests fail. Read: every way in passes the engine.
10. **Frozen.** Tried: `git diff` is empty (below). This step changed no line of `packages/intake*` or of the other files the brief forbids.
11. **Trials.** Listed below.
12. **Update without reading.** Finding 1.
13. **`plan_settled` and `answered`.** Tried: a turn that changes something settled, one that puts nothing back, and a new proposal that keeps the list; tests fail. Read: no procedure answers the list, and only `savePlan` writes it, under the owner's lock. `answered` holds back every text that is not an answer. One path lies outside it: an answer that breaks its own contract is refused by oRPC after the handler, as an error whose `cause` may hold the answer. The reporter sends name, message and stack only, never `cause` (read, not tried).

Trials (point 11):

161 runs; in 138 a test failed, in 23 none did (some of these were run again with a new test). In a copy of the repository; each file was put back after its trial. `a / b` are separate trials. At least one test failed in each, unless the second list names it.

- Owner: `ownProject` / `listProjects` / removing projects left out of the list / project of a run / of a source / of the next source / of a table / under the lock of an ended upload.
- Runs: `run_active` in `startIntakeRun`, `updateProject`, `removeProject`, `removeSource`, `refusePlanChange` / lock of `startIntakeRun` / `run_ended` / a cancel wins / active states of `saveState` and `touchStaging` / kind in `runAtWork` / paused run taken up / project limit / its lock.
- `version`: `refusePlanChange` / open project / again under the lock in `savePlan`, `saveToAsk` / the other list in both / `startPropose`.
- `clean`: pending / failed / infected / dropped file / project and state of the source / a slice that was cut off.
- File kind and uploads: kind as attachment / `dropSourceFile` / `removeSourceBytes` / its hour / 20 sources / quota twice / size / hash / hash without the store's help / open upload only / open project / project being removed.
- Mark: type and record / type alone / record of an undo / state / version / `setsOff` / the trigger's line.
- `settleRun`: import at work / active run / cancelled import waits / settled rows / handed over again / link of another record / later write / next version only / staged key / table ready / `writtenBy` record, type, removal / both locks.
- Jobs and errors: person who left / billing stage / cancel / preview / `answered`.
- Sweep: 1 hour / 8 days / asked the day before / import at work / paused 30 days / minutes after an import / billing stage / upload 1 day / open uploads only / orphan 1 hour / bytes 1 hour / their kind / staging 30 days / asked again under the lock / no active run / stale only / ledger 30 days / undo at work / 30 days after the undo / unsettled rows / removed project keeps its ledger / only a removed one goes.
- Restore: runs / preview and list / list / sources / objects / hook asked for / engine registers it.
- Targets, plan, staging: hidden (twice) / may not import / locked / numbered / unread type / reference to an unread type / to no target / errors refuse / `intake.ai` / `useAi` / setting / state first / plan with an error / settled three times / rows / bytes / only `staging`.
- Repairs: point 12 against the matrix and against `plan.test.ts` / each audit line.

**No test failed at first:**

- Has a test now, and the trial fails with it: `insertSource` open project; `saveState` project; `cancelRun` ended meanwhile; `runAtWork` state; `scanSource` kind; `scanSource` only from `scanning`; `settleRun` skipped; sweep orphans with a project; sweep orphan file kind; `moveRun` both locks.
- Held by a second guard, so left: `startCollect` owner and `cancelRun` owner (the same question is asked twice, and an owner never changes); `startCollect` `run_active` (`startIntakeRun` asks too); each lock of `moveRun` and of `settleRun` alone (both out fails); the first read of paused, staging and ledger ages (asked again in the change); `settleEnded` for active runs (`settleRun` asks); the ledger of an active run (it has no `finished_at`); a turn's second look after the model (`savePlan` asks under the lock).

I repeated, with other changes, the two answers I trusted least: the lock of a run, and the file kind in the scan and the sweep. Both turned out to be held by no test.

Changes in `intake-cases`:

None. No case was added, changed, renamed or removed.

Done when:

- `pnpm test packages/server/test/intake packages/server/test/isolation/intake.test.ts`: exit 0, 62 files, 2496 tests passed, 152 s. Before my changes: 2487.
- `node autobuild/steps/timps1-gate.mjs cases 1 3 8 9 10 11 15 16`: `timps1-gate cases: ok`, exit 0.
- `node autobuild/steps/timps1-gate.mjs owed`: `timps1-gate owed: ok`, exit 0. Nine rows added at the end of the table.
- `git fetch origin main`, then `git diff --stat origin/main...HEAD -- docs/contracts ':(glob)packages/*/test/contract/**'`: prints nothing.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0.
- Every finding is repaired with a test, or explained above.

K1: 0 leaks, 4006 cases, 0 failed; tenant tables 139 of 139, procedures 321 of 321, jobs 72 of 72. `pnpm kpi:k1 --gate` exit 0 in 319.7 s, over the 240 s its suite may take.
K2: 100%, 23981 of 23981 matrix cases, 0 failed. `pnpm kpi:k2 --gate` exit 0 in 103 s.

Verify: exit 0 in 3164 s
Added to verify: 0.0 s

The whole `pnpm verify` ran once, alone, after the last change of code (only `.dependency-cruiser.cjs` was put back since; `--only check` ran again after that): 2388 files and 97621 tests passed, 34 files and 63 tests skipped, none failed. `packages/intake/test/plan-size.test.ts` passed too. The gate's 0.0 s does not show the tests I added to files that existed already (nine in the intake suites).

Deviations:
- `packages/server/src/procedures/audit.ts` and its test are not files this track had changed. The two lines are the place where every module registers its counts, so I took them as wiring; the leak was in this track's rows.
- `docs/KPI_LOG.md` got two lines, `docs/DECISIONS.md` two.

Skipped: nothing. No live check belongs to this step.

Rule 14: no search was needed, since the step adds no generic code. I noticed nothing the track built that existed already; I did not search packages for each of its files.

For the chain session:
- K1 took 319.7 s against the 240 s limit of its suite. The limit is untouched and no case was dropped.
- `mayImport` in `procedures/csv-import.ts` has the gap of finding 1: a CSV import in `upsert` is offered to a person who may update a type but neither read nor create it. Not changed, since the brief forbids that file.
- The error of an answer that breaks its contract (point 13) carries the answer in `cause` for every procedure. A reporter that one day sends `cause` would send it too.
- `T('intake')` and `T('site')` stand twice in the list of `packages/server` in `.dependency-cruiser.cjs`. It allows nothing more; the coordinator takes them out.
- The branch is behind `main` (337 commits when I fetched), so these results are of the branch as it stands.
