# TUP5S07 · The sweep and forgetting

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md` difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 
`node autobuild/steps/tup5-checks.mjs verified TUP5S07`, which holds your full run to the source tree as it is, and `... reviewed TUP5S07`, which judges the review's report once there is one. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then, detached: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S07 >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s, tree <hash>`: `for i in $(seq 1 8); do tail -n 1 .tmp/TUP5S07-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUP5S07-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report. Else find the failing test in the log, repair what this track caused, and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the
   verify once more; fails it again, write `STATUS: BLOCKED` with the runs. A step is never closed over a failing test. On a retry first run `... verified TUP5S07`: when it passes, the last run still holds.

Nothing else runs beside a verify. No limit is raised, no test removed, skipped, retried or loosened. Tests that use the database run one command at a time. Report labels (`Rule 14:` and the others) stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.
Every test you add makes its own tenants and grants its own feature keys, and passes alone and in any order.

## Outcome

Once a day every tenant's personal rows are walked: who has left is noted, and after 30 days forgotten; each part cleans what its user can no longer reach. A user can be forgotten at once. A run killed anywhere is repeated without harm, and an error never counts as "gone".

## Read

- autobuild/SPEC.md: "Rules that hold for every step" (above all "Closed is not silent"), Q47.9, Q47.10, Q47.1 (the statements that do not go by one user); docs/design/part-47.md section 7
- packages/server/src/jobs/ai-conversations-expire.ts (the form), packages/server/src/jobs/index.ts, docs/HOWTO.md "Add a job" and "Add a schedule"
- packages/jobs/src/run.ts lines 55 to 65 and 195 to 290 (`RUN_LIMIT_MS`, `ctx.commit`, `ctx.signal`), packages/jobs/src/schedules.ts (`wouldRun`)
- packages/server/src/notifications/recipient.ts, packages/server/src/auth/members.ts (`tenantMember`), packages/server/src/context.ts lines 105 to 125 and 225 to 260 (`emptyAccess`: `configVersion` 0)
- packages/server/src/personal/parts.ts, makers.ts; packages/db/src/personal.ts; packages/server/test/isolation-jobs/ai.ts and README.md; packages/server/test/record-jobs/commands-sweep.test.ts lines 115 to 175 (a scheduled job in a test: `scratchQueue`, `runSchedules`, `runJob`)

## Owns

- packages/server/src/personal/sweep.ts, packages/server/src/personal/forget.ts, packages/server/src/jobs/personal-sweep.ts (new), packages/server/src/jobs/index.ts; packages/server/src/personal/makers.ts (the walk and the stamp), parts.ts (comments only)
- packages/server/src/index.ts (export of `forgetPersonal`, `forgetPersonalIn`)
- packages/server/test/personal/sweep.test.ts, forget.test.ts, sweep-quiet.test.ts; packages/server/test/isolation-jobs/personal.ts (new); docs/DECISIONS.md (`- TUP5S07:` lines)

## Do not change

The `protect` list. The parts stay empty. No limit of the job runner changes.

## Interfaces

Names are **final**: T12I calls `forgetPersonal(tenantId, userId)` and `forgetPersonalIn(tx, who)`; TUP1 to TUP4 fill `forget` and `sweep`.

- **The job** `personal.sweep`, queue `bulk`, feature `core` ("with a `personal.*` key a tenant that loses the feature would never delete a leaver's notes"), daily by `defineSchedule`. The handler calls `sweepRun(ctx, { now?, parts?, budgetMs? })`.
  **It is started by its schedule only**, and the head of the job file says so: a job started by an event is recorded as done with its first commit (packages/jobs/src/run.ts lines 246 and 329 to 333), so a run killed after that commit would be skipped, not repeated. Tests of kills, repeats and chains use `runSchedules` or `queue.send(…, { ref: null })` with `runJob`, never
  `enqueueJob`. The one exception is the isolation entry, whose harness starts every job by its topic: one undisturbed run.
- **Time.** The spec says "at most 200 and 60 s a run (a run that stops early enqueues the next)". The runner cuts every job at 20 s, so one run starts nothing new after **12 s** (`budgetMs`); 60 s stays the bound of the KPI. No limit is raised. Write the decision into docs/DECISIONS.md, with the line of the spec it corrects (Q47.9, "at most 200 and 60 s a run").
- **The walk** in makers.ts: users of the tenant by oldest `swept_at` (never swept first) and `user_id`, in pages, only those not stamped in the last 20 h. Inside a run a cursor `(swept_at, user_id)` passes users that were not finished, so that they do not hold up the ones behind them; the 200 of a run count **finished** users. A tenant without a row: one statement, no write.
- **The chain ends.** `{ again: { afterSeconds: 1 } }` is answered only when the time or the 200 ran out **and** this run stamped somebody, or when a part answered `again`. A run that came to the end of the walk is `done`; when users were left unfinished by a failure (a part threw, `recipientAccess` is null for a member), it throws at that end, so that the queue tries again (5 times) and reports it. A run with
  failures that stamped nobody throws, also when its time ran out.
- **First, once a run**: the tenant's runtime. Not active, or unreadable: the run ends (or throws) and marks nothing.
- **For each user, reading first, outside any write**: "`getMany` opens a read of its own, and a worker's transaction ends after 30 s."
  - `tenantMember` says whether they are a member ("not `recipientAccess`, which is also null when the tenant is not active"). An error is thrown on: never "gone".
  - No member: `gone_since` is set when it is null. After 30 days (`PERSONAL_LIMITS`) and membership read once more right before: `forgetPersonal`. Back again: `gone_since` is cleared.
  - A member: `recipientAccess`. `access.configVersion === 0` (the tenant is not set up): the run ends there, `done`, without `again` and without a stamp. Null: this user is a failure and is passed. "when membership, runtime or configuration cannot be read, or `accessFor` fell back to the empty access of a tenant that is not set up, nothing is marked or deleted"; the user is not stamped either. Else every part's `sweep` with `{ db, who, access, now, commit, signal, until }`;
    `{ again: true }` leaves the user unstamped and ends the run with `again` (only a part that wrote something may answer it; the contract in parts.ts says so). The parts run whatever the features, the settings and the switch say: off means kept and still cleaned.
  - One user whose part throws does not stop the others: go on, stamp only the finished; the error thrown at the end names no user.
- **Writes** are short changes through `ctx.commit` (it is `commitChange` that also watches the time limit; several in one run are fine), at most 500 rows each. "Each batch has its audit row and event: action `personal.changed`, object `{ kind: 'personal', id: 'sweep' }`, detail `{ did: 'mark' | 'delete' | 'forget' | 'stamp' }` (an erasure's id is
  `erasure`), event topic `personal.swept` with payload `{}` and no `feed`: no user, no number. `swept_at` is written for up to 200 users in one change of this kind."
- **`forgetPersonal(tenantId, userId, options?)`** in forget.ts (Q47.10): "every part's `forget` and the row, in batches, repeated until nothing is read, safe to run again. Exported for T12I. The personal tables are left to it." Each part's `forget(tx, who)` answers `{ read, deleted }`; a difference throws and rolls the batch back; a batch that read nothing
  leads to the **final transaction**: it locks the row of `personal_users` first (`for update`), runs every part's `forget` once more, and deletes the row, by exactly that key, only when all of them read 0; else it commits that batch and the loop goes on. Without this a change committed between the last empty reading and the deletion would leave rows nothing ever finds. Every change of a part
  takes the same lock first, through `markPersonal` (TUP5S02), so the two cannot wait on each other; one that waited on it writes a new row of `personal_users` with its own rows, which the next sweep sees. A guard on the number of rounds throws rather than loop for ever. Called by T12I the object id is `erasure`; called by the sweep it is `sweep` with `did: 'forget'`. It asks no feature, setting or switch.
- **`forgetPersonalIn(tx, who: { tenantId; userId }): Promise<void>`**, final, for T12I: the same loop and counts inside a transaction that is given, the lock of the user's row taken at its start, with no audit row and no event of its own. After a restore the erasures are repeated inside the swap's transaction (packages/server-admin/src/restore/swap.ts line 386, replay.ts), where `forgetPersonal` cannot be used, because it opens its own. A tenant other than
  `tx.tenantId` throws. Both functions share one body.
- "What is to be deleted is judged once more right before, and what was deleted is counted against it (a difference throws and is reported)": the rule for the parts; write it into the head of parts.ts's `sweep` contract only if TUP5S05 left it out.
- **Isolation entry** for the job in isolation-jobs/personal.ts: tenants B and C hold a user gone for 40 days and one never swept; A's run changes neither.
- Rule 14: reuse `defineJob`, `defineSchedule`, `recipientAccess`, `tenantMember`, `runSchedules`, `runJob`, `scratchQueue`.

**Tests** with parts of the test's own given to `sweepRun` and `forgetPersonal` (a small list kept in memory or in an existing tenant table; no new table). Titles start `sweep`: gone set, back again, 29 and 31 days, back between the mark and the deletion; membership read failing; runtime not active; a feature lost; a part throwing; a
part answering `again`; the time budget; 201 users in two runs; **a tenant that is not set up, through the real job: one run, outcome `done`, nothing queued after it**; **201 users whose first 200 fail and the last is swept in the same run, which then throws**; a run that stamped nobody throws and never answers `again`; no row, no write; **killed after each write** (throw after the n-th commit for every n, run again: the end is the one of an undisturbed run); two runs at once. Titles start `forget`: twice, a write in between (it neither survives nor raises an alarm), **a write exactly between the last empty reading and the final transaction** (gone too, through a seam of the test), **a write that waits on the lock** (its rows and its row of `personal_users` are both there afterwards), `forgetPersonalIn` inside a given change (all gone, no audit row; rolled back, all there; another tenant refused), a count that differs, a colleague's rows
untouched, the audit rows' ids and details, no user id in any row, event or log line. sweep-quiet.test.ts titles start `quiet sweep`: after a sweep that marked, deleted and forgot, `audit.list` and the export show the admin nothing and the staff list every row.

## Done when

- `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/sweep.test.ts 'sweep=18'` and `... cases packages/server/test/personal/forget.test.ts 'forget=9'` pass
- `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/sweep-quiet.test.ts 'quiet sweep=3'` passes
- `ERP_CONTRACT=1 pnpm exec vitest run packages/server/test/isolation/jobs.test.ts` passes with the case `tenant job personal.sweep:`
- `pnpm test packages/server/test/background packages/jobs/test/schedules.test.ts` passes
- `node autobuild/steps/tup5-checks.mjs surface` passes; the report has the lines `Rule 14:`, `Kill points:` (how many, and the end state of each) and `Verify:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run every command under "Done when" that judges this step (not the full verify). (2) Plant the faults below, and one of your own, in the code; see a test go red for each; one that stays green is a finding: add the
missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each changed or new exported function to **all** its callers (`grep -rn`). (4) Write into your report, each at the start of a line with its content on the same line: `Ran:` (the commands and their results), `Planted:` (each fault and the case that went
red), `Callers:`, `Read:` (the files read whole). `node autobuild/steps/tup5-checks.mjs reviewed TUP5S07` checks these lines. (5) If you changed only test files (`*.test.ts`, `*.test.tsx` under a `test/` folder) or documents (`docs/**/*.md`), the builder's full run counts on: run the changed test files and name each by its full path on the line `Ran:`; the gate runs them once more. Any other change (under `src`, a migration, a tool, a helper or a row file under `test/`): run steps 1 and 2 of the gate note again, alone, and write the new `Verify:` line in your report.
Faults to plant: the count of `forget` not compared; the user condition dropped from a delete (a colleague's rows must go red in a case); an error of `tenantMember` taken as "no member"; `configVersion` 0 let through; the second reading of membership left out; a user id put into the audit detail; `swept_at` stamped for a user whose part threw; the lock of the final transaction left out; the second `forget` inside it left out; `again` answered without a stamp; the cursor left out. Read makers.ts line by
line. What happens to a member removed and invited again on day 30? To a tenant restored to a day before a forgetting?

## Out of scope

- What the parts keep (TUP1 to TUP4), the erasure of a person as a whole (T12I), measuring (TUP5S08a).

## After the merge of main (24 December 2026, commit aaffa6cca; this wins over the text above)

`emptyAccess` and `isNotProvisioned` are exported from packages/server/src/context.ts: use them. In packages/jobs/src/run.ts `againSeconds` became `againOf`, and `again` takes an optional `loop: true`; without it the numbering is as before. packages/server-admin/src/restore/swap.ts has a built-in step `records.totals.rebuild` before the replay hooks.
