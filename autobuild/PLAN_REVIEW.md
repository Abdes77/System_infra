# Plan review of track TS10B (22 December 2026)

Round one: three read-only critics (architecture; step design; model, effort and cost) read the plan of 30
steps. Each finding was checked against the code and then applied or rejected. The plan now has 44 steps. The numbers of
round four stay; a step put in later has the number before it and an "a". `S08` means `TS10BS08`; `S06` is
`TS10BS06a` and `S07` is `TS10BS07a` since their rescues. Order after `S07`: `S08`, `S09`, `S09a`, `S10` to `S12`, `S12a`, `S13`, `S13a`, `S14` to `S16`, `S16b` (was `S16a`), `S17` to `S25`, **`S28`**, **`S28b`**, `S26`, `S27`, `S28a`, `S29` to `S32`, `S32a`, `S33`, `S33a`, `S34` to `S36`.

## The hold after TS10BS07a

The early steps need nothing of TS10A and TS10S; `S08` needs TS10A merged into this branch (it waits in the merge lane; by the
chain's rule that counts as met), **not** TS10S. `S08` hangs on no early step and M1 has no integrate step, so the gate that
closes `S07a` would issue `S08` in the same output. Therefore:

1. When the **review** of `S07a` has been started and before its gate is run (also before a second try's gate):

       node autobuild/ab.mjs pause "TS10A is merged into this branch now: autobuild/PLAN_REVIEW.md, The hold after TS10BS07a"

   `pause` works while an agent is out. The gate does not look at it: it judges and closes `S07a`, and then answers
   `paused` with no step issued. If the review fails, the output is `paused` too: `resume`, `next`, let the agent repair, and `pause` again
   before the next gate.
2. No agent runs and `ab.mjs status` shows no current step. Merge the finished TS10A (or `main`, when TS10A is in it by then):

       git fetch origin claude/final-build-ts10a && git merge --no-ff --no-edit FETCH_HEAD

   Tried on 23 December 2026 with `f491564bc`: five files conflict, none of them code. In the three documents both sides stay; in the two lists of
   readings the side of TS10A is the newer one in every conflict:

       sed -i '/^<<<<<<< /d;/^=======$/d;/^>>>>>>> /d' autobuild/FINDINGS.md docs/KPI_LOG.md
       sed -i '/^<<<<<<< /d;s/^=======$//;/^>>>>>>> /d' docs/DECISIONS.md
       sed -i '/^<<<<<<< /,/^=======$/d;/^>>>>>>> /d' autobuild/kpi.json docs/acceptance/suites.json
       git diff --name-only --diff-filter=U
       node -e "for(const f of ['autobuild/kpi.json','docs/acceptance/suites.json'])JSON.parse(require('fs').readFileSync(f,'utf8'))"

   The fourth line must name these five and nothing else; another file is looked at by hand first. `git add` the five, `git commit --no-edit`, `pnpm install`. The rules of
   `autobuild/CHAIN.md` for a merge hold as for a merge of `main`. TS10A's run is archived, so `plan.json` and `state.json` do not meet.
3. `node autobuild/ab.mjs validate`; if `RULES.md`, `ORCHESTRATOR.md` or `ab.mjs` came changed with the merge, read them again. The merge is done while
   nothing is issued because the guard counts a change of those files during a step as tampering.
4. `node autobuild/ab.mjs resume`, then `next`: it issues `S08`. `S08` is an integrate step: after its gate nothing is issued, and its report has `Plan changes
   needed:`. Correct the briefs and `plan.json`, `validate`, `replan`; without changes only `next`.

If a step was issued by accident before its merge: **never `block` it**. `block` marks every later step `skipped`, and no command takes that back. Let the agent end
(it changes nothing and reports `BLOCKED`), then the run is in rescue: merge, and `node autobuild/ab.mjs retry "the merge is done"`.
If the agent has not started yet: `pause`, merge, `resume`, `next` (the same step is printed again; an attempt may be lost to the guard).

## The second hold, after TS10BS33: over

It waited for TS10S. TS10S is in `main` since 25 December 2026 and in this branch since the fourth merge (`bb55015c0`), so nothing waits any
more. `S33` stays an integrate step: read its `Plan changes needed:`, then `next`. What an older line here or in a brief calls "the
second hold" means nothing now. A later merge of `main`: the rules of `autobuild/CHAIN.md`, `rule.test.ts` for a new table a restore must
replace (one more migration after 3815, reviewed), and "Tests main skips" below.

## Fable

**The rule.** Section 13 of `autobuild/COORDINATION.md` and board order 871: Fable is required for, and only for, the independent review before the
merge of a change to tenant isolation, sign-in or permissions (and three cases this track does not have), **one such review per change**. All else
runs on Opus at high, and that is final.

**Decided on 29 December 2026.** The track has three independent reviews, each a step of its own over a list of files, and keeps all three. It makes
two distinct changes to isolation, so two run on Fable:

| Step | Change | Model |
| --- | --- | --- |
| `S19` | where a tenant's records are read and written: prologue, cache, guard trigger, store, what the restore functions may write | Fable, high |
| `S33` | the engine that copies and switches; it runs as the app role inside what `S19` examined, so a mistake there loses data and does not cross a workspace | Opus, high, final |
| `S34` | what runs as the migrator or the admin role over tables named at run time (phase, way back, export, restore, cleaning, jobs), and the last look at the finished whole, with every difference since `S19` and `S33` | Fable, high |

`S33` therefore owes nothing to `autobuild/FABLE_OWED.md`. Its gate asks for Opus or Fable at high and for the line in `docs/DECISIONS.md`.

**Why `plan.json` says `opus` for `S19` and `S34` until they run.** `ab.mjs` knows the tiers `haiku`, `sonnet`, `opus`, `fable` in this order, and a step may name only a tier that is in
`plan.models`. It moves a third build attempt one tier up, and a fourth attempt, `retry` and a third review try to the strongest tier in `plan.models`. With
`fable` in it, any build that fails twice would run on Fable, against section 13. So `plan.models` is `haiku, sonnet, opus`, and `fable` is in it only while one
of the two steps runs.

**What the orchestrator does.** `S18` and `S33a` are integrate steps, so nothing is issued after them. At that stop, before `next`:

1. Read the week's Fable usage from the session's own rate-limit events (the coordinator's runbook says how).
2. **Under 70 %, or no reading:** in `autobuild/plan.json` add `"fable"` to `models` and set `"model": "fable"` for `S19` (after `S18`) or `S34` (after `S33a`); effort stays
   `high`. `validate`, `replan`. It issues the step on Fable.
3. **At 70 % or more, or Fable cannot be used:** change nothing (the step stays `opus` at `high`), and add a line to `autobuild/FABLE_OWED.md` before the step's gate: `TS10B`, the step,
   "independent isolation review, done on Opus at high", the files of its brief, the commits. It is done again on Fable after the reset; the merge does not wait.
4. `S19` and `S34` are integrate steps too: at the stop after each, take `"fable"` out of `models`, set the step's `model` back to `"opus"` (`validate` refuses a model that is not in
   the list, also for a finished step), `replan`. The review reports say which model did the work.

If a Fable agent ends on a usage limit, start the same printed agent on `opus` at `high` and write the line. The gate of each of the two steps fails when `plan.json` does not say
`fable` for it and `FABLE_OWED.md` has no line for it, so neither can be forgotten.

**After `S34` no product code changes.** The gate of `S35` fails when a commit after `S34` touched `packages/*/src`, the migrations, `apps`, `templates` or `tools/db` (merges of `main` do not count). A repair found by the acceptance run becomes a step added by `replan` between `S34` and `S35` with, when it touches tenant
isolation, a review of that difference alone under the rule above; `S35`'s check then names that step. A merge of `main` with a conflict in product code after `S34` is reviewed the same way.

## kpi:typemove outside the acceptance list

`pnpm kpi:typemove` moves 2,000,000 records. KTM2 may take 30 minutes and still pass; with the K3 query set (about 10 minutes) and putting the data set back it needs far more than fits at 1.5 times its time: lowering every suite to 1.5 times its measured time frees about 2,200 s under the core cap (12,600 s) and 2,900 s under the second (16,200 s). The caps do not move, and `extras: true` breaks
`tools/accept/test/accept.test.ts`, which allows S093 to S099 only. So the command stays out of `tools/accept/suites.json`, as `kpi:feed` and `kpi:limits` do. Nothing is lost: `S35` runs `pnpm kpi:typemove --gate` itself on the finished code, and its gate asks for KTM1, KTM2 and KTM3 with `pass` in `autobuild/kpi.json` **and** a row of `S35` for each in `docs/KPI_LOG.md`. The targets are
unchanged and no test is touched. The full revert (KTM6, no target) is measured once, in `S31`, because it empties the shared index of the K3 type. `S31` writes the line into `docs/DECISIONS.md`.

Since 25 December 2026 the list is full for good (board order 764, 3): `test:moved`, `rehearse:typemove` and `perf:save-cost` stand outside it in the same way. See round eleven.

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


## Round five (23 December 2026, before the merge of TS10A)

TS10A is finished and waits in the lane; TS10S is not finished (3 of its 8 steps). The coordinator asked for the plan that goes on with TS10A alone, and for a corrected replacement of TS10BS07. Each point, one line:

1. **Order and holds.** Only the staff's click needs TS10S. New `S33a` (after the second hold) proves the procedures with the jobs; `S26` to `S32` write requests by SQL. `S33` is `integrate` so that the run stops there. The three independent reviews keep their place; `S34` also reads what `S33a` changed in the files of `S19` and `S33`.
2. **Findings of TS10A.** F1 (`print.preview` names hidden field ids) and F4 (empty title of a dropped print page): print track, no file of ours. F2 (the file runner goes on without its lock): the next track that changes the runner; we do not. **F3: `S09a`** (3812), before `S10` and `S14` read a placement. F5 (hidden end field of the calendar block): the calendar's next track. F6 (`cross-cutting.test.ts`, "the preview parameter in production mode", red once): not ours; `S34`, whose gate runs that file, names it as a known flake.
   F3's text beside the briefs: 3811 (`S07a`) alone does not close it, because `erp_admin` holds all rights on the two tables and only triggers narrow them; `S09a` does, with a number after 3810 as F3 asks. The review proposes `invalid_table`; not taken: every restore stages these tables, a refusal would end them all. **The restore of generated tables: `S28`, moved before `S26` and `S27`**, so no job moves a type before a restore covers it.
3. **TS10AS17 as code.** `S11`, `S12` and `S13` name the real functions, limits (5 s a wait, six tries, then the tenant waits for the next run) and tests. Corrected besides: `S10`'s cache key gets `table_created_at` (an app role can repeat a `rev`); `S11` writes no error for a lock timeout; `S12` no second `create` row and no index `ready` that is not there; `S13` owns the case "drops an index that ends invalid", which a 200-character index breaks, and point T1 of TS10A's review;
   `S26` counts tables in the catalog. All names of the briefs exist in `f491564bc`; `S08` confirms.
4. **Notes of the finished steps.** `maxWaitMs` and the prologue: `S20` (`changeFenced`), `S22`, `S27`, a test in each. Half an import sent again: `S16a` ("an import stopped half way names the rows it did not write, ..."). An AI reply's model call during a move: `S16a`. The time in `withdrawn`: `S24`, `S25`, `S26` ("a type moved back is not planned again by its size"). Formula fields saved with their record: `S15` ("a filter on a flagged formula field saved with its record ..."). 400 filled columns: `S20` (`batchFor`), `S21`, `S25`, a test in each.
   The remaining reports ask for nothing more; the flake of `records-split-plan.test.ts` stays a line for `FINDINGS.md` at closing.
5. **Skips and hash.** TS10A brings no new skip into a folder a gate runs, and neither does TS10S so far: `KNOWN_SKIPS` and its hash stay.
6. **An account can stop at any time.** Three steps that held two jobs were split: `S09` (3302) and `S09a` (3812), `S28` and `S28a` (the alerts), the staff procedures out of `S29` into `S33a`. Every step ends with its own commit; what an account loses is at most one step's attempt. The longest are `S31` (the 2,000,000 records) and `S35`; both commands leave a data set the next run can use.
7. **TS10BS07a.** KR2 asserts the rewrite of `storage_state` that this step removes, so that one expectation changes: `autobuild/steps/ts10b-kr2.diff`, tried here. The rest of the folder is held by a gate check: the hash of `swap.test.ts`, and `git diff` of every other file against `ce54a0724` (`protect` names them one by one too). "Failed first" is quoted from attempt 1; repeated here in a scratch cluster without 3811: 9 of 9 failed.
   **The old record tables of a `split` workspace** (last point of the report): the hole is real, a test here planted a record of version 99 as `erp_admin`. Closed in `S09a` and not in `S07a`: it changes the set-up of ten cases in five test files, some of them in the folder `S07a` may not touch, and it is one more rule in the function `S09a` re-creates anyway. `S07a` only sets the tenant before it asks the rule, which `S09a` needs.

The step count goes from 36 to 40 (`steps_estimate` in `autobuild/tracks.json` is the keeper's).

**The rescue of TS10BS07.** The run is in rescue with its work in the tree; no agent and no gate runs. `<draft>` is the folder of the draft:

1. `node autobuild/ab.mjs pause "the plan of TS10BS07 is corrected"`.
2. `rm autobuild/steps/TS10BS07.md`, `cp <draft>/plan.json autobuild/plan.json`, `cp <draft>/steps/* autobuild/steps/`. Not `SPEC.md` and `PLAN_REVIEW.md` yet: this `replan` would put them away with the builder's work.
3. `node autobuild/ab.mjs validate`, then `node autobuild/ab.mjs replan`. It saves the work as `autobuild/failed/TS10BS07.patch` and commits. Tried in a clone.
4. `git apply --check autobuild/failed/TS10BS07.patch && git apply --check autobuild/steps/ts10b-kr2.diff`.
5. `cp <draft>/SPEC.md <draft>/PLAN_REVIEW.md autobuild/`, and `replan` once more: with no step current it only commits.
6. `node autobuild/ab.mjs resume`, then `next`: it issues `TS10BS07a`. Then "The hold after TS10BS07a".

## Round six (23 December 2026, the stop after S08)

TS10A is merged; `reports/TS10BS08.md` found no missing name. One line per correction:

1. **S28a, S36** (`S08`, 1): the alert fires on every error code but `table_cap`, in every state but `cancelled` and `reverted`; a code without a text is `other`. Three titles more; the runbook and its gate name the further codes of the phase.
2. **S23, S26, S27** (`S08`, 2): `requestFields(ctx, schema)` and `columnsOf(type, schema)` with the published schema; the watch and the mover hand it on. `S15` names its callers, `S31` its plan.
3. **S09a** (review of `S07a`): "nobody reads it there" was wrong. `revertTenantRecords` reads the old tables, and for a tenant without a `storage_state` row on a database whose default is `split` it keeps every old record the new table lacks. The rule covers that tenant by the default, with a title of its own that is never skipped; the walk in `rule.test.ts` and the clause of `tenancy.md` name it too.
4. **S28** (deviation in `S07a`: a `pg_dump` beside the tests made `feed.expire` meet a lock): its restore tests use a scratch layout of their own, not the shared `moved`, where a capture would hold up the generated phase of another test file.
5. **S11, S12, S13** (`S08`, a precision): "met a lock" is a lock timeout (55P03) alone. The other notes of `S07a` and its review touch no later brief: the changed `definer-temp-types.test.ts` makes no call weaker, the dropped `errors.test.ts` is covered by case U, and 0250's trigger is the only one of its kind besides those of 3301, both in `S09a`.

## Round seven (23 December 2026, after the merge of `main` `7e4746361` as `c74b6ade9`)

`main` changed neither the generated phase (`packages/db/src/generated`) nor `packages/jobs`, `packages/records/src/move` and the alert rules. Every file, name and line number of the briefs from `S10` on was looked up in the merged tree. One line per point:

1. **The ground under the briefs.** `S10`: the prologue is now `transactionOn` with `hosting.enter`, still two statements for a read and three for a write (`hosting/round-trips.test.ts` pins them and is protected). **Standbys exist** (TS7A), take no transaction of the application and get placements by the copy; **reporting copies exist** (TS9A) and run the same prologue on data that may be old, so the cache is keyed by the transaction's own database key; a title for it in `S10`, one in `S14` for a store on such a handle.
   `S12`: with a standby the phase is not run, so a waiting type is no error; tables come from rows alone, with a primary key, logged. The order of the two sides, `STANDBY_SKIP`, `standby:init` and the hourly workflow stay with TS7C. `S36` writes it into the runbook.
   `S14`, `S19`: `actions.ts` and `audit-detail.ts` use `tableOf` too. `S17`: the global setup migrates three targets side by side. `S18`: new isolation files. `S27`: a workspace that itself moves (`TenantMovingError`) costs no attempt and no failed window. `S28`: `exportTenant` takes the database handle. `S32`: both caps are full (12,585 s and 16,195 s), with the air counted anew. `S34`: TS10A-F6 is closed.
   **New and not in any note: members read the audit log now** (`audit.list`). `S20`: every audit detail of a move names `typeId` and holds its counts at the top level, so that `auditDetailsFor` cuts them for who may not see all records; tests in `S20` and `S30`.
2. **3813**: on the list of isolation review 1 (`S19`) with the merge commit, its remerge diff and its report; a hole in the rule is closed in 3813, the last file that makes the function. K4, the `Deploy:` line of `S35` and `SPEC.md` name it.
3. **Skips**: none new in a folder our gates run; the replica tests are left out of `pnpm test` by its configuration, not skipped. `KNOWN_SKIPS` and its hash stay.
4. **`repeatable read`** (note 1 of the review of `S09a`): `S19`, question 2, for 0255 and for 3302, which reads the placement in the same way. No repair is planned: no product code writes tenant rows in that isolation level, and `erp_admin` gains no right by it; the review says whether 3302 must refuse it all the same.
5. **`S33a`**: only TS10S is missing; its look at the merge starts from `c74b6ade9`. Its gate's test for `autobuild/archive/TS10A` holds, the archive is in `main`. A new tenant table that the restore rule refuses is met with the merge itself ("The second hold", 2).

## Round eight (24 December 2026, board order 240, after S12)

Asked by chain A: `restore_swap` lets `erp_admin` plant a yes in `site_approvals` that nobody gave. New step **`S12a`** (Opus high, review Opus high), before `S13`; the count goes from 40 to 41. Finished steps and their briefs are unchanged.

1. **The repair** is migration 3814 (free on every branch fetched on 24 December 2026), not 3302 as the order says: the rule is `tenant_fn.rule_of_restore`, last made by 3813. Four names more in its point 1: `sites`, `site_versions`, `site_approvals`, `site_flags`. The tables are not here yet, and a name without a table is refused anyway; so the test makes them in a transaction that is rolled back, and fails on 3813.
2. **Other tables of kind `keep`: no hole today.** Read from the local database: the rule answers `replace` for 26 of them, and none has a trigger, a revoked right or a policy of its own, so the functions give `erp_admin` nothing it does not hold. Of part 45's later ones (read on the branches of TWS1 and TWS9), `payments`, `payment_events` and `payment_refunds` lose `DELETE` by a revoke and are refused by point 4;
   `site_images` and `site_outcomes` have neither trigger nor revoke. The rest is not built yet.
3. **The class is closed by the test, not by the function.** "Refuse every table with a trigger" was considered and rejected: the function does not know the kind, and part 50 brings `restore` tables with such triggers, whose restore would then be refused. `rule.test.ts` knows the kinds: a `keep` or `transient` table with a trigger that is not refused turns it red, in the track that adds it.
4. **Notes of the reviews of `S10` and `S11`, now in the briefs.** `S20`: the change to `copying` still has `erp.type_moves` `'0'` and writes no record. `S26`: `reportPlacements` type by type, since it throws at the first that fails; a late report with an old state is repaired by the next run. `S28a`: `index_failed` raises only when the phase no longer tries (`ddl_pending` false), with a title. `S32`: the first readings of KTM5. `S36`: `types` in `tx.storage`.
   Note 1 of `S10` (an old `table_created_at` copied back) needs no line: no step copies placement rows back.
5. **Part 50** (one entry in `REPLAY_REQUIRED`, `at` in the detail of `tenant.restore.applied`): no collision with `S28`, which changes how placement rows are compared and the manifest of a run; no later step reads that map or that detail as a whole. Both touch `replay.ts` and `swap.ts`, so at most a merge of text. One sentence in `S28`.
6. `S19` reviews 3814 too and repairs a hole in the rule there; `S28`, `S33a`, `S35`, `S36`, K4 and `SPEC.md` name it.

## Round nine (24 December 2026, before S14)

Asked by the reports of `S13`: the index `left(f, 200)` is safe for saves and useless under forced row security. New step
**`S13a`** (Opus high, review Opus high, as `S13`: it changes the DDL grammar) before `S14`; the count goes from 41 to 42.
Finished steps and their briefs are unchanged. The reasons are the lines `TS10B plan, 24 December 2026` in `docs/DECISIONS.md`.

1. **Measured** (`specs/TS10B/measure/`, a minute to repeat): `md5(f)`, whole text, date, date-time, uuid and `bigint` are
   index conditions; `left`, `numeric` and a cast of a `numeric` are not, and no leakproof function takes a `numeric`.
2. **Texts and choices:** `md5(f)`, and the whole value in byte order up to 500 characters in place of the ICU index. **Numbers:**
   unchanged, as fast as through the shared index, which has the same limit. **Money** is a `bigint`: no limit.
3. **`S15`**: its text and number lines, and one title replaced by five. `S23`, `S31`, `S34`, `S36`: one point each. The other
   briefs name no index form; `S19` also reads the later merges of `main`. `S13a` and `S15` are over 140 lines, like `S20`: the
   form, its check and its proof are one decision.
4. **`main` of 24 December** (`60cd040ec`): `index-plan.ts`, `guard.ts`, `counts.ts`, `list.ts` and `index-fill.ts` are as the briefs
   have them. New: `owner.ts` and `store/rollup` read and write records (`S14`, one title more); the field type `legalEntity`
   (a `uuid`, indexed like an org unit: `columnsOf` takes it by itself, and "every field type gets the kind of its values" in
   `columns.test.ts` needs its row **in the merge**); `k3ListQuery` stands in `tools/perf/model.ts` (`S31`).
5. **Older forms:** no hosted table can exist, so nothing is converted; a leftover is refused, tested in `S13a`.

**An independent critic** read round nine and repeated the measurement. Applied: the proof asks as `erp_client` (`asMovedTenant` is
the owner); a legal entity among the uuids; pages at most as many as before, not 1.5 times; `suggestIndex` never names money; the
real condition after a cursor is measured. Its three points on the whole value (a computed text breaks the save; a text many
records share is slow by `md5`; ICU versions) are met by one form instead of three rules: byte order, up to 500 characters, for
every text and choice, computed ones too. `text: false` for computed texts was not taken, because a field can become computed after
its table was made. No RUNBOOK line for a reindex: no ICU index is left.

## Round ten (25 December 2026, after the merges of `60cd040ec` and `b069e2035`)

Every brief not yet done was compared with the merged tree, from `reports/TS10B.merge2.md`; nothing required changed and no step was
added or split (42). The gates ask for five titles more, two existing ones, and more test folders in `S16`, `S28` and `S34`.

| Writer or reader of record rows, new with `main` | Step |
| --- | --- |
| `store/owner.ts` (`setRecordOwner`) | `S14` reads and writes the placed type, `S16` refuses, `S19` reviews |
| `store/numbering.ts` (`numberableSql`, the count): its text is built once, outside both reads | `S14`, a title of its own |
| `store/condition.ts`, `compileBranch`: the link field's SQL is taken outside the transaction (older than the merge) | `S14`, a title of its own |
| `store/totals-sql.ts`, `store/rollup/{maintain,sync}.ts` (they read, no record row is written) | `S14`, `S18`, `S19`; after a restore `S28` |
| `lifecycle/export.ts`: tables from the catalog, over many runs | `S28` (the types that moved are fixed in the cursor), `S34` |
| `lifecycle/delete.ts`, `purge.ts`, 1135: tables from the catalog | right as they are; `S28` proves it, `S34` |
| `/api/v1`, the portal, the assistant's proposals, `schedule/book.ts`: through the store | `S16`; the AI turn `S16a` |

1. **`S13a`**: the shared index of a `split` tenant is `record_index_v2`; records of a width at which PostgreSQL chooses the index of a
   number by itself; what the two old tests may change (a number has one index, so one ledger row less).
2. **`S16`** contradicted itself: the refusal cannot come before the claim of the command and still let a replay be answered. It comes
   right after it, in the same transaction, which rolls the claim back.
3. **`S28`**: `export-moved.test.ts` (from T11F) expects the table of a type that is only `created` in the archive; its set-up is turned to
   `moved`. **`S27`**: `again` without `loop`, because a move has an end.
4. **`S19`** named the merges by a command that lists 286 of them; now by their ids. `S33a` compares the merge with its first parent.
5. A full `pnpm verify` takes about an hour now, longer than the default limit of a command in the background: every gate note says so.
6. **Decided in round eleven, 1.** The acceptance caps. The core list has 6 s of room and about 720 s of air; `test:legacy` alone needs some 530 s
   more than its 225 s (501 s measured), before `test:moved` and `rehearse:typemove`.

## Round eleven (25 December 2026, `main` 9d38f8b31, while S15 was being built)

No step was added or split (42); no target changed. The merge of `main` stays at the stop after `S18`; what a brief takes from it
says "after the merge of `main` at the stop after TS10BS18".

1. **The acceptance list is full for good** (board order 764, 3; it settles round ten, 6). `S32` adds no suite and lowers no
   limit; its gate proves that no commit and no file of the tree touches `tools/accept` or `docs/acceptance` since `S31`.
   `test:moved` (`S17`) and `rehearse:typemove` (`S32`) leave a proof of each run; `autobuild/steps/ts10b-proof.mjs` judges it,
   hashed in every gate that calls it as `ts10b-tests.mjs` is. `S17`, `S18` and `S32` try the format before `S35` needs it. For
   these two suites the gate of `S35` asks for more than the entry of `docs/acceptance/suites.json` did: a passing run after
   `S34`, on the very files of the tree, with Vitest's own reports of every folder, or with the counts of the rehearsal; and for
   KTM4 a row of `S35` in `docs/KPI_LOG.md`. `S33a` compares `suites.json` with `main`'s instead of adding up its limits (the test
   in `tools/accept/test` still does that in `pnpm verify`). `S36` names the four commands as "not in the acceptance run yet".
2. **A restore gives new versions** (board order 810; `packages/server-admin/src/restore/versions.ts`). `S28`: a generated table
   is found only through the run's manifest; the rows left behind are not raised (3302 would refuse the update and the restore
   with it, and raised they would stop the cleaning); five sentences and four titles. `S20`, `S21`, `S22`, `S25`: `version`, owner
   and times stay as they are, a title each where none said so.
3. **The swap's lock is ours** (same key, shared to exclusive, 500 ms a try, as `commitFenced`). No ring was found: every write of
   an app role takes the lock before its first row, the migrator's fences take it before theirs, and `S28` reads the placements
   behind it, without a row lock, before any other row. `S20` and `S27`: a slice held up by it (`isWriteHeldUp`) waits and fails
   nothing. `S22`, `S28`: a window and a swap that meet, with a title in `S28`. `S33` asks it again.
4. **`castFields`** (review of `S14a`). Forward copying ends with `switching`, so `S20`, `S21` and `S22` only say so and look at
   the state in the same transaction. `S25` may not call the three forward functions. **`S23` owns the change**: its backfill
   reads the key in `extra`, for which `move/sql.ts` has no statement.

**The merge at the stop after `S18`** (read, and tried with `git merge-tree`, not run):

- Conflicts in code: `packages/db/src/tenant-db.ts`, `packages/server-admin/src/restore/swap.ts` (the head comment: both sides),
  `packages/server/src/middleware/procedure-errors.ts`; besides them `docs/DECISIONS.md` and the generated
  `tools/contract-frozen.json`. `docs/contracts/tenancy.md` merges by itself and needs its merge record line. `S19` reads the
  merge, now with `packages/server-admin/src/restore`.
- Migrations: tenant 1500 to 1502, platform 4030 to 4034; none meets 3302 or 3811 to 3814. `tax_entity_settings` and
  `tax_registrations` (kind `restore`) leave `erp_admin` both rights, `tax_vat_checks` (kind `keep`) takes `DELETE` away: the rule
  answers `replace` and `refuse` as it stands, no 3815. `rule.test.ts` proves it.
- Writers of record rows: none new in SQL; the new ones (`tools/seed/inbox-demo.mjs`) go through the store. `lifecycle/export.ts`
  is unchanged; `lifecycle/delete.ts` changed on the platform side only.
- `packages/records/test/rollup/isolation.test.ts`: `main` takes the statistics of the shared table after its own rows now.
  Without that the planner may expect no row and choose no workers: probably the cause of the four cases that failed once here.
  After the merge the finding can be closed when the file stays green.
- `docs/HOWTO.md` of `main`: a column `version` outside the primary key is taken as the lock of a save. Our tables of the
  placements call theirs `rev`.

**Open before TS10BS35**: settled in round twelve, 4 ("When TS10BS35 ends BLOCKED").

**After `S15` was built** (its report, "Plan changes needed"):

5. **Vacuum before the switch** belongs to `S21`, where `ready` is made. The generated phase does it, for only the owner of a
   table may (tried on a PostgreSQL 16 of its own: for an app role the table is skipped with a warning; beside an old snapshot the
   command ends well and marks no page; an app role can read `relallvisible` and the time of the last `analyze`). So `ready` asks
   for the measured state and not for a mark, an autovacuum counts too, and nothing is added to the window, which only looks
   before its fence (`S22`). The price: a type may wait up to an hour for the phase. `S27`, `S28a`, `S29`, `S31`, `S32`, `S33a`,
   `S34` and `S36` follow; KTM2 now contains the vacuum.
6. **The whole published schema** for `columnsOf`: `S23` and `S26`, a title each. `S25` analyzes the shared parts before the index
   is filled again.
7. **The restore guard stays whole and unchanged.** `S26` keeps the version it last compared in the memory of the process and
   writes nothing on the placement; the first look of a new process compares once more. No migration, no table. What still moves
   the row of a moved type is a real change, or the daily new try of a value that does not fit (an alert stands for it already);
   the runbook says so.

## Round twelve (29 December 2026, chain A, after the fourth merge of `main` 3e7bada16 as `bb55015c0`)

The plan change of round eleven is applied. Every brief not yet done was compared with the merged tree and with `reports/TS10B.merge4.md`. Nothing
required changed, no check became weaker but where point 2 says how a full run is replaced. Two steps more: 44.

1. **`S16a` is `S16b`** (at the end of this file). Its unproven work is a source for the builder; what applies and what does not was tried file by file.
2. **Gates.** A full `pnpm verify` takes 5,392 s here. Each of 18 steps asked for one run to its end, and a red one for a second. `START_29DEC.md` (points 6 and
   7), COORDINATION section 7 and `CHAIN_C.md`, difference 8, agree on: own checks and typecheck, lint and check in a step, the full run in the acceptance step and at closing. So the
   line `Verify: exit 0` is asked for once, in `S35`, and each step's gate runs instead **`autobuild/steps/ts10b-suites.mjs`**: the complete suites of every package, app and tool folder the
   step changed, found from the difference itself, and the isolation suites when a package that touches tenant data changed. It accepts the builder's run while the code is the very
   same and runs again after any change, so also what a reviewer changed is tested whole, which it was not before. The three review steps run it too. No test is removed.
   The price: a change that breaks a test of a package the step did not touch shows in `S35` and not before. `S17` changes the shared test helpers, so `packages/permissions` is added there.
3. **New readers and writers of record rows** (the list of the merge report):

| New with the fourth merge | Step |
| --- | --- |
| `restore/deleted.ts` (ten functions that name the shared table) with `count.ts` | new **`S28b`**, before the first job that moves a type |
| `restore/versions.ts`, the second look of the swap at its guards (`guardsChanged`, `lockedGuardPrints`), the written order of its locks | `S28` |
| `lifecycle/export-columns.ts`; `exportOmissions` would name the tables of other workspaces in the manifest | `S28` |
| `store/documents.ts`, `document-locks.ts`, `system-fields.ts`, `written.ts`, `counts.ts`, `assistant/run.ts`, 3815 | `S19`, `S34` |
| `fieldsWithValues` for a field in `filling` | `S23` |
| `importCsv` rewritten; a sentence per reason in the import dialog | `S16b` |
| suites that name record tables themselves (`records/test/documents`, `written`, `fields-with-values`) | `S18` |

   `S28b` is a step of its own because `S28` already holds export, guard, versions and locks with 19 titles, and `deleted.ts` (850 lines) has rules of its own.
   Not of this track: typed document tables never move (`SPEC.md`, "Out of scope"), so the guards of posted documents and the cleaning do not meet.
4. **Suites at their time limit** (the open point of the hand-over). `main`'s own newest record of `test:legacy` (29 December 2026, 12:36) is `fail`, stopped after 225 s: it
   is red there too and belongs to the keeper (COORDINATION section 4), but for what this track adds. New step **`S32a`**, before the reviews `S33` and `S34` so that code may still
   change: it measures `test:legacy`, `kpi:k1`, `kpi:k2` and `kpi:k4` here and, where one is over its limit, on `main` with a database of its own; takes away by its cause what this
   track added; and writes the rest as a finding for the keeper. `ts10b-times.mjs` proves that `tools/accept` is `main`'s, that no case is gone and that the table is there.
   No limit is raised and no check of `S35` is loosened (`START_29DEC.md`, point 7; COORDINATION section 10, point 3). The rule on room in `CHAIN.md` is for a new suite, and
   this track adds none.
   **When TS10BS35 ends BLOCKED.** Its check asks for a passing record of each suite. If the only red one is a suite over its limit because of `main` (finding of
   `S32a`), do not `retry` it and do not `replan` its check:
   - `node autobuild/ab.mjs block "<suite> over its time limit, on main too: TS10B-F<n>"`. `S36` depends on `S34`, so it is built and not skipped.
   - `block` takes the readings out of the tree with everything but the reports, `docs/DECISIONS.md` and `docs/HUMAN_TODO.md`, and saves them. Bring them back before `next`:
     `git apply autobuild/failed/TS10BS35.patch`, look that only `docs/KPI_LOG.md`, `autobuild/kpi.json`, `docs/acceptance/suites.json` and `autobuild/FINDINGS.md` came, commit.
   - Then `CHAIN.md`, "A track session", step 7: close as far as `pnpm verify` is green, and say plainly in the pull request and the message to the chain session which
     suite is missing, with both times. If the keeper's repair is in `main` before closing, merge it and run that suite again.
   Any other red suite is the track's: a repair step by `replan` ("Fable", last paragraph).
5. **Jobs** name what they do for an account that is not open (check `job-account`): `records` for both of ours. `records.counts` has `mayWait` now, so on a sleeping
   database a click of staff is answered by the hourly job, which does not wait (`S26`, `S27`).
6. **The local server commits without waiting for its log.** A vacuum right after the rows marks nothing: `S21`, `S29`, `S31`, `S32` make one waiting commit first, in tests and tools only.
7. **Screens.** Builder rules 16 and 17 and `docs/REQUIREMENTS.md` 4.2 and 23 ask a step that a person uses for its screen. The staff procedures came with TS10S; their page is given to track TUI20
   and the sentence of the paused form to TUI24 (part 59, both need TS10B), with their own plans under "blocks first". No step here codes a screen, so there is no `NOT FROM BLOCKS` line. One text
   of an existing block comes with its feature: the reason of an import row (`S16b`).
8. **Fable**: two of the three reviews ("Fable" above). The second hold is over.
9. **Skips**: the merge brought none into a folder a gate runs; `KNOWN_SKIPS` and its hash stay. The commit trailer in `plan.json` names the session that builds now.

## Round thirteen (30 December 2026, chain A, after the fifth merge of `main` 79c123d8e as `1853c52e2`)

The briefs of the open steps (`S19` to `S36`) follow the merged tree, "Plan changes needed" of `reports/TS10BS18.md` and its review, and `reports/TS10B.merge5.md`.
Nothing required is dropped and no check is looser; 44 steps as before.
`S20` to `S30` and `S33a`: how a test on record rows names its table, so that `pnpm test:moved` stays green. `S26`, `S27`, `S30`: a type of their own in the isolation world, never the shared one, which
is `moved` already in such a run. `S26`, `S27`: the account stays `records`, not `settles`; loops go by region. `S19`: the region guard beside the prologue. `S30`: two titles more in brief and check
(columns beside `extra`; generated queries against the scan), from "Left as it is" of the review. `S32`, `S32a`: the measured times. `S33a`: the merges since this one. All: each step needs one green full verify (board order 1031);
GitHub's green run on the draft pull request counts, so no step makes one itself.

## Round fourteen (30 December 2026, chain A, after `S23` and the merge of `main` 44b7b2e62c)

"Plan changes needed" of `reports/TS10BS23.review.md` (those of `S21` and `S22` name none), and the open briefs against `packages/records/src/move` as built. Nothing required is
dropped, no check is looser; 44 steps as before.

1. **A field that took another type before its type moves** (`docs/DECISIONS.md`, "TS10B plan, round fourteen"). `S24`: the copy keeps it in `extra` and empties its column, four titles more; one case
   of `copy.test.ts` that held the old behaviour is replaced. The design (part-33 2.10: no value is dropped or changed, one that does not fit its column fails the move) holds: such a field
   has no column any more that is its own. `S25`: one title, it comes back. `S26`: planning again keeps kind and `text` of a made column and asks for no index there, two titles. `S36`: the
   documents say so and how staff notice it; one check more.
2. **Names and signatures.** `S24`: `cancelMove` takes a code (`S27` gives `unknown_type`); what `MoveWrite`, `MoveStage` and `MoveError` lack; the stand-in for a type that left the configuration, with
   one title in `S27`. `S24` to `S27`: the exports of `@erp/records`, which gives out the stages alone. `S25`: `differingIds` takes the `last` of `digestRange`. `S26`: `requestFields` throws for
   a type the schema lacks. `S27`: the window is preceded by `tooManyNoted`, not by a count of ids, or a type with many notes of few records would never get one; the reason `state`.
   `S28b`: a value of a moved type is in its column or in `extra`, never in `data`. `S28`: read, nothing to change.

## Warnings `ab.mjs validate` still gives

- "the last step should be kind accept": the documents (S36) come last, because they quote the readings of the acceptance run (S35); S36 changes no code and its gate proves it.
- "milestone M1 has 7 steps but no integrate step": the early steps meet each other and the merged code in S08, which runs their tests together; the stop before it is the hold above.

## Notes for the correction round

- `maxWaitMs` of `commitFenced` and the prologue of an app role: taken in, round five, point 4.
- For `autobuild/FINDINGS.md` at closing (TS10B-F1): `packages/db/test/records-split-plan.test.ts`, "the catch-up copy looks up
  its ids in both tables", failed once in a full `pnpm verify` (Bitmap Heap Scan instead of an index scan) and passed alone 3 of
  3 times; cause not proven (`reports/TS10BS01.md`).
- TS10B-F2, for the same file: a filter on a `number` reads every entry of the field, in the shared index of today (`v_num`) too,
  because no comparison of a `numeric` is leakproof (`specs/TS10B/measure/index-forms.txt`; some 0.3 s at 2,000,000 records). A
  `float8` column beside it would help both; not planned in this track.

- Merge of main (c74b6ade9), reviewed and approved (`reports/TS10BmergemainA.review.md`). Its one full `pnpm verify` ended red on
  `tools/db/prune-test-tenants.test.ts`, case (d), at its 120 s limit (known; passes alone). For the closing report:
  `request-path.test.ts`, "a locked tenant answers 402", sits near its 5 s limit, on main too (order 19 on the board).

## TS10BS14 is TS10BS14a (25 December 2026)

`ab.mjs` had issued TS10BS14 before `main` f4948a84c was merged and the briefs were corrected. No builder was started. Its
guard held the old plan and briefs, and its review would have read all of `main`. The step got a new id, so that it is
issued fresh on the merged tree; brief, checks and dependencies are the same. Older reports say TS10BS14.

## TS10BS16a is TS10BS16b (29 December 2026)

`ab.mjs` had issued TS10BS16a on 25 December, before `main` 3e7bada16 was merged. Its builder was stopped, its guard holds the old plan, and its review would have read all of
`main`. The step got a new id, so that it is issued fresh on the merged tree; requirement, checks and dependencies are the same, and the work is a source, not a state
(`autobuild/handoff/TS10B/TS10BS16a-work.patch.gz`). Older reports say TS10BS16a.
