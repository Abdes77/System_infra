# TUP3S02 · The table `personal_pages`, the part `pages` and the removal of a page

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md`, difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and looks for the line `Verify:` in the exact form below. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then detached: `mkdir -p .tmp; setsid nohup bash -c 'echo $$ > .tmp/TUP3S02-verify.pid; s=$SECONDS; pnpm verify > .tmp/TUP3S02-verify.log 2>&1; echo "VERIFY-END exit $? in $((SECONDS-s)) s" >> .tmp/TUP3S02-verify.log' >/dev/null 2>&1 & sleep 2`
2. Wait with one background command (`run_in_background`, `timeout: 7200000`), never in the foreground: `until grep -q '^VERIFY-END' .tmp/TUP3S02-verify.log || ! kill -0 "$(cat .tmp/TUP3S02-verify.pid)" 2>/dev/null; do sleep 20; done; grep '^VERIFY-END' .tmp/TUP3S02-verify.log || echo 'VERIFY-GONE'`. Read the log once, when it has ended (40 to 90 minutes). `VERIFY-GONE` is no result: find out why, and run again.
3. `exit 0`: write the line `Verify: exit 0 in <n> s, covers TUP3S01 and TUP3S02`, exactly so. Else find the failing test, repair the cause and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the verify once more; red again: `STATUS: BLOCKED` with both logs. Never close over a failing test.
This run is also the whole run of TUP3S01, whose reports say it has not run yet. When it is red because of one of them: the smallest repair of the cause, in that step's own files, with a test that was red before; name it in your report on a line `Repaired from <step>:` (file, cause, test). The reviewer reads each such line. A cause that needs more than that: `STATUS: BLOCKED`.

Machine: 4 CPUs, 15 GB. Slow commands that do not depend on each other run at the same time, at most two or three: put all named test files with a database into one `pnpm test` call (vitest shares them out safely) and run lint or tests without a database beside it. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. Nothing at all runs beside a full verify. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and measures work (statements, rows, calls), not time, wherever it can.
Report (`autobuild/reports/TUP3S02.md`, the form of `autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, with no bullet and no bold, the content on the same line. `Rule 14:` says what was looked for and reused (RULES.md rules 14 and 15). No private detail, account name or model name in reports, code or documents. No process you started runs when you finish; you never commit or push.

## Outcome

A user's own pages have a table that only their owner's code path reaches. The start of the app names them (id, title, position, never the screen); a leaver's and an erased person's are deleted whole; deletion, restore and export of a workspace are decided and proven. No procedure yet.

## Read

- autobuild/SPEC.md: "Rules that hold for every step", Q47.301, Q47.305; docs/design/part-47.md sections 4 and 9
- docs/HOWTO.md: "Add a part of the personal layer" (whole), "Add a tenant table", "Add a migration"
- packages/db/migrations/tenant/4700_personal_users.sql, 4640_shared_screens.sql; `personalUsers` and `sharedScreens` in packages/db/src/schema/tenant.ts; packages/db/src/personal.ts; packages/db/src/tenant-tables.ts (`TENANT_TABLES`, `UNEXPORTED_PERSONAL_TABLES`)
- packages/server/src/personal/: parts.ts, parts/pages.ts, forget.ts, load.ts, batch.ts; packages/config/src/personal/limits.ts
- tests to follow: packages/db/test/personal-users-table.test.ts; packages/server/test/personal/sweep-support.ts, forget.test.ts, world.test.ts
- packages/server-admin/src/restore/versions.ts (`REMOVALS`); packages/server-admin/test/restore/record-version.test.ts lines 180 to 335 and 620 to 800, swap-support.ts (`VERSIONED`); packages/server-admin/src/lifecycle/export.ts lines 8 to 60 and 280 to 341 (`tablesLeftOut`, `leftOut`)

## Owns

- packages/db/migrations/tenant/4730_personal_pages.sql; the table's lines in packages/db/src/schema/tenant.ts, packages/db/src/tenant-tables.ts, packages/db/test/tenant-rows.ts, client-role.extras.json, tenant-tables.test.ts (counts)
- packages/server/src/personal/pages.ts (new), packages/server/src/personal/parts/pages.ts
- packages/server-admin/src/restore/versions.ts and test/restore/swap-support.ts (one line each), test/restore/record-version.test.ts (seed and removal of a page), cases in test/export-delete/
- packages/server/test/isolation/world.ts and isolation-inputs/types.ts (pages of each world's owner), **packages/server/test/personal/world.test.ts**
- packages/db/test/personal-pages-table.test.ts, packages/server/test/personal/pages-part.test.ts (new); docs/DECISIONS.md: lines `- TUP3S02:` under a new heading `## Final build, track TUP3`
- docs/OPEN_QUESTIONS.md: the one point C47-7, a named exception to RULES.md (which keeps steps out of that file), ordered by the chain session
- to repair only (gate note): the files of TUP3S01

## Interfaces

**Table** `tenant.personal_pages`: `tenant_id`, `id`, `user_id`, `title` text, `screen` jsonb, `position` int, `version` int default 1, `command_id` uuid, `created_at`, `updated_at`; key `(tenant_id, id)`; unique `(tenant_id, user_id, command_id)`; index `(tenant_id, user_id, position)`; `tenant_fn.protect`, no other policy, no foreign key, no trigger.
- Named checks: title 1 to 120 characters, `position >= 0`, `octet_length(screen::text) <= 65536` (`personal_pages_screen_size`). The limit people meet is 32,768 bytes (`PERSONAL_LIMITS.pageBytes`, TUP3S03); `jsonb::text` puts a space behind each colon and comma, so the same page is longer there, as `shared_screens` has it. One DECISIONS line.
- Restore kind `restore`. `personal_pages` → `user_id` is already in `OWNER_COLUMN` and in the check. `MOVE_POLICIES` (`packages/db/src/copy/policies.ts`) does not exist while track TS6D is not in `main`: look again; when it is there, the entry is `whole`.

The user is only ever the one `personalCaller` answers; no input names a user. Every statement on the table stands in `packages/server/src/personal/` and takes `ownRows(table, who)` or `ownColumns(table, who)` of `@erp/db` in a hole (their parameters are `$1`, `$2`); the check `personal-tables` refuses anything else (a variable named `personalPages` counts as the table too), and any mention of the table outside that folder, the lists of `packages/db`, the migration and `tools/kpi/personal/`.

**`packages/server/src/personal/pages.ts`**, every function takes `who: PersonalUser` and never a request's context:
- `ownPages(tx, who)` → `{ id, title, position }[]` by position, then id; the column `screen` is not selected.
- `forgetPages(tx, who)` → `{ read, deleted }`: at most `PERSONAL_LIMITS.batchRows` keys `order by id for update`, then exactly those deleted; the caller compares the numbers. It does not call `markPersonal` (forget.ts holds the row at the end).
- `removeOwnPage(db, actor, who, id)`: one `commitChange`; the row `for update`; nothing found: the record store's `NotFoundError`, and nothing written. After the last page the mark goes off with a second `markPersonal(..., false)`.
- **`markPersonal(tx, who, 'pages', on)` is the FIRST write of every change of this part**, also when the mark stands already (board orders 339, 539 and 970; `packages/db/src/personal.ts`): it takes the lock of the user's row. Later than another write it deadlocks with forgetting; left out, an erasure can miss rows.
- **One order of locks:** whoever changes or deletes more than one of a user's page rows first reads them `order by id for update`. The batches of forgetting hold no lock of the user's row, so without one order they and a renumbering wait on each other.
- What a change leaves behind (design D11): audit action `personal.changed`, object `{ kind: 'personal', id: <user id> }`, detail `{}`; one event of topic `personal.changed`, payload `{ userId }`, `feed: { subject: 'personal', userId }`. No record, type, field, page id, label, title or value in the audit row, the event, a log line or an error. **One exception, decided here:** the entry of a removal has the detail `{ version: <the row's last version> }`. A restore must never bring a page back under a number a browser may still hold, and `REMOVALS` reads it from the entry (`personal_pages: 'personal.changed'`, the key without quotes: the check lets no string in that file name a personal table). It is a count that names no page, and the workspace's log and export leave every `personal.changed` row out (`hiddenFromTenant`). `forgetPages` leaves no number: whoever is forgotten left 30 days ago or is erased. One DECISIONS line.

**The part** (`parts/pages.ts`): `load` answers `ownPages`, `own(loaded)` → `{ pages: [{ id }] }`, `forget`; no `sweep`. The start of the app does one statement more for a user with the mark, none for others.

**Export: own pages stay out, and it says so.** The exporter takes every table of the catalog by itself, so the omission is a named entry: `personal_pages` in `UNEXPORTED_PERSONAL_TABLES`, with its reason in the comment there (whoever gets the company's archive must not learn of a colleague's pages; a page holds a layout and the person's own texts, no company data). The archive's `manifest.json` then names `{ table: 'tenant.personal_pages', column: null }` under `leftOut`, the same for every workspace; a case asserts that line, and that no entry, no title and no sentinel of a page is in the archive.
- It is a default, not the owner's answer: a DECISIONS line that says so, and **C47-7** in docs/OPEN_QUESTIONS.md right behind C47-6, in the form of C47-4: "Do pages people made for themselves belong in the company's full download?" Default: no, they stay private to the person; they can still be given to that person if they ask what is stored about them; easy to change later. The list of open points in line 11 of that file, with its count, is brought up to date.
- Later, track TUP2's staff procedure `personalData.export` may give one person their own pages: it gets its `PersonalUser` from the maker `exportUser` and reads through this file. The functions here take `who` alone, so that works; build nothing extra. One DECISIONS line.

**Still reached** (line `Reached by:`, one named test each; use one that walks the catalog or `TENANT_TABLES` when a row of `personal_pages` really stands in its world, else add the row): the deletion of a workspace (`export-delete.test.ts`, "deletes A completely"), the restore (`swap.test.ts`, `other-tenants.test.ts`: a page of the point is back), forgetting a person (`pages-part.test.ts`).

**World:** each world's owner gets two pages whose title and screen carry the sentinel (`personalPageId`, `sparePersonalPageId`) and the mark `has_pages`. `world.test.ts` sets `has_pages` to show that the fingerprint sees a change; it is set by then, so the statement sets `has_fields = true` instead and expects `has_layout` and `has_pages` as they stand; the assertion on the fingerprint stays as it is, and a second one does the same for a title of `personal_pages`.

Tests: the table's (titles start `personal_pages`: columns, key, unique, index used, policy, another tenant, each check just below and above); the part's (titles start `pages part`: load without the screen, counted statements, order; a colleague's and another tenant's not there; `own`; forget of 30 pages with a page written meanwhile; removal: last and not last, unknown, a colleague's id, audit row, event; removal and forgetting at the same moment, 20 rounds, no deadlock); a removed page comes back from a restore above its last number.

## Done when

- `pnpm db:migrate` twice exits 0, and `node tools/checks/personal-tables.mjs` passes unchanged
- `pnpm test packages/db/test/personal-pages-table.test.ts packages/db/test/tenant-tables.test.ts packages/server/test/personal/pages-part.test.ts packages/server/test/personal/load.test.ts packages/server/test/personal/forget.test.ts packages/server/test/personal/world.test.ts packages/server/test/export/export-secrets.test.ts` passes
- `pnpm test packages/server-admin/test/restore/record-version.test.ts packages/server-admin/test/restore/swap.test.ts packages/server-admin/test/restore/other-tenants.test.ts packages/server-admin/test/export-delete` passes, no old case changed but for its lists
- `pnpm test:contract packages/db/test/contract packages/server/test/isolation/tables.test.ts packages/server/test/isolation/whole.test.ts` passes
- typecheck, then lint, then check pass; the report has the lines `Rule 14:`, `Export:`, `Restore:`, `Reached by:`
- C47-7 stands in docs/OPEN_QUESTIONS.md, and the whole run gave `Verify: exit 0 in <n> s, covers TUP3S01 and TUP3S02`

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests, together where the gate note allows it. (2) Plant the faults below and one of your own in the code, one at a time; a test must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what you find when it is small, with a test; run typecheck, lint, check, K1 or K2 only when you changed a file they cover (the gate runs them all after you anyway). (5) `autobuild/reports/TUP3S02.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`; then each finding with its severity and what you changed, or what must change first.
Faults: `markPersonal` behind the delete (the race must go red); `ownRows` replaced by the tenant alone (the check and a case); the screen in `load`; `forgetPages` without `for update`; the version left out of the entry; the table taken out of `UNEXPORTED_PERSONAL_TABLES`.
Read each `Repaired from TUP3S01:` line with its test. Ask besides: can anything a tenant's admin reads (log, archive, a restore's counts) tell that a colleague has a page?

## Out of scope

- Procedures, `checkScreen`, `trimScreen` (TUP3S03, TUP3S04); a sweep; a change of makers.ts, caller.ts, load.ts, forget.ts or the check; an export of one person's pages.
