# TUP2S09 · Hardening, and the independent review of the track

## Gate note

You do not run `pnpm verify`, and the gate does not either: it takes 80 to 150 minutes here. One whole run is shared by the steps of a group; the track session starts it on the commit that holds them, and the last gate of a later step asks for its proof. Write exactly this line into the report, and no other line that starts with `Verify:`: `Verify: shared run of TUP2S10, not run yet`. The gate runs this step's own tests and `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`; run them yourself first. **The proof files of the track session (`autobuild/reports/TUP2S*.verify.md`, `autobuild/reports/TUP2S09.where.md`) are not yours: neither builder nor reviewer creates, edits or deletes one, also not to repair a red gate; `whole` compares them with GitHub or with a log kept outside the tree.** The orchestrator merged `origin/main` into the branch before this step (`git merge-base --is-ancestor origin/main HEAD`; if not, say so and go on; you do not merge). 
Machine: 4 CPUs, 15 GB; `pg_ctlcluster 16 main start` first. Put all named test files with a database into one `pnpm test` call. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. While a whole run or a measure of the track session goes on, start nothing heavy. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and counts work (statements, rows, calls) rather than time.
When a permission check refuses a command, do not make the same change by another tool, not even when the check looks mistaken: stop, report what was refused (`STATUS: BLOCKED` when the step cannot go on without it), and the track session decides (order 1256). Edit source files with the edit tool from the start, never with a script that writes source text.
Report `autobuild/reports/TUP2S09.md` (`autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, no bullet, no bold, content on the same line: `Rule 14:`, `Attacks:`, `Export:`, `Range:` (first and last commit), `For the chain session:`. `Rule 14:` says what was looked for and reused. No private detail, account name or model name in reports, code or documents. When you find a fault that `main` has already, write only that there is one and where; its way of attack goes into your last message, not into a file. No process you started runs when you finish; you never commit or push.

## Outcome

The track is attacked once more as a whole and repaired. Then an agent that saw nothing of it reviews the whole range: this track decides who sees what a member noted about a customer.

## Read

- the code of the track: `git diff origin/main...HEAD --stat -- packages tools`, then those files
- docs/design/part-47.md section 9; autobuild/SPEC.md, "Independent review"; packages/server/test/personal/attacks.test.ts
- of the earlier reports only what they left open: `grep -nE -A6 '^(Deviations:|Skipped:|Also changed:|Joins:)' autobuild/reports/TUP2S0[1-8].md; grep -niE 'open|not repaired|must|should' autobuild/reports/TUP2S0[1-8].review.md`

## Owns

- repairs in the files the track made or changed, each with a case that was red before; packages/server/test/personal/fields-attacks.test.ts (new)
- a new migration only when a repair needs one: 4722 to 4729, additive; every migration that exists stays as it is
- docs/DECISIONS.md (`- TUP2S09:`); autobuild/kpi.json and docs/KPI_LOG.md as the measures write them

## Work

1. **Attacks**, titles `own fields attack <n>: ...`, at least 20, against all seven procedures and the staff procedure, with what the single steps could not see:
   - 1 and 2: ids of another tenant and of a colleague in capitals, in the place of another id, as a member name of `values`; a `commandId` of a colleague.
   - 3: a value of a colleague searched for in the member page, audit filters, a report, a workflow run as the colleague, the change feed since the beginning.
   - 6: `values.get` and `.set` for the five kinds of well-formed ids of one readable type (deleted; hidden by a condition; of another tenant; never there; of another type): equal status, body and statements by class, also in a mixed list of 200. For a type the caller cannot read, an unknown type and malformed ids: equal status and body, no more (the record store answers those without a statement, and which types there are is no secret of a colleague).
   - 12: `javascript:` in an own `url` written before a type's rule was known (a planted row): what `get` answers is the same as an ordinary field would show; markup in label and option comes back letter by letter.
   - 13: 40 `create` at once at 28 fields; making and removing 300 times; a value of numbers like `1e-300`; 16,384 and 16,385 bytes; the record after the last allowed one.
   - 15: every error path of PostgreSQL forced (check, deadlock, timeout): no value, label or id in any log line, error report or answer.
   - 16: the matrix once more after the merge. 17: the admin's log after `values.set`, a sweep and both erasures.
   - besides: `__proto__` and `constructor` as field ids and record ids; `values.set` against `erasePersonalOnRecord`, the sweep and `forgetPersonal` at once, 20 rounds, with a member's first note among them (no deadlock; no row left that should be gone: after an erasure only a row whose `set` got the lock of the record when the erasure had committed; none gone that should stay); **a role taken away between `set`'s question and its write: the answer is the `NOT_FOUND` of a record nobody has, what this `set` wrote is gone, what the caller had on the record before is there word for word with `lost_since` null, `values.get` shows neither, and after the role returns the old value is shown**; a role returned between the sweep's first look and its deletion: nothing deleted; feature, setting and stop off between two calls; a member who left and came back.
2. **The merge:** which of TUP1, TUP3, TAS6, T12I and TS6D is in `main` now, and is everything joined that names this part (group `personal`, rules, isolation inputs, `MOVE_POLICIES`, `export` of the other parts, the replay hook, the canary's list)? **`EXPORT_RULE`:** if `main` holds by now a procedure that writes a `change_log` row with subject `personal` and a user (`git grep -n "subject: 'personal'" origin/main -- 'packages/*/src/**'`), while `main`'s own export.ts has no cut of `change_log`, archives with such rows were made: it becomes 2, with its case and a DECISIONS line. Else it stays 1. `Export:` says what was found.
3. **Readings on the repaired source**, one after another, nothing beside them: `node tools/kpi/personal.mjs --only KUP6,KUP7 --gate`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`. K1's suite has a limit of 240 s that `main` itself passes at times: write the number, never raise it.

`For the chain session:` holds the final names for TAS6 and TUP6, what each open track has to join, and anything only it can settle; and, while TUP1 is not in `main`: its branch writes personal rows of the change feed and needs both `change_log` lines of the export (`ABOUT_PERSONAL.feed`, `ROWS_KEPT_OUT`) too.

4. **Left open by TUP2S06's review** (autobuild/reports/TUP2S06.review.md, "For TUP2S09"), each repaired with a case or answered in the report with its reason: no log says why staff asked for one person's values; `personalData.export` looks for an open restore but not under the lock `tenants.export` holds; the staff API marks no answer `no-store`, and this one holds private notes.

## Done when

- `node autobuild/steps/tup2-checks.mjs cases packages/server/test/personal/fields-attacks.test.ts 'own fields attack=20'` passes
- `pnpm test packages/server/test/personal packages/records/test/model packages/db/test/personal-fields-table.test.ts packages/db/test/personal-values-table.test.ts packages/server-admin/test/personal-data.test.ts packages/runtime/test/personal tools/checks/test/personal-tables.test.ts` passes
- KUP6, KUP7, K1 and K2 pass with `--gate`; `node autobuild/steps/tup2-checks.mjs whole TUP2S08 TUP2S09` passes after the review
- `git diff --name-status HEAD -- packages/db/migrations` shows new files 4722 to 4729 or nothing
- typecheck, then lint, then check pass; the report has the lines named in the gate note

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests. (2) Plant the faults below and one of your own in the code, one at a time; a named test or check must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what is small, with a case that was red before; a larger one goes back with its case. Run typecheck, lint, check only when you changed a file they cover: the gate runs them after you. (5) `autobuild/reports/TUP2S09.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`, `Verdict:` (`Verdict: approve`, or what must change first); then each finding with its severity and what you changed, or what must change first.
Faults: `getMany` skipped for a page of ids; `ownRows` by tenant alone in one statement of each of the three files; the tenant left out in person.ts; the lock of the record left out of `set`; the sweep's second look with the access of the run; `markPersonal` last; the staff procedure's row written after the reading; own values under a `records` key in the client; one line taken out of the canary's list.
**This is the independent review of the track (docs/REQUIREMENTS.md section 12: tenant isolation and permissions).** Read the whole range, `git diff origin/main...HEAD`, every product file whole, not this step alone, and form your own list of attacks before you read a report. The merge waits for your verdict.
- Every line that names one of the two tables, person.ts first, then export.ts, personal-data.ts, fields-sweep.ts, values.ts, fields.ts. Whose rows, by what, under which lock?
- The order "re-check, then read" on every path to a value. Can a record out of reach, or whether it exists, be told from any answer, status, time by class of statement, or error?
- `exportUser` and `personalOnRecord` have their first importers: is each needed, and is the check's list exactly that?
- The canary's list of ways out and its `LEFT_OUT`: what is missing? Attack cases 2, 3, 6, 12, 13 and 15 with inputs of your own. What does an admin with every grant learn? Not even a count.
- Explicit verdicts on: own fields and values in the full export and the number of `EXPORT_RULE`; the order of locks of TUP2S03 (user's row, record, values, fields) against forgetting, the sweep and T12I's form in a transaction; the pages of `personalData.export` and what their rows in the tenant's log tell; no hook in the restore's swap; clause 6.18; the third exception of the staff API.
- A small finding you repair with a case; a larger one goes back with its case.

## Out of scope

- New behaviour, documents (TUP2S10), the merge of `main`, the pull request.
