# TUP5S06 · The audit log keeps quiet

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md` difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 
`node autobuild/steps/tup5-checks.mjs verified TUP5S06`, which holds your full run to the source tree as it is, and `... reviewed TUP5S06`, which judges the review's report once there is one. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then, detached: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S06 >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s, tree <hash>`: `for i in $(seq 1 8); do tail -n 1 .tmp/TUP5S06-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUP5S06-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report. Else find the failing test in the log, repair what this track caused, and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the
   verify once more; fails it again, write `STATUS: BLOCKED` with the runs. A step is never closed over a failing test. On a retry first run `... verified TUP5S06`: when it passes, the last run still holds.

Nothing else runs beside a verify. No limit is raised, no test removed, skipped, retried or loosened. Tests that use the database run one command at a time. Report labels (`Rule 14:` and the others) stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.
Every test you add makes its own tenants and grants its own feature keys, and passes alone and in any order.

## Outcome

A tenant's admin does not learn from the audit log or its export that, when or how often a colleague changed their own app. Staff still see every row. Nothing writes such a row yet; the rule stands before the first one.

## Read

- autobuild/SPEC.md: Q47.14 and "What a change leaves behind"; docs/design/part-47.md D11 and rows 3 and 17 of section 9
- packages/db/src/logs.ts lines 540 to 719; packages/server/src/procedures/audit.ts lines 270 to 336; packages/server/src/routes/audit-export.ts; packages/server-admin/src/procedures/audit.ts lines 1 to 110
- `grep -rn "readAuditPage\|auditListQuery\|auditItems" packages tools --include=*.ts --include=*.mjs`: all callers
- packages/server/src/procedures/audit.ts lines 68 to 80 and 197 to 251 (`COUNTS_OF_ALL`, `auditDetails`), packages/server-admin/src/restore/swap.ts lines 240 to 267 and 388 to 402, packages/server-admin/src/restore/engine.ts lines 213 to 250 and 608 to 620
- packages/db/test/logs/reader.test.ts, packages/server/test/isolation/audit-log.test.ts (setup), packages/server/test/procedures/audit.test.ts, audit-export.test.ts, packages/server-admin/test/logs/logs.test.ts lines 380 to 410 (they call with four arguments)

## Owns

- packages/db/src/logs.ts; packages/server/src/procedures/audit.ts (`auditItems`, `auditDetails`), packages/server-admin/src/procedures/audit.ts, packages/server-admin/src/restore/engine.ts (`reportTotals` and its use for `tenant.restore.previewed`)
- packages/db/test/logs/quiet.test.ts, packages/server/test/personal/audit-quiet.test.ts, packages/server-admin/test/logs/quiet.test.ts (new)
- docs/DECISIONS.md: `- TUP5S06:` lines under `## Final build, track TUP5` (make the heading when it is not there yet)

## Do not change

The `protect` list and every existing test of the log: they pass unchanged. No index and no migration.

## Interfaces

Names are **final**: TUP1 to TUP4, TAS1, TAS6 and T12H rely on `hiddenFromTenant` and `reader`.

The spec (Q47.14): "One predicate, `hiddenFromTenant` in `packages/db/src/logs.ts`, says which rows a tenant's admin does not get: (1) action `personal.changed`; (2) every row another part writes about a `personal.*` procedure, whatever its action, known by the member `procedure` of its detail (`detail->>'procedure'` starts with `personal.`; part 46's
`ai.action_confirm`, `ai.action_auto`, and what else TAS1 writes), except `personal.admin.reset`, `personal.pages.share` and `personal.pages.unshare`. A row without that member is an ordinary row and stays (`coalesce(…, '')`: a null must not drop it; a case). `readAuditPage` applies it **in the query** when asked with
`reader: 'tenant'`, which `auditItems` always does; so neither rows, page sizes, the cursor nor a filter by person or action tell an admin when, how often or on which type a colleague wrote. The staff list asks with `reader: 'staff'` and still has every row; when T12H lets staff read the tenant's own list under a grant, that reading asks with
`'staff'` too, a support sign-in as a member with `'tenant'`." "`personal.reset`, `personal.shared`, `personal.unshared` stay visible."

- `hiddenFromTenant(alias): string`, the SQL condition under which a row is hidden, for `where not (…)`. No value of a request enters it. It never answers null: an `action` cannot be null, `detail` can, `detail` can be an array or a text, and `procedure` can be a number or an object: a case for each.
- **`AuditReader = 'tenant' | 'staff'`**, given as a fifth, optional argument `{ reader }` to `auditListQuery` and `readAuditPage`, **`'tenant'` when absent**: existing callers and tests keep their four arguments and a caller that forgets is closed. `auditItems` names `'tenant'` and the staff procedure `'staff'`, both in words.
- The condition goes into the shared list `where` of `auditListQuery`, so that both branches of its union (with and without the date bounds) carry it, in the old and the new log table.
- Export neither function newly from the package's entry point: other packages reach the rule only through `reader`. So packages/db/src/index.ts and exports.test.ts stay (a type export of `AuditReader` is fine).
- In a support session `audit.list` is the tenant's reading: `'tenant'`.
- **Ordinary rows that count personal ones.** A restore of the workspace writes `tenant.restore.applied` (object kind `tenant_restore_run`) with counts by table and set-aside events by topic; an admin who may read every type sees them. `auditDetails` cuts such a row for **every** tenant reader, list and export: the members `personal_*` of `tables` go, the members
  `personal.*` of `outbox.byTopic` go, and `outbox.setAside` is lowered by what went, so that the difference of total and sum gives nothing away; a row without such members is answered as before (packages/server/test/procedures/audit.test.ts line 1064 stays green). swap.ts does not change and staff read the row whole: the name of a table in the
  members `tables` tells nothing, its number does. The preview's row `tenant.restore.previewed` holds only sums, which no reader can cut: there engine.ts writes the tenant's row with `reportTotals(report, { forTenant: true })`, which leaves the rows of `personal_*` tables out of `removed`, `added`, `kept` and the `personal.*` topics out of `setAside`, while `tables`
  keeps counting tables; the staff row keeps the full sums. Look for further rows whose detail counts by table or topic (`grep -rn "byTopic\|tables:" packages/*/src --include=*.ts`) and say for each in the report under `Callers:`.
- "10,000 hidden rows in front of a page do not make it slower than 200 ms at p95": prove here that the plan reads the index `(tenant_id, at, id)` and scans no table in sequence (`explain (format json)`, as the neighbours in packages/db/test/logs do), and take one reading by hand (10,000 hidden rows in front, 50 readings) for the
  report. TUP5S08a measures it as `QUIET` in the KPI runner. Miss it now and the step is not done.
- Rule 14: the one reader of the log is reused; no second list.

**Tests.** db quiet.test.ts titles start `quiet rule` (each row kind above, hidden and kept; the two branches; both log tables through `useTestLogFlag`) and `quiet plan`. audit-quiet.test.ts titles start `quiet list` and `quiet export`, through the API as an admin with `audit.log`: without a filter, by person, by action (`personal.changed` typed into the
filter gives an empty page), by object kind, by dates; a page of 50 with hidden rows between is 50 long; the cursor walks over them; a row as TAS1 writes it (action `ai.action_confirm`, detail with `procedure: 'personal.fields.create'`); rows as the sweep writes them (object id `sweep` and `erasure`, detail `did`: write them with `commitChange`; TUP5S07
repeats the case with the real sweep); a support session; a restore's row with `personal_users` and `personal.swept` in it, in the list and in the export (members gone, `setAside` equal to the sum of what is left). server-admin quiet.test.ts titles start `quiet staff` (every one of these rows is there, the restore's whole) and `quiet totals`
(`reportTotals` for the tenant and for staff, with and without personal rows).

## Done when

- `node autobuild/steps/tup5-checks.mjs cases packages/db/test/logs/quiet.test.ts 'quiet rule=9' 'quiet plan=1'` passes
- `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/audit-quiet.test.ts 'quiet list=9' 'quiet export=3'` and `... cases packages/server-admin/test/logs/quiet.test.ts 'quiet staff=3' 'quiet totals=2'` pass
- `pnpm test packages/db/test/logs packages/server/test/procedures/audit.test.ts packages/server/test/procedures/audit-export.test.ts packages/server-admin/test/logs/logs.test.ts packages/server-admin/test/logs/restore-both.test.ts packages/server-admin/test/audit-usage packages/server-admin/test/restore/dry-run.test.ts packages/server-admin/test/restore/swap.test.ts` passes with no old case changed
- `ERP_CONTRACT=1 pnpm exec vitest run packages/server/test/isolation/audit-log.test.ts` passes
- `node autobuild/steps/tup5-checks.mjs surface` passes; the report has the lines `Rule 14:`, `Callers:`, `Quiet p95:` and `Verify:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run every command under "Done when" that judges this step (not the full verify). (2) Plant the faults below, and one of your own, in the code; see a test go red for each; one that stays green is a finding: add the
missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each changed or new exported function to **all** its callers (`grep -rn`). (4) Write into your report, each at the start of a line with its content on the same line: `Ran:` (the commands and their results), `Planted:` (each fault and the case that went
red), `Callers:`, `Read:` (the files read whole). `node autobuild/steps/tup5-checks.mjs reviewed TUP5S06` checks these lines. (5) If you changed only test files (`*.test.ts`, `*.test.tsx` under a `test/` folder) or documents (`docs/**/*.md`), the builder's full run counts on: run the changed test files and name each by its full path on the line `Ran:`; the gate runs them once more. Any other change (under `src`, a migration, a tool, a helper or a row file under `test/`): run steps 1 and 2 of the gate note again, alone, and write the new `Verify:` line in your report.
Faults to plant: the `coalesce` removed (ordinary rows without `procedure` vanish: a case must go red); the condition in one branch only; `auditItems` asking with `'staff'`; the filter applied after the page was read; `setAside` not lowered; `reportTotals` without its option for the tenant's row. Look for every other way an admin of a tenant reads audit rows (record history, `auditDetails`, `requestId`, counts, usage, exports,
the change feed) and say for each whether a `personal.changed` row can show. Does the time an empty filtered page takes tell anything worth naming?

## Out of scope

- Writing any such row, T12H's reading, the tenant's full export (`tenants.export` contains the rows: decided in the design).

## After the merge of main (24 December 2026, commit aaffa6cca; this wins over the text above)

packages/db/src/logs.ts has a new reader, `auditPartRows` (staff archive only, reads every row): judge it and name it under `Callers:`. `COUNTS_OF_ALL` in audit.ts gained `totals`, and the result of an applied restore gained `totals.marked`: check that neither carries a number of personal rows to a tenant reader.
