# TUP2S05 · The sweep of own fields and values, and the second half of KUP7

## Gate note

You do not run `pnpm verify`, and the gate does not either: it takes 80 to 150 minutes here. One whole run is shared by the steps of a group; the track session starts it on the commit that holds them, and the last gate of a later step asks for its proof. Write exactly this line into the report, and no other line that starts with `Verify:`: `Verify: shared run of TUP2S06, not run yet`. The gate runs this step's own tests and `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`; run them yourself first. KUP7 is a check of the gate: run it alone, nothing beside it. 
Machine: 4 CPUs, 15 GB; `pg_ctlcluster 16 main start` first. Put all named test files with a database into one `pnpm test` call. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. While a whole run or a measure of the track session goes on, start nothing heavy. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and counts work (statements, rows, calls) rather than time.
Report `autobuild/reports/TUP2S05.md` (`autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, no bullet, no bold, content on the same line: `Rule 14:`, `Batches:`, `KUP7:` (each number of the reading). `Rule 14:` says what was looked for and reused. No private detail, account name or model name in reports, code or documents. When you find a fault that `main` has already, write only that there is one and where; its way of attack goes into your last message, not into a file. No process you started runs when you finish; you never commit or push.

## Outcome

What a member can no longer reach is noted, comes back untouched when they reach it again, and is deleted 30 days after it was first found out of reach. Fields removed 30 days ago go with their values. A kill at any point loses and keeps nothing wrongly.

## Read

- autobuild/SPEC.md Q47.205 and the KUP7 row with their lines "Plan:"; docs/design/part-47.md section 7
- packages/server/src/personal/sweep.ts (whole), parts.ts (`PersonalSweepInput`, `PersonalSweepResult`), batch.ts, parts/fields.ts, fields.ts; packages/server/src/notifications/recipient.ts
- packages/server/test/personal/sweep-support.ts and sweep.test.ts; packages/records/src/store/get.ts from line 320
- tools/kpi/personal/kup7.mjs, sweep-child.ts, shared.mjs; tools/kpi/test/personal-measures.test.ts

## Owns

- packages/server/src/personal/fields-sweep.ts (new), parts/fields.ts (`sweep`), and in parts.ts and sweep.ts only the answer `time` below
- packages/server/test/personal/fields-sweep.test.ts (new), added cases in sweep.test.ts
- tools/kpi/personal/kup7.mjs, sweep-child.ts, a new fields-child.ts if it reads better; tools/kpi/test/personal-measures.test.ts; docs/DECISIONS.md (`- TUP2S05:`)

## Interfaces

- The user is only ever the one `personalCaller` answers (or the sweep's, or `exportUser`'s); no input names a user. Every statement on the two tables stands in `packages/server/src/personal/` or `packages/records/src/personal/` and takes `ownRows(table, who)` or `ownColumns(table, who)` of `@erp/db` in a hole (their parameters are `$1`, `$2`), for the table it names; one statement, one table. The check `tools/checks/personal-tables.mjs` refuses anything else, also a variable named `personalFields` or `personalValues`.
- **`markPersonal(tx, who, 'fields', on)` is the FIRST write of every change of this part**, also when the mark stands (`packages/db/src/personal.ts`): it takes the lock of the user's row. Later than another write it deadlocks with forgetting; left out, an erasure misses rows. Behind it the user's own changes run one after another, so counts and the search for a `commandId` are safe.
- **One order of locks** behind it: rows of `personal_values` by `(type_id, record_id, user_id)`, then rows of `personal_fields` by `id`, each read `for update` before more than one is changed.
- Every write goes through `commit(personalBatch(...))`: at most `PERSONAL_LIMITS.batchRows` (500) rows, `did: 'mark'` for noting, `did: 'delete'` for deleting, actor the job's, no user, no number, no `feed`. **The first write inside each batch is `markPersonal`** with `on` = whether a row of either table is left; that is known before only when nothing is deleted, so a deleting batch marks `true` first and, when no row is left, `false` last.

**`sweepFields({ db, who, access, now, commit, signal, until })`**
1. **Read first, outside any write.** Walk the user's value rows by `(type_id, record_id)` in pages of 200 of one type; ask `access.store.getMany(typeId, ids)` for each page. Answered: in reach. Not answered: out of reach (deleted, hidden, or the type is not readable). `NotFoundError` means the type is not in the configuration: out of reach **only** because that configuration was read without error (`recipientAccess` threw nothing and `configVersion` is not 0, which sweep.ts has judged already). **Any other error is thrown on and nothing of this user is written from that page: an error never counts as lost.**
2. **Note:** `lost_since = now` where it was null and the record is out of reach; `null` where it was set and the record is back. The condition on the old state stands in the statement, so a second run writes nothing.
3. **Delete:** rows whose `lost_since` is at least `lostDays` old. Ask `getMany` **once more right before the batch**, for exactly those ids; those that are back are cleared instead. In the batch the keys are read `for update` with `lost_since <= <limit>` in the statement again (a value written meanwhile has `lost_since = null` and stays); exactly the keys read are deleted, and a differing count throws.
4. **Removed fields:** `removed_at` at least `lostDays` old: take the field's member out of `data` in the rows of its type, batch by batch, delete a row that becomes empty, and delete the field in the last batch, only when no row holds it any more.
5. A field whose type is gone stays, `usable: false`; it is the user's to remove.

**When the time is over.** `until` is 12 s after the run began (`SWEEP_BUDGET_MS`; the runner cuts a job at 20 s). A part may answer `again` only when it wrote something. Today a part whose time ran out before it wrote anything has no honest answer: returned as finished, the user would be stamped although nobody looked. So `PersonalSweepResult` gets one more form, `{ time: true }`: "the time ran out and nothing was written". `sweepParts` passes it on as its existing `'time'`: the user is not stamped, stands first in the next run, and a run that finished nobody throws and is reported. `sweepFields` answers `again` when it wrote and is not through, `time` when it did not write and is not through, else nothing. It looks at `until` before each page and each batch, and at `signal` too.
One user with 20,000 records needs 100 pages: they must fit into one run; KUP7 proves it. If the reading is over 9 s, read the pages two at a time before anything else; never raise the budget.

**A restore** can bring back values whose record it deletes again (`packages/server-admin/src/restore/deleted.ts` sets `deleted_at`). `getMany` does not answer such a record, so the next sweep notes the value and deletes it 30 days later. Nobody sees it meanwhile. This is decided: no hook in the swap. One case here (a deleted record), the case with a real restore is TUP2S07's.

**KUP7, second half**, added to the first in the same file, which stays as it is: one workspace with (a) a user whose records go out of reach in part and come back, (b) a type taken out of the configuration, (c) a user whose role reads nothing any more, (d) a field removed 40 days ago and one 10 days ago, (e) a user with exactly 20,000 records, a tenth of them lost for 40 days. Killed with SIGKILL after each commit of (a) to (d), run again until done, then a second time. Reading: values deleted that a sweep of the last 30 days found in reach: 0; left over: 0; end state equal to the undisturbed run at each point; (e) done within **one** run, its seconds written. `target` names both halves. Count from the database, not from the runs. Aim at 120 s for the whole measure; the first half takes most of a minute.

Tests, `fields sweep <n>: ...` at least 20, with `now` given: noted, back, noted again starts anew; 29 days and 30 days; back between the note and the second look; written by the user between the second look and the batch; an error of `getMany` in the middle (nothing noted for that page, the user not stamped, the run throws); a type missing; an unreadable configuration; a removed field with values on 1,200 records in batches of at most 500, counted; a restored field one day before; the mark off at the end and on while a removed field is kept; a colleague's and another tenant's rows untouched; `time` and `again`, each once, with the run's answer; a killed run repeated (start it with `ref: null` as sweep-support.ts does, never with `enqueueJob`); after every sweep the log a tenant's admin reads has no new row (attack 17).

## Done when

- `pnpm test packages/server/test/personal/fields-sweep.test.ts packages/server/test/personal/sweep.test.ts packages/server/test/personal/sweep-quiet.test.ts packages/server/test/personal/audit-quiet.test.ts packages/server/test/personal/forget.test.ts` passes, `fields sweep` with at least 20 cases
- `pnpm test tools/kpi/test/personal-measures.test.ts tools/kpi/test/personal.test.ts` passes
- `node tools/kpi/personal.mjs --only KUP7 --gate` passes with both halves
- `node tools/checks/personal-tables.mjs` passes unchanged
- typecheck, then lint, then check pass; the report has the lines named in the gate note

## What must not change

`SWEEP_BUDGET_MS`, forget.ts, makers.ts, the job's registration, the first half of KUP7 and its limit.

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests. (2) Plant the faults below and one of your own in the code, one at a time; a named test or check must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what is small, with a case that was red before; a larger one goes back with its case. Run typecheck, lint, check only when you changed a file they cover: the gate runs them after you. (5) `autobuild/reports/TUP2S05.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`; then each finding with its severity and what you changed, or what must change first.
Faults: the second look gone; an error of `getMany` taken for an empty answer; `lost_since <= limit` left out of the locking statement; `lost_since` never cleared; `time` returned as finished; the field deleted before its values; `markPersonal` behind the delete.
Read besides: can a value be deleted that was in reach at any sweep of the last 30 days? Construct the worst order of role change, sweep and return and run it.

## Out of scope

- One person's export and the erasure by record (TUP2S06); a hook in the restore's swap.
