# Plan review of track TS10B (22 December 2026)

Round one: three read-only critics (architecture; step design; model, effort and cost) read the plan of 30
steps. Each finding was checked against the code and then applied or rejected. The plan now has 35 steps with new
numbers; the numbers below are the new ones. `S07` means `TS10BS07`.

## The hold after TS10BS06

The six early steps need nothing of TS10A and TS10S; `S07` needs both in `main`. `S07` depends on no step and M1
has no integrate step, so the gate that closes `S06` would issue `S07` in the same output. Therefore:

1. When the **review** of `S06` has been started and before its gate is run (also before a second try's gate):

       node autobuild/ab.mjs pause "waits for TS10A and TS10S in main; then autobuild/PLAN_REVIEW.md, The hold after TS10BS06"

   `pause` works while an agent is out. The gate does not look at it: it judges and closes `S06`, and then answers
   `paused` with no step issued. If the review fails, the output is `paused` too: `resume`, `next`, let the agent repair, and `pause` again
   before the next gate.
2. When the chain session says that **both** tracks are in `main`: no agent runs and `ab.mjs status` shows no current step. Then
   `git fetch origin main && git merge --no-edit origin/main`, `pnpm install`, and the rules of `autobuild/CHAIN.md` for merges of
   `main`. In `docs/DECISIONS.md` both sides are kept.
3. `node autobuild/ab.mjs validate`; if `RULES.md`, `ORCHESTRATOR.md` or `ab.mjs` came changed with the merge, read them again. The merge is done while
   nothing is issued because the guard counts a change of those files during a step as tampering.
4. `node autobuild/ab.mjs resume`, then `next`: it issues `S07`. `S07` is an integrate step: after its gate nothing is issued, and its report has `Plan changes
   needed:`. Correct the briefs and `plan.json`, `validate`, `replan`; without changes only `next`.

If `S07` was issued by accident before the merge: **never `block` it**. `block` marks every later step `skipped`, and no command takes that back. Let the agent end
(it changes nothing and reports `BLOCKED`), then the run is in rescue: merge `main` as in 2, and `node autobuild/ab.mjs retry "TS10A and TS10S are now in main"`.
If the agent has not started yet: `pause`, merge, `resume`, `next` (the same step is printed again; an attempt may be lost to the guard).

## Fable

**The rule.** Section 13 of `autobuild/COORDINATION.md` (22 December 2026; it wins over "no Fable" in `CHAIN.md` and `CHAIN_C.md`, difference 4): Fable is
required for, and only for, the independent review before the merge of a change to tenant isolation, sign-in or permissions (and three cases this track does
not have). Everything else runs on Opus at high, and that is final. In this track that is three reviews, each a step of its own over a list of files: `S18` (where records are read and
written: prologue, cache, trigger, store), `S32` (the engine that copies and switches) and `S33` (phase as the migrator, fields, cleaning, way back, jobs, export and restore). Alerts and
end-to-end tests are in none of them.

**Why they are steps and why `plan.json` says `opus` for them.** `ab.mjs` moves a third build attempt one tier up, and a fourth attempt, `retry` and a third review try to the strongest model
in `plan.models`. The only way to stop that is `plan.models` itself. With `fable` in it, any build that fails twice would run on Fable, against section 13. So `plan.models` is
`haiku, sonnet, opus`, and `fable` is in it only while one of the three steps runs. A `review` inside another step could not be switched that way, because `replan` refuses while a step is under way.

**What the orchestrator does.** `S17` and `S31` are integrate steps, so nothing is issued after them. At that stop, before `next`:

1. Read the week's Fable usage from the session's own rate-limit events (the coordinator's runbook says how).
2. **Under 70 %, or no reading:** in `autobuild/plan.json` add `"fable"` to `models` and set `"model": "fable"` for `S18` (after `S17`), or for `S32` and `S33` (after `S31`); effort stays `high`. `validate`, `replan`. It issues the step on Fable.
3. **At 70 % or more, or Fable cannot be used:** change nothing (the step stays `opus` at `high`), and add a line to `autobuild/FABLE_OWED.md` before the step's gate: `TS10B`, the step, "independent isolation review, done on Opus at high", the files of its brief, the commits. It is done again on Fable after the reset; the merge does not wait.
4. `S18` and `S33` are integrate steps too: at the stop after each, take `"fable"` out of `models`, set the steps' `model` back to `"opus"` (`validate` refuses a model that is not in the list, also for a finished step), `replan`. The review reports say which model did the work.

If usage passes 70 % while `S32` runs, `pause` before its gate, set `S33` to `opus`, `replan`, write its line, `resume`. If a Fable agent ends on a usage limit, start the same printed agent on `opus` at `high` and write the line. The gate of each of the three
steps fails when `plan.json` does not say `fable` for it and `FABLE_OWED.md` has no line for it, so neither can be forgotten.

**After `S33` no product code changes.** The gate of `S34` fails when a commit after `S33` touched `packages/*/src`, the migrations, `apps`, `templates` or `tools/db` (merges of `main` do not count). A repair found by the acceptance run becomes a step added by `replan` between `S33` and `S34` with, when it touches tenant
isolation, a review of that difference alone under the rule above; `S34`'s check then names that step. A merge of `main` with a conflict in product code after `S33` is reviewed the same way.

## kpi:typemove outside the acceptance list

`pnpm kpi:typemove` moves 2,000,000 records. KTM2 may take 30 minutes and still pass; with the K3 query set (about 10 minutes) and putting the data set back it needs far more than fits at 1.5 times its time: lowering every suite to 1.5 times its measured time frees about 2,200 s under the core cap (12,600 s) and 2,900 s under the second (16,200 s). The caps do not move, and `extras: true` breaks
`tools/accept/test/accept.test.ts`, which allows S093 to S099 only. So the command stays out of `tools/accept/suites.json`, as `kpi:feed` and `kpi:limits` do. Nothing is lost: `S34` runs `pnpm kpi:typemove --gate` itself on the finished code, and its gate asks for KTM1, KTM2 and KTM3 with `pass` in `autobuild/kpi.json` **and** a row of `S34` for each in `docs/KPI_LOG.md`. The targets are
unchanged and no test is touched. The full revert (KTM6, no target) is measured once, in `S30`, because it empties the shared index of the K3 type. `S30` writes the line into `docs/DECISIONS.md`.

## Findings: architecture

| # | Finding | Applied |
| --- | --- | --- |
| 1 | `db:storage revert` during a move loses saves | S24: `revertTenantRecords` refuses under its lock (new test file in `packages/db/test`); S19: `changeMove` refuses a tenant that is not `split`; S24: `revertType` too. Tests on both sides |
| 2 | a field `added` or `filling` when the type is moved back loses its values | S11: every column row goes to `live`, in two updates, before `created`; S19: the copy refuses a column that is not live; S22: the backfill touches only rows whose `extra` has the key; S24: the title asked for |
| 3 | a missed report is never sent again | S25: every open placement is reported at every run (every ten minutes), a settled one for seven days. No "report owed" mark: writing it would raise `rev` and empty the caches. Four cases in one test |
| 4 | the window never opens in drain mode | S02: `JobContext.remainingMs()` (`packages/jobs/src` in its Owns); S03: 6 s window, 2 s fence, 9.5 s room; S21: `not_ready` without a failed window; S26: test with `drainOnce` and 12 s |
| 5 | `hasWork` misses work and has work without end | S03: `hasWork` as a pure function with emptying, strip and a daily retry of a value that does not fit; S22, S23, S26: tests through the job |
| 6 | a request cancelled before it has a placement | S03: `flagDecision` looks at the cancel first, before `split`; S25 writes the withdrawn row; tests in both |
| 7 | errors of the phase raise no alert and are wiped | S10: the phase writes its error to the placement and clears it; S27: the rule fires on the codes in any state; tests for `planned` and `moved` |
| 8 | `url` without an index breaks a working list | new S12: the index of a text column holds the first 200 characters, as the shared index does; S14 looks up by it; the test asked for |
| 9 | no review may run on Fable | **Rejected** (settled by the coordinator): section 13 of `COORDINATION.md` wins. The point that `plan.models` lets retries reach Fable holds and is applied ("Fable") |
| 10 | the safe line does not hold for the migrator | S08: the trigger takes the shared lock for the migrator, refuses it in `switching`, lets it delete or restore only in `moved`; S09: its writes always have the guard on; test with a write held open |
| 11 | the switch-off for all does not work before the first table | S11: the phase checks the cap before it creates; S03: an existing table passes the cap; S25, S28, S35: cap 1, automatic switch off, workflow of the generated migrations off. No value 0: it would need a platform migration and a change of TS10S's contract |
| 12 | the restore guard could be read as loosened | S27: the whole-row guard stays for a type that is `switching`, `moved` or `reverting` on either side, with both tests; the others: round two, 4; S35: the limit in the runbook |
| 13 | the window grows with the type | S20: counts range by range outside the window, not older than ten minutes; S21: the window reads noted ids only, with a test. Better than measuring a size limit: there is none |
| 14 | a bulk write before the window fails the move | S21: the noted ids are counted behind the fence; over 5,000 is `not_ready`; the test asked for |

## Findings: step design

| # | Finding | Applied |
| --- | --- | --- |
| 1 | the run is not held before the merge step | "The hold after TS10BS06" |
| 2 | `commitFenced` cannot replace `commitRetrying` | S01: `commitRetrying` without a lock, `commitFenced` on it, `grantedAt` |
| 3 | a clean review of the rehearsal cannot pass its gate | the review-line check is gone from every gate; `K4_STEP` is set in S31 |
| 4 | KTM5 has a false baseline and no check | S31: `pnpm perf:save-cost`, the old and the new code each on a fresh database, KTM5 in `kpi.json`, `pass` asked for in S31 and S34 |
| 5 | `kpi:typemove` does not fit the caps | "kpi:typemove outside the acceptance list" |
| 6 | the revert cannot report or connect | S10: `mirrorAsMigrator`; S24: the process environment is set first, test with the migrator's URLs alone |
| 7 | the merge step is too weak | S07: Opus at high, names generated from the later briefs, tests on the merged tree |
| 8 | nothing proves the statements were recorded before the refactor | S05 records, S06 refactors with the recording protected |
| 9 | briefs do not say how the store reaches `moved` | in every brief that tests on `moved`; S13 makes the support file |
| 10 | the Fable fallback stands where nobody reads it | "Fable" |
| 11 | mirror and preparing again are two steps | S10 and S11 |
| 12 | "Do not change" is not enforced | `protect` in S01, S08 to S12, S24 |
| 13 | the gate of the mover proves less than its brief | S26: both checks added |
| 14 | `SPEC.md` describes the old plan | `SPEC.md` corrected |
| 15 | harness and suites are two jobs | S16 and S17 |

## Findings: model, effort and cost

| # | Finding | Applied |
| --- | --- | --- |
| 1, 3 | `kpi:typemove`: caps, `extras` | as above; the revert out of the repeated run (S30, `--revert`) |
| 2 | refilling the index takes hours | S30: the writer touches only its own records, the data set is put back as the migrator; after the one revert a set-based refill |
| 4 | isolation code may change after the last Fable review | the measurements (S30, S31) stand before S32 and S33; S34's gate refuses later changes |
| 5 | the copy SQL is in no Fable list | S32 names `move/sql.ts` first |
| 6 | twelve commits for one Fable reviewer | file lists instead; three reviews; alerts and tests left out |
| 7 | the merge step on Sonnet | S07, as step finding 7; it reads only what is missing or changed |
| 8 | the refactor is dearer than the table | S06: Sonnet at medium, signatures written down, Opus review |
| 9 | the refusal step is thin | S15: a test over the source finds a write without `refuseWhileMoving` |
| 10 | long suites repeated | `test:moved` out of S21 and S28; S30's gate checks the reading by a hash of the code; no `test:a11y` in S34. `test:moved` stays in S17, S18, S22, S29 and S33, after changes of the store or a review |
| 11 | full verify by reviewers | the reviewer runs the step's tests and the three `--only` commands |
| 12 | join the alerts; dissolve the room step | alerts in S27; suites and room in S31; frozen lines in S34. `steps_estimate` 19 in `autobuild/tracks.json` is stale: 35 (the keeper changes it) |
| 13 | `SPEC.md` | as step finding 14 |

The step count went from 30 to 35: six splits (S05/S06, S10/S11/S12, S16/S17 and the three review steps instead of five Fable reviews inside steps), two joins. The three review steps have no builder, no full verify and no second agent.

## Round two

The second critic read the new plan; chain A added the finding TS10A-F3 and the stall of the generated phase. `S08` and `S09` changed places: migration 3302 now comes before the prologue. No step was added.

| # | Finding | Applied |
| --- | --- | --- |
| 1 | `'packages/*/src'` matches no file, so three gates were empty | `':(glob)packages/*/src/**'` (1,360 files here) and `':(glob)packages/*/test/contract/**'` (49) in S05, S30, S34; `templates` and `tools/db` in the freeze of S34; S30 stops below 1,000 files. Every pathspec of every gate was run here: each finds files, but for 3300 and 3301, which come with the merge |
| 2 | a value cleared between `live` and the end of the strip comes back | S22: a write of a `live` field on a moved type removes its key from `extra` in the same statement, in all five write paths; the strip waits for writers that still see `filling`; S24: the same after a move back |
| 3 | a field added to a type that moved long ago never gets its column | S25: a `moved` type is open when the published configuration has another version than the one kept in `progress`; the title asked for |
| 4 | a type waiting in `ready` blocks every restore of its workspace | S27: placements are compared only when a side is `switching`, `moved` or `reverting`; else the live row stays and the trigger notes what the swap changes; tests in `copying` and `ready`, each followed by a whole move. The swap checks the strict rows again |
| 5 | the order inside `ready` contradicts itself | S26: one rule of four points. **Not taken: a mark for "too many notes"**: the first point counts them anew at every run without a lock, so a mark would only repeat it. The wait is logged with its reason, and after an hour it is `last_error` `window_waiting` and an alert (S27) |
| 6 | KTM5 compares a fresh database with a used one | S31: two copies of the code, two fresh databases made by SQL, both removed at the end |
| 7 | the recording is never run in the legacy layout | S05: in its gate; each case sets its own layout; `computed-kpi.test.ts` named as the way to record |
| 8 | two `onError` handlers are missing, and `reportable` reports a 503 | S02: both files, a test route in each, the exception by code, a test that another 503 is still reported |
| 9 | a schedule of 600 s is too much at 5,000 workspaces | S25: 3,600 s as in the design; `records.counts`, which runs every ten minutes anyway, calls the watch only for a workspace with a placement or a type of 25,000 records. The watch no longer listens to `record_counts.refreshed`. A request for a type below 25,000 records, which is refused anyway, is answered within the hour |
| 10 | `rev` and `updated_at` move although nothing changed | S10, S11, S19 (`changeMove`), S25: nothing is written that is not different; titles in S10, S11 and S25 |
| TS10A-F3 | `erp_admin` can set a placement to any state through `restore_swap` | Q33.67, S08: 3302 replaces `restore_swap`; it leaves `record_type_placements`, `record_type_columns` and `record_type_move_dirty` as they are. Left alone and not refused, because the restore of every tenant stages these tables and a server of the version before must still work during a rollout. The test is written first and its failure quoted; S08's review is the independent one, before S09 and S13; S18 has it on its list and answers "closed: yes or no". One case of TS10A in `swap.test.ts` asserts the hole itself and is turned round, with a DECISIONS line. S27 builds on it: the live placement stays |
| Phase stall | one tenant's open transaction stalls the phase for all | Q33.68: S10, S11 and S12 build on the repair of TS10AS17 and keep its test green; S07 writes its file and limits into them. New waits: the mirror lock (S10, "a transaction one tenant leaves open holds up no other tenant in the phase") and DDL on a kept table (S11, "a tenant that holds its kept table open delays only its own preparation") |

A consequence of 4 and TS10A-F3: a restore can bring back an older configuration while the placement stays. S19 therefore takes the columns of the copy from the column rows and not from the configuration, with a test.

## Warnings `ab.mjs validate` still gives

- "the last step should be kind accept": the documents (S35) come last, because they quote the readings of the acceptance run (S34); S35 changes no code and its gate proves it.
- "milestone M1 has 6 steps but no integrate step": the early steps meet each other and the merged code in S07, which runs their tests together; the stop before it is the hold above.
