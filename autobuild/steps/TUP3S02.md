# TUP3S02 · The table `personal_pages`, the part `pages` and the removal of a page

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md`, difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and looks in your report for a line that begins `Verify: exit 0`. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then detached, in one command: `mkdir -p .tmp && rm -f .tmp/TUP3S02-verify.log && setsid nohup bash -c 's=$SECONDS; pnpm verify > .tmp/TUP3S02-verify.log 2>&1; echo "VERIFY-END exit $? in $((SECONDS-s)) s" >> .tmp/TUP3S02-verify.log' >/dev/null 2>&1 &`
2. Do not wait in the foreground. Start one command in the background that ends when the run does: `until grep -q '^VERIFY-END' .tmp/TUP3S02-verify.log; do sleep 20; done; tail -n 1 .tmp/TUP3S02-verify.log`, and read the log once, when it has ended (40 to 90 minutes).
3. `exit 0`: write the line `Verify: exit 0 in <n> s` with its `<n>`. Else find the failing test, repair what this track caused and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the verify once more; red again: `STATUS: BLOCKED` with both logs. Never close over a failing test.

What may stand in for your run, only when the orchestrator says so: GitHub's run on the track's one draft pull request, every job green on the pushed head (`Verify: exit 0 (GitHub run <id>, head <sha>, every job green)`), or one run shared by steps that change different files, on the commit that holds them all (`Verify: exit 0 (shared run with <step>, commit <sha>, <n> s)`).

Machine: 4 CPUs, 15 GB. Split slow commands that do not depend on each other into two or three parts at once, but never **start** two commands at the same moment that make the databases (`pnpm db:setup`, every `tools/verify.mjs --only ...`, tests with a database, `tools/kpi/*`): both create them and one fails. Run typecheck, then start the next once the first prints its own output. Nothing at all runs beside a full verify. No limit is raised; no test or check is removed, skipped, retried or loosened. Tests are named by file. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and measures work (statements, rows, calls), not time, wherever it can.
Report (`autobuild/reports/TUP3S02.md`, the form of `autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, with no bullet and no bold. `Rule 14:` says what was looked for and reused (RULES.md rules 14 and 15). No private detail, account name or model name in reports, code or documents. No process you started runs when you finish; you never commit or push.

## Outcome

A user's own pages have a table that only their owner's code path reaches. The start of the app names them (id, title, position, never the screen), a leaver's and an erased person's are deleted whole, a restore and an export are decided. No procedure yet.

## Read

- autobuild/SPEC.md: "Rules that hold for every step", Q47.301, Q47.305; docs/design/part-47.md sections 4 and 9
- docs/HOWTO.md: "Add a part of the personal layer" (whole), "Add a tenant table", "Add a migration"
- packages/db/migrations/tenant/4700_personal_users.sql, 4640_shared_screens.sql; packages/db/src/schema/tenant.ts (`personalUsers`, `sharedScreens`); packages/db/src/personal.ts; packages/db/src/tenant-tables.ts (`TENANT_TABLES`, `UNEXPORTED_PERSONAL_TABLES`)
- packages/server/src/personal/: parts.ts, parts/pages.ts (the empty part you fill), forget.ts, load.ts, batch.ts, sweep.ts; packages/config/src/personal/limits.ts; packages/api-contract/src/schemas/personal.ts
- packages/db/test/personal-users-table.test.ts (the model of the table's test), packages/server/test/personal/sweep-support.ts, load.test.ts, forget.test.ts
- packages/server-admin/src/restore/versions.ts (`REMOVALS`), packages/server-admin/test/restore/record-version.test.ts lines 180 to 335 and 620 to 800, packages/server-admin/test/restore/swap-support.ts (`VERSIONED`)

## Owns

- packages/db/migrations/tenant/4730_personal_pages.sql; the lines of the table in packages/db/src/schema/tenant.ts, packages/db/src/tenant-tables.ts, packages/db/test/tenant-rows.ts, packages/db/test/client-role.extras.json, packages/db/test/tenant-tables.test.ts (the counts)
- packages/server/src/personal/pages.ts (new), packages/server/src/personal/parts/pages.ts
- packages/server-admin/src/restore/versions.ts (one line of `REMOVALS`), packages/server-admin/test/restore/swap-support.ts (one line), record-version.test.ts (the seed and the removal of a page), packages/server-admin/test/export-delete/ (cases)
- packages/server/test/isolation/world.ts and packages/server/test/isolation-inputs/types.ts (a page of each world's owner)
- packages/db/test/personal-pages-table.test.ts, packages/server/test/personal/pages-part.test.ts (new); docs/DECISIONS.md: lines `- TUP3S02:` under a new heading `## Final build, track TUP3`

## Interfaces

**Table** `tenant.personal_pages`: `tenant_id`, `id`, `user_id`, `title` text, `screen` jsonb, `position` int, `version` int default 1, `command_id` uuid, `created_at`, `updated_at`; key `(tenant_id, id)`; unique `(tenant_id, user_id, command_id)`; index `(tenant_id, user_id, position)`; `tenant_fn.protect`, no other policy, no foreign key, no trigger.
- Named checks: title 1 to 120 characters, `position >= 0`, `octet_length(screen::text) <= 65536`. The limit people meet is 32,768 bytes (`PERSONAL_LIMITS.pageBytes`, judged on the JSON the server stores, TUP3S03); `jsonb::text` puts a space behind each colon and comma, so the same page is longer there. That is why `shared_screens` has 65,536 too. One DECISIONS line.
- Restore kind `restore`. `personal_pages` → `user_id` is already in `OWNER_COLUMN` and in the check.
- `MOVE_POLICIES` (`packages/db/src/copy/policies.ts`) does not exist while track TS6D is not in `main`. Look again; when it is there, the entry is `whole`.

The user is only ever the one `personalCaller` answers; no input names a user. Every statement on the table stands in `packages/server/src/personal/` and takes `ownRows(table, who)` or `ownColumns(table, who)` of `@erp/db` in a hole (their parameters are `$1`, `$2`); the check `personal-tables` refuses anything else (a variable named `personalPages` counts as the table too), and any mention of the table outside that folder, the lists of `packages/db`, the migration and `tools/kpi/personal/`.

**`packages/server/src/personal/pages.ts`**, every function takes `who: PersonalUser`:
- `ownPages(tx, who)` → `{ id, title, position }[]` by position, then id; the column `screen` is not selected.
- `forgetPages(tx, who)` → `{ read, deleted }`: keys `for update`, at most `PERSONAL_LIMITS.batchRows`, then exactly those deleted; the caller compares the two numbers. It does not call `markPersonal` (forget.ts holds the row).
- `removeOwnPage(db, actor, who, id)`: one `commitChange`; the row `for update`; nothing found: the not-found error of the record store (`NotFoundError`), and nothing written. A last page removed sets the mark off with a second `markPersonal(..., false)`.
**`markPersonal(tx, who, 'pages', on)` is the FIRST write of every change of this part**, also when the mark stands already (board orders 339, 539 and 970; `packages/db/src/personal.ts`): it takes the lock of the user's row. Later than another write it deadlocks with forgetting; left out, an erasure can miss rows.

What a change leaves behind (design D11): audit action `personal.changed`, object `{ kind: 'personal', id: <user id> }`, detail `{}`; one event of topic `personal.changed`, payload `{ userId }`, `feed: { subject: 'personal', userId }`. No record, type, field, page id, label, title or value in the audit row, the event, a log line or an error.
**One exception, decided here:** the entry of a removal has the detail `{ version: <the row's last version> }`. A restore must never bring a page back under a number a browser may still hold, and `REMOVALS` reads that number from the entry (`personal_pages: 'personal.changed'`). Write the key there without quotes: the check `personal-tables` lets no string in that file name a personal table. It is a count that names no page, and the workspace's own log and export leave every `personal.changed` row out (`hiddenFromTenant`). `forgetPages` leaves no number: whoever is forgotten has left 30 days ago or is erased. One DECISIONS line.

**The part** (`parts/pages.ts`): `load` answers `ownPages`, `own(loaded)` → `{ pages: [{ id }] }`, `forget`; no `sweep`. parts.ts does not change. The start of the app does one statement more for a user with the mark, none for others.

**Export:** `personal_pages` goes into `UNEXPORTED_PERSONAL_TABLES`: whoever gets the company's archive must not learn of a colleague's pages (design D14). REQUIREMENTS section 21 and C47-4 put own *fields* into the full export and say nothing of pages. One DECISIONS line that says so and that the owner can turn it round; the line `Export:` in the report.

**World:** each world's owner gets two pages whose title and screen carry the sentinel (`personalPageId`, `sparePersonalPageId`) and the mark `has_pages`; TUP3S03 uses the ids.

Tests: the table's (titles start `personal_pages`; as the model: columns, key, unique, index used, policy, another tenant, each check just below and above); the part's (titles start `pages part`: load without the screen, by its own statement count; order; a colleague's and another tenant's not there; `own`; forget of 30 pages with a page written meanwhile; removal: last and not last, unknown, a colleague's id, the audit row, the event; removal and forgetting at the same moment, 20 rounds, no deadlock); restore: a removed page comes back above its last number.

## Done when

- `pnpm db:migrate` twice exits 0, and `node tools/checks/personal-tables.mjs` passes unchanged
- `pnpm test packages/db/test/personal-pages-table.test.ts packages/db/test/tenant-tables.test.ts packages/server/test/personal/pages-part.test.ts packages/server/test/personal/load.test.ts packages/server/test/personal/forget.test.ts packages/server/test/personal/world.test.ts packages/server/test/export/export-secrets.test.ts` passes
- `pnpm test packages/server-admin/test/restore/record-version.test.ts packages/server-admin/test/export-delete` passes, no old case changed but for its lists
- `pnpm test:contract packages/db/test/contract packages/server/test/isolation/tables.test.ts packages/server/test/isolation/whole.test.ts` passes
- typecheck, then lint, then check pass; the report has the lines `Rule 14:`, `Export:`, `Restore:` and `Verify:`

## For the reviewer

You did not see the work. A review that ran nothing is done again. (1) Run the commands under "Done when", except the full verify: a reviewer never runs a whole run. (2) Plant the faults below and one of your own in the code, one at a time; a test must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) `autobuild/reports/TUP3S02.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`. (5) Repair what you find when it is small, run the named tests of what you touched, and say so; else first line of the verdict: what must change.
Faults: `markPersonal` behind the delete (the race must go red); `ownRows` replaced by the tenant alone (the check and a case); the screen in `load`; `forgetPages` without `for update`; the version left out of the entry; the table taken out of `UNEXPORTED_PERSONAL_TABLES`.
Ask besides: can anything a tenant's admin reads (log, archive, a restore's counts) tell that a colleague has a page?
## Out of scope

- Procedures, `checkScreen`, `trimScreen` (TUP3S03, TUP3S04); a sweep; a change of makers.ts, caller.ts, load.ts, forget.ts or the check.
