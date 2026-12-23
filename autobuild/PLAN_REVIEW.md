# Plan review of track TS10B (22 December 2026)

Round one: three read-only critics (architecture; step design; model, effort and cost) read the plan of 30
steps. Each finding was checked against the code and then applied or rejected. The plan now has 36 steps with new
numbers; the numbers below are the numbers of today, also in the older rounds. `S08` means `TS10BS08`. `S06`
is `TS10BS06a` in the plan since round four.

## The hold after TS10BS07

The seven early steps need nothing of TS10A and TS10S; `S08` needs both in `main`. `S08` depends on no step and M1
has no integrate step, so the gate that closes `S07` would issue `S08` in the same output. Therefore:

1. When the **review** of `S07` has been started and before its gate is run (also before a second try's gate):

       node autobuild/ab.mjs pause "waits for TS10A and TS10S in main; then autobuild/PLAN_REVIEW.md, The hold after TS10BS07"

   `pause` works while an agent is out. The gate does not look at it: it judges and closes `S07`, and then answers
   `paused` with no step issued. If the review fails, the output is `paused` too: `resume`, `next`, let the agent repair, and `pause` again
   before the next gate.
2. When the chain session says that **both** tracks are in `main`: no agent runs and `ab.mjs status` shows no current step. Then
   `git fetch origin main && git merge --no-edit origin/main`, `pnpm install`, and the rules of `autobuild/CHAIN.md` for merges of
   `main`. In `docs/DECISIONS.md` both sides are kept.
3. `node autobuild/ab.mjs validate`; if `RULES.md`, `ORCHESTRATOR.md` or `ab.mjs` came changed with the merge, read them again. The merge is done while
   nothing is issued because the guard counts a change of those files during a step as tampering.
4. `node autobuild/ab.mjs resume`, then `next`: it issues `S08`. `S08` is an integrate step: after its gate nothing is issued, and its report has `Plan changes
   needed:`. Correct the briefs and `plan.json`, `validate`, `replan`; without changes only `next`.

If `S08` was issued by accident before the merge: **never `block` it**. `block` marks every later step `skipped`, and no command takes that back. Let the agent end
(it changes nothing and reports `BLOCKED`), then the run is in rescue: merge `main` as in 2, and `node autobuild/ab.mjs retry "TS10A and TS10S are now in main"`.
If the agent has not started yet: `pause`, merge, `resume`, `next` (the same step is printed again; an attempt may be lost to the guard).

## Fable

**The rule.** Section 13 of `autobuild/COORDINATION.md` (22 December 2026; it wins over "no Fable" in `CHAIN.md` and `CHAIN_C.md`, difference 4): Fable is
required for, and only for, the independent review before the merge of a change to tenant isolation, sign-in or permissions (and three cases this track does
not have). Everything else runs on Opus at high, and that is final. In this track that is three reviews, each a step of its own over a list of files: `S19` (where records are read and
written: prologue, cache, trigger, store, and what the restore functions may write), `S33` (the engine that copies and switches) and `S34` (phase as the migrator, fields, cleaning, way back, jobs, export and restore). Alerts and
end-to-end tests are in none of them.

**Why they are steps and why `plan.json` says `opus` for them.** `ab.mjs` moves a third build attempt one tier up, and a fourth attempt, `retry` and a third review try to the strongest model
in `plan.models`. The only way to stop that is `plan.models` itself. With `fable` in it, any build that fails twice would run on Fable, against section 13. So `plan.models` is
`haiku, sonnet, opus`, and `fable` is in it only while one of the three steps runs. A `review` inside another step could not be switched that way, because `replan` refuses while a step is under way.

**What the orchestrator does.** `S18` and `S32` are integrate steps, so nothing is issued after them. At that stop, before `next`:

1. Read the week's Fable usage from the session's own rate-limit events (the coordinator's runbook says how).
2. **Under 70 %, or no reading:** in `autobuild/plan.json` add `"fable"` to `models` and set `"model": "fable"` for `S19` (after `S18`), or for `S33` and `S34` (after `S32`); effort stays `high`. `validate`, `replan`. It issues the step on Fable.
3. **At 70 % or more, or Fable cannot be used:** change nothing (the step stays `opus` at `high`), and add a line to `autobuild/FABLE_OWED.md` before the step's gate: `TS10B`, the step, "independent isolation review, done on Opus at high", the files of its brief, the commits. It is done again on Fable after the reset; the merge does not wait.
4. `S19` and `S34` are integrate steps too: at the stop after each, take `"fable"` out of `models`, set the steps' `model` back to `"opus"` (`validate` refuses a model that is not in the list, also for a finished step), `replan`. The review reports say which model did the work.

If usage passes 70 % while `S33` runs, `pause` before its gate, set `S34` to `opus`, `replan`, write its line, `resume`. If a Fable agent ends on a usage limit, start the same printed agent on `opus` at `high` and write the line. The gate of each of the three
steps fails when `plan.json` does not say `fable` for it and `FABLE_OWED.md` has no line for it, so neither can be forgotten.

**After `S34` no product code changes.** The gate of `S35` fails when a commit after `S34` touched `packages/*/src`, the migrations, `apps`, `templates` or `tools/db` (merges of `main` do not count). A repair found by the acceptance run becomes a step added by `replan` between `S34` and `S35` with, when it touches tenant
isolation, a review of that difference alone under the rule above; `S35`'s check then names that step. A merge of `main` with a conflict in product code after `S34` is reviewed the same way.

## kpi:typemove outside the acceptance list

`pnpm kpi:typemove` moves 2,000,000 records. KTM2 may take 30 minutes and still pass; with the K3 query set (about 10 minutes) and putting the data set back it needs far more than fits at 1.5 times its time: lowering every suite to 1.5 times its measured time frees about 2,200 s under the core cap (12,600 s) and 2,900 s under the second (16,200 s). The caps do not move, and `extras: true` breaks
`tools/accept/test/accept.test.ts`, which allows S093 to S099 only. So the command stays out of `tools/accept/suites.json`, as `kpi:feed` and `kpi:limits` do. Nothing is lost: `S35` runs `pnpm kpi:typemove --gate` itself on the finished code, and its gate asks for KTM1, KTM2 and KTM3 with `pass` in `autobuild/kpi.json` **and** a row of `S35` for each in `docs/KPI_LOG.md`. The targets are
unchanged and no test is touched. The full revert (KTM6, no target) is measured once, in `S31`, because it empties the shared index of the K3 type. `S31` writes the line into `docs/DECISIONS.md`.

## Findings: architecture

| # | Finding | Applied |
| --- | --- | --- |
| 1 | `db:storage revert` during a move loses saves | S25: `revertTenantRecords` refuses under its lock (new test file in `packages/db/test`); S20: `changeMove` refuses a tenant that is not `split`; S25: `revertType` too. Tests on both sides |
| 2 | a field `added` or `filling` when the type is moved back loses its values | S12: every column row goes to `live`, in two updates, before `created`; S20: the copy refuses a column that is not live; S23: the backfill touches only rows whose `extra` has the key; S25: the title asked for |
| 3 | a missed report is never sent again | S26: every open placement is reported at every run (every ten minutes), a settled one for seven days. No "report owed" mark: writing it would raise `rev` and empty the caches. Four cases in one test |
| 4 | the window never opens in drain mode | S02: `JobContext.remainingMs()` (`packages/jobs/src` in its Owns); S03: 6 s window, 2 s fence, 9.5 s room; S22: `not_ready` without a failed window; S27: test with `drainOnce` and 12 s |
| 5 | `hasWork` misses work and has work without end | S03: `hasWork` as a pure function with emptying, strip and a daily retry of a value that does not fit; S23, S24, S27: tests through the job |
| 6 | a request cancelled before it has a placement | S03: `flagDecision` looks at the cancel first, before `split`; S26 writes the withdrawn row; tests in both |
| 7 | errors of the phase raise no alert and are wiped | S11: the phase writes its error to the placement and clears it; S28: the rule fires on the codes in any state; tests for `planned` and `moved` |
| 8 | `url` without an index breaks a working list | new S13: the index of a text column holds the first 200 characters, as the shared index does; S15 looks up by it; the test asked for |
| 9 | no review may run on Fable | **Rejected** (settled by the coordinator): section 13 of `COORDINATION.md` wins. The point that `plan.models` lets retries reach Fable holds and is applied ("Fable") |
| 10 | the safe line does not hold for the migrator | S09: the trigger takes the shared lock for the migrator, refuses it in `switching`, lets it delete or restore only in `moved`; S10: its writes always have the guard on; test with a write held open |
| 11 | the switch-off for all does not work before the first table | S12: the phase checks the cap before it creates; S03: an existing table passes the cap; S26, S29, S36: cap 1, automatic switch off, workflow of the generated migrations off. No value 0: it would need a platform migration and a change of TS10S's contract |
| 12 | the restore guard could be read as loosened | S28: the whole-row guard stays for a type that is `switching`, `moved` or `reverting` on either side, with both tests; the others: round two, 4; S36: the limit in the runbook |
| 13 | the window grows with the type | S21: counts range by range outside the window, not older than ten minutes; S22: the window reads noted ids only, with a test. Better than measuring a size limit: there is none |
| 14 | a bulk write before the window fails the move | S22: the noted ids are counted behind the fence; over 5,000 is `not_ready`; the test asked for |

## Findings: step design

| # | Finding | Applied |
| --- | --- | --- |
| 1 | the run is not held before the merge step | "The hold after TS10BS07" |
| 2 | `commitFenced` cannot replace `commitRetrying` | S01: `commitRetrying` without a lock, `commitFenced` on it, `grantedAt` |
| 3 | a clean review of the rehearsal cannot pass its gate | the review-line check is gone from every gate; `K4_STEP` is set in S32 |
| 4 | KTM5 has a false baseline and no check | S32: `pnpm perf:save-cost`, the old and the new code each on a fresh database, KTM5 in `kpi.json`, `pass` asked for in S32 and S35 |
| 5 | `kpi:typemove` does not fit the caps | "kpi:typemove outside the acceptance list" |
| 6 | the revert cannot report or connect | S11: `mirrorAsMigrator`; S25: the process environment is set first, test with the migrator's URLs alone |
| 7 | the merge step is too weak | S08: Opus at high, names generated from the later briefs, tests on the merged tree |
| 8 | nothing proves the statements were recorded before the refactor | S05 records, S06 refactors with the recording protected |
| 9 | briefs do not say how the store reaches `moved` | in every brief that tests on `moved`; S14 makes the support file |
| 10 | the Fable fallback stands where nobody reads it | "Fable" |
| 11 | mirror and preparing again are two steps | S11 and S12 |
| 12 | "Do not change" is not enforced | `protect` in S01, S09 to S13, S25 |
| 13 | the gate of the mover proves less than its brief | S27: both checks added |
| 14 | `SPEC.md` describes the old plan | `SPEC.md` corrected |
| 15 | harness and suites are two jobs | S17 and S18 |

## Findings: model, effort and cost

| # | Finding | Applied |
| --- | --- | --- |
| 1, 3 | `kpi:typemove`: caps, `extras` | as above; the revert out of the repeated run (S31, `--revert`) |
| 2 | refilling the index takes hours | S31: the writer touches only its own records, the data set is put back as the migrator; after the one revert a set-based refill |
| 4 | isolation code may change after the last Fable review | the measurements (S31, S32) stand before S33 and S34; S35's gate refuses later changes |
| 5 | the copy SQL is in no Fable list | S33 names `move/sql.ts` first |
| 6 | twelve commits for one Fable reviewer | file lists instead; three reviews; alerts and tests left out |
| 7 | the merge step on Sonnet | S08, as step finding 7; it reads only what is missing or changed |
| 8 | the refactor is dearer than the table | S06: Sonnet at medium, signatures written down, Opus review |
| 9 | the refusal step is thin | S16: a test over the source finds a write without `refuseWhileMoving` |
| 10 | long suites repeated | `test:moved` out of S22 and S29; S31's gate checks the reading by a hash of the code; no `test:a11y` in S35. `test:moved` stays in S18, S19, S23, S30 and S34, after changes of the store or a review |
| 11 | full verify by reviewers | the reviewer runs the step's tests and the three `--only` commands |
| 12 | join the alerts; dissolve the room step | alerts in S28; suites and room in S32; frozen lines in S35. `steps_estimate` 19 in `autobuild/tracks.json` is stale: 36 (the keeper changes it) |
| 13 | `SPEC.md` | as step finding 14 |

In round one the step count went from 30 to 35: six splits (S05/S06, S11/S12/S13, S17/S18 and the three review steps instead of five Fable reviews inside steps), two joins. The three review steps have no builder, no full verify and no second agent.

## Round two

The second critic read the new plan; chain A added the finding TS10A-F3 and the stall of the generated phase. `S09` and `S10` changed places: migration 3302 now comes before the prologue. No step was added then (round three added one).

| # | Finding | Applied |
| --- | --- | --- |
| 1 | `'packages/*/src'` matches no file, so three gates were empty | `':(glob)packages/*/src/**'` (1,360 files here) and `':(glob)packages/*/test/contract/**'` (49) in S05, S31, S35; `templates` and `tools/db` in the freeze of S35; S31 stops below 1,000 files. Every pathspec of every gate was run here: each finds files, but for 3300 and 3301, which come with the merge |
| 2 | a value cleared between `live` and the end of the strip comes back | S23: a write of a `live` field on a moved type removes its key from `extra` in the same statement, in all five write paths; the strip waits for writers that still see `filling`; S25: the same after a move back |
| 3 | a field added to a type that moved long ago never gets its column | S26: a `moved` type is open when the published configuration has another version than the one kept in `progress`; the title asked for |
| 4 | a type waiting in `ready` blocks every restore of its workspace | S28: placements are compared only when a side is `switching`, `moved` or `reverting`; else the live row stays and the trigger notes what the swap changes; tests in `copying` and `ready`, each followed by a whole move. The swap checks the strict rows again |
| 5 | the order inside `ready` contradicts itself | S27: one rule of four points. **Not taken: a mark for "too many notes"**: the first point counts them anew at every run without a lock, so a mark would only repeat it. The wait is logged with its reason, and after an hour it is `last_error` `window_waiting` and an alert (S28) |
| 6 | KTM5 compares a fresh database with a used one | S32: two copies of the code, two fresh databases made by SQL, both removed at the end |
| 7 | the recording is never run in the legacy layout | S05: in its gate; each case sets its own layout; `computed-kpi.test.ts` named as the way to record |
| 8 | two `onError` handlers are missing, and `reportable` reports a 503 | S02: both files, a test route in each, the exception by code, a test that another 503 is still reported |
| 9 | a schedule of 600 s is too much at 5,000 workspaces | S26: 3,600 s as in the design; `records.counts`, which runs every ten minutes anyway, calls the watch only for a workspace with a placement or a type of 25,000 records. The watch no longer listens to `record_counts.refreshed`. A request for a type below 25,000 records, which is refused anyway, is answered within the hour |
| 10 | `rev` and `updated_at` move although nothing changed | S11, S12, S20 (`changeMove`), S26: nothing is written that is not different; titles in S11, S12 and S26 |
| TS10A-F3 | `erp_admin` can set a placement to any state through `restore_swap` | Q33.67, S09. The way was changed in round three: S09 no longer re-creates `restore_swap`, it gives the three tables of the placements the treatment `leave` in the rule S07 makes. The test is written first and its failure quoted; S09's review is the independent one, before S10 and S14; S19 has it on its list. One case of TS10A in `swap.test.ts` asserts the hole itself and is turned round, with a DECISIONS line. S28 builds on it: the live placement stays |
| Phase stall | one tenant's open transaction stalls the phase for all | Q33.68: S11, S12 and S13 build on the repair of TS10AS17 and keep its test green; S08 writes its file and limits into them. New waits: the mirror lock (S11, "a transaction one tenant leaves open holds up no other tenant in the phase") and DDL on a kept table (S12, "a tenant that holds its kept table open delays only its own preparation") |

A consequence of 4 and TS10A-F3: a restore can bring back an older configuration while the placement stays. S20 therefore takes the columns of the copy from the column rows and not from the configuration, with a test.

## Round three (23 December 2026, while S01 was being built)

Chain A confirmed that the restore functions also let `erp_admin` write `tenant.storage_state`, which 0250 takes away from it, and asked for a rule in one place instead of one more name. New step `S07`, early; the later steps moved up by one; the brief of `S01` is unchanged to the byte.

- **Early: yes.** The functions, `storage_state`, the manifest and TRST1's tests are all on `main`; nothing of TS10A or TS10S is needed. `S07` has its own migration.
- **The numbers are 3811 and 3812, not 3302 and 3303.** A fresh database applies files in the order of their numbers. A 33xx file that re-creates a function of 3810 runs before 3810, whose `create function` then fails. **This was a mistake of round two**: `S09` would have done exactly that in 3302. 3811 and 3812 are in the block of part 38 (TRST1, closed) and free on every remote branch (162 looked at). 3302 keeps the trigger and the column rule.
- **What the rule says** (`tenant_fn.rule_of_restore`, one small function both big ones ask; 96 tables on `main`, read from the grants of all migrations):

| Treatment | Tables |
| --- | --- |
| refused with `invalid_table`, as before | `audit_log`, `audit_*`, `outbox`, `outbox_*`, `jobs_done`, `staff_access`, `restore_stage` |
| refused, new: `erp_admin` has no `INSERT` or no `DELETE`, and no restore needs it | `signin_policy`, `design_settings`, `device_settings`, `offline_settings`, `offline_working_sets`, `offline_devices`, `change_log`, `change_feed_epoch`, `records_copy_dirty` |
| left alone and compared | `storage_state` |
| left alone (3812, S09) | `record_type_placements`, `record_type_columns`, `record_type_move_dirty` |
| replaced although `erp_admin` lacks a right: the manifest says `restore` | `config_versions`, `config_object_revs`, `record_versions`, `record_index`, `record_index_fields`, `record_index_v2`, `activity`, `file_objects`, `print_outputs`, `legal_entities` |
| replaced or merged as before | every other table (`erp_admin` has the rights itself) |

- **Not taken as asked: refusing `storage_state`.** It is of kind `guard`, and the engine stages every `guard` table for every tenant; a refusal would end every restore, today's and those of an older server during a rollout. It is left alone, and the swap is refused with `changed_since:storage_state` when the staged rows are not the live ones. That comparison is needed: until now `swap.ts` noticed a layout that changed after the check phase only because the swap put the old row back.
- **The rule alone does not close TS10A-F3**: `erp_admin` holds all rights on the placement tables, and only the triggers of 3301 narrow them. So S09 names them, in 3812, which re-creates the small function alone; 3811 already knows the treatment `leave`. 3811 does not name them itself: an early step may not name what is only on another branch, and the failing test needs the tables.
- **TRST1's tests** stay green, but two of their lists change ("every table but the seven names", in `functions.test.ts` and in the isolation file `tenant-restore.test.ts`): they assert the hole. The refused tables move to the cases that expect `invalid_table`; no other expectation changes.
- **Reviews**: S07's own (independent, Opus at high, says whether the hole is closed) and isolation review 1 (S19: 3810, 3811, 3812, `errors.ts`, both test files; the question names both findings).
- **The clause** in `tenancy.md` §2.5 comes with S09, because TS10A changes that file too and nothing reaches `main` in between.

## Round four (23 December 2026, the gate of TS10BS06)

The test check of the gates counted every test that did not pass as a failure, also the ones `main` itself skips. TS10BS06 had 3,817 passed, 0 failed and 4 skipped tests, and no builder could have passed it.

**Tests main skips.** Every gate from `TS10BS06a` on now calls `autobuild/steps/ts10b-tests.mjs`. It accepts exactly the skips of `KNOWN_SKIPS`, each by file and full name, in the folders the gate runs, and nothing else:

| File | Tests | Why skipped on `main` | Gates |
| --- | --- | --- | --- |
| `packages/records/test/org-unit-field/writes.test.ts` | 1 | runs for table storage only | `S06a`, `S15`, `S18`, `S19` |
| `packages/records/test/totals-then-by.kpi.test.ts` | 1 | needs `KB1_RUN` | the same |
| `packages/records/test/totals/sql-text.test.ts` | 2 | need `TOTALS_AT_PLAN=1` | the same |
| `packages/jobs/test/schedules.test.ts` | 1 | needs `pnpm test:split` | `S08` |
| `packages/jobs/test/split.test.ts` | 2 | need `pnpm test:split` | `S08` |

- How the list was found: every `skip`, `todo`, `skipIf` and `runIf` in the tests of `packages` and `tools`, and the report of the full `pnpm verify` of 23 December 2026 (59,306 passed, 48 skipped). The other 41 are in live tests, KPI files and `packages/server-admin/test/jobs.test.ts`, which no gate runs. The branches of TS10A and TS10S add none.
- The environments of the gates: `ERP_CONTRACT=1` changes nothing (`tools/contract-pending.json` is empty); `ERP_SLOW_TESTS=1` runs one new file. `packages/db/test/records-revert.test.ts` skips one test in the legacy layout only, and no such gate runs it there. `pnpm test:legacy`, `pnpm test:moved` and the acceptance run judge by exit code or by failed tests, so skips never stopped them.
- A new skip, a known test that is gone, any other test that did not pass, a missing or skipped title of the step, and too few **passed** tests fail.
- **Protection.** `ab.mjs` guards the plan and the `*.md` briefs, not a script. So each gate first compares the script's SHA-256 with the one in its own command in `plan.json`, which is guarded for builder and reviewer; and the script is in `protect` of each step, which puts it back after a build. It is in `autobuild/steps/` because `replan` in a rescue puts away everything of the working tree but the plan, the steps, the reports, `docs/DECISIONS.md` and `docs/HUMAN_TODO.md`.
- **When the list must change** (a merge of `main` brings a new skip; `S08` looks for it), at a stop with no step current: change `KNOWN_SKIPS`, then

      old=$(grep -o "[0-9a-f]\{64\}  autobuild/steps/ts10b-tests.mjs" autobuild/plan.json | head -1 | cut -c1-64)
      new=$(sha256sum autobuild/steps/ts10b-tests.mjs | cut -c1-64)
      sed -i "s/$old/$new/g" autobuild/plan.json && node autobuild/ab.mjs validate && node autobuild/ab.mjs replan

**The rescue of TS10BS06.** Its replacement has a new id, `TS10BS06a`: a replacement with the same id could never be corrected again, while a new step made by a rescue may be corrected once by `pause`, edit, `replan`, `resume`. In both cases a second exhausted ladder blocks it and skips every later step that depends on it, so correct before that. What the orchestrator runs, with no agent and no gate running and `TS10BS06` in rescue (`<draft>` is the folder of the draft):

1. `node autobuild/ab.mjs pause "the plan of TS10BS06 is corrected"`: else `replan` would issue the next step at once.
2. Copy `<draft>/plan.json` to `autobuild/plan.json` and all of `<draft>/steps/` into `autobuild/steps/`; remove `autobuild/steps/TS10BS06.md`. Not `PLAN_REVIEW.md` yet: this `replan` would put it away with the builder's work.
3. `node autobuild/ab.mjs validate`, then `node autobuild/ab.mjs replan`. It saves the builder's work as `autobuild/failed/TS10BS06.patch` (and as a stash), takes it out of the tree and commits. The report of TS10BS06 and its line in `docs/DECISIONS.md` stay and are committed.
4. Check that `autobuild/failed/TS10BS06.patch` exists and `git apply --check` accepts it.
5. Copy `<draft>/PLAN_REVIEW.md` to `autobuild/PLAN_REVIEW.md` and run `replan` once more: with no step current it only commits.
6. `node autobuild/ab.mjs resume`, then `next`: it issues `TS10BS06a`.

**The hold after TS10BS07 is unchanged**: `S07` follows `TS10BS06a`, and `pause` is given while the review of `S07` runs.

## Warnings `ab.mjs validate` still gives

- "the last step should be kind accept": the documents (S36) come last, because they quote the readings of the acceptance run (S35); S36 changes no code and its gate proves it.
- "milestone M1 has 7 steps but no integrate step": the early steps meet each other and the merged code in S08, which runs their tests together; the stop before it is the hold above.

## Notes for the correction round at the merge check

- From the review of TS10BS01: `maxWaitMs` of `commitFenced` does not bound the prologue of an app role. A fenced
  change of an app role that meets a long holder first waits for the shared lock, within its statement timeout or
  deadline, and then ends with 57014 or `TransactionTimeoutError` instead of `FenceNotGrantedError`, or commits later than
  `maxWaitMs`. The briefs of the copy, the window and the mover must handle this (6 s + 2 s fence in the 12 s route).
- For `autobuild/FINDINGS.md` at closing (TS10B-F1): `packages/db/test/records-split-plan.test.ts`, "the catch-up copy looks up
  its ids in both tables", failed once in a full `pnpm verify` (Bitmap Heap Scan instead of an index scan) and passed alone 3 of
  3 times; cause not proven (`reports/TS10BS01.md`).
