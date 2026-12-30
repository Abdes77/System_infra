# TUP5S02 · tenant.personal_users, the four feature keys, the limits, the KPI runner

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md` difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 
`node autobuild/steps/tup5-checks.mjs verified TUP5S02`, which holds your full run to the source tree as it is, and `... reviewed TUP5S02`, which judges the review's report once there is one. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then, detached: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S02 >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s, tree <hash>`: `for i in $(seq 1 8); do tail -n 1 .tmp/TUP5S02-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUP5S02-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report. Else find the failing test in the log, repair what this track caused, and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the
   verify once more; fails it again, write `STATUS: BLOCKED` with the runs. A step is never closed over a failing test. On a retry first run `... verified TUP5S02`: when it passes, the last run still holds.

Nothing else runs beside a verify. No limit is raised, no test removed, skipped, retried or loosened. Tests that use the database run one command at a time. Report labels (`Rule 14:` and the others) stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.
Every test you add makes its own tenants and grants its own feature keys, and passes alone and in any order.

## Outcome

The table that says which users have a personal layer exists and is isolated, restored and erased like every tenant table. The four feature keys exist and are off. The numbers of the part stand in one file. `node tools/kpi/personal.mjs` runs the measures later steps add.

## Read

- autobuild/SPEC.md: "Rules that hold for every step", Q47.3, Q47.11; docs/design/part-47.md section 4 ("Limits") and 14
- docs/HOWTO.md: "Add a migration", "Add a tenant table", "Add a feature key"
- The exemplar is `tenant.assistant_files` (track TAS9): `grep -rn "assistant_files\|assistantFiles" packages --include=*.ts --include=*.sql --include=*.json -l`; follow it file by file
- packages/db/test/tenant-tables.test.ts lines 60 to 170; packages/server/test/isolation/world.ts lines 580 to 600 and one call of `seedWorkflowRows` (line 1187)
- tools/kpi/lib.mjs, tools/kpi/logs.mjs lines 1 to 60 and `logRow` in tools/kpi/k3.mjs

## Owns

- packages/db/migrations/tenant/4700_personal_users.sql (new); packages/db/src/tenant-tables.ts, packages/db/src/schema/tenant.ts, packages/db/src/personal.ts (`markPersonal`), packages/db/src/index.ts
- packages/db/test: tenant-rows.ts, client-role.extras.json, tenant-tables.test.ts (the counts and their comment), write-path/exports.test.ts (`markPersonal`), personal-users-table.test.ts (new)
- packages/server/test/isolation/world.ts: **only** a row of the new table for every tenant of the world, through `seedWorkflowRows` and the row factory. `readFingerprint` and `fingerprint` stay as they are; they read the catalog and find the table by themselves
- packages/config/src/features.ts; packages/config/src/personal/limits.ts (new), packages/config/src/index.ts; packages/config/test/personal-limits.test.ts (new)
- the lists of keys no plan holds: packages/server/src/testing.ts (`TENANT_FEATURES` and its comment, ~line 89), packages/server/test/billing/support.ts (~line 45); packages/api-contract/test/contract.test.ts (the ordered list of feature keys, after `webhooks.core`)
- tools/kpi/personal.mjs (new), tools/kpi/test/personal.test.ts (new); docs/ARCHITECTURE.md (one **new** row in the table of tenant tables beside `offline_devices`, ~line 454; no existing row changes, `surface` refuses it); docs/DECISIONS.md (`- TUP5S02:` lines)

## Do not change

The `protect` list. No isolation test file but world.ts; no assertion of an existing test is loosened: the count of `restore` tables goes from 56 to 57 because there is one more.

## Interfaces

The names below are **final**: TUP1 to TUP4 and T12I build on `tenant.personal_users`, `markPersonal`, the four keys, the limits file and the KPI runner.

- **4700** (spec Q47.3): "`tenant.personal_users` (4700): `(tenant_id, user_id)`, `has_layout`, `has_fields`, `has_pages` boolean default false, `gone_since`, `swept_at` timestamptz null." Primary key `(tenant_id, user_id)`; an index `(tenant_id, swept_at nulls first, user_id)` for the
  sweep's walk; `select tenant_fn.protect('tenant.personal_users')`; the comment says what the row means and that a member without a row has no layer. No other policy, no foreign key.
- `TENANT_TABLES`: `personal_users: { restore: 'restore' }`. `packages/db/src/copy/policies.ts` (`MOVE_POLICIES`, track TS6D) does not exist in this branch (`ls packages/db/src/copy`): no entry; if a merge of `main` brought it, add `whole`.
- docs/HOWTO.md, "Add a tenant table", asks for a `restore` table with personal data that an erasure removes: `keep` or a replay hook. The hook is T12I's `privacy.erasures` (`REPLAY_REQUIRED` refuses a restore without it once the table `erasures` exists); it calls `forgetPersonalIn(tx, who)` of TUP5S07 inside the swap. Write this into your decisions line.
- client-role.extras.json: `"SELECT, INSERT, UPDATE, DELETE on tenant.personal_users"`.
- **`markPersonal(tx, who: PersonalUser, part: 'layout' | 'fields' | 'pages', on: boolean): Promise<void>`** in packages/db/src/personal.ts: "is called in the change of the part". One upsert through `ownColumns` and `ownRows`; it sets only the part's column, never `gone_since` or `swept_at`;
  the column comes from a closed map. A row whose three marks are false stays (the sweep and `forgetPersonal` handle rows).
  Its comment says: **every** change that writes a row of a part calls it, **as its first write** and also when the mark stands already, because the upsert takes the lock of the user's row that `forgetPersonal` waits on (TUP5S07); called after the part's own rows, the two would wait on each other (deadlock). So it is always `on conflict … do update`, never `do nothing` and never left out by a `where` (a case: a second call waits while another transaction holds the row).
- **Features** `personal.layout`, `personal.fields`, `personal.pages`, `personal.share`, after `webhooks.core`, each with a description that ends "off unless granted"; in no plan.
- **Limits** (`PERSONAL_LIMITS`, a frozen object, exported from `@erp/config`; the file imports nothing): 200 targets a user, 64 kB of layout in all, 30 own fields a record type and 100 in all, 16 kB of own values a record, 20,000 records a user, 30 own pages of 32 kB,
  50 grantees a page, 200 ids in `keepVisible`, **400** member ids in `offFor`, 200 users a sweep run, 500 rows a batch, 30 days before something lost is deleted. Each with a comment. kB is 1024 bytes.
  The spec says 500 for `offFor`; 500 ids are 19,501 bytes of JSON and the settings registry takes at most `MAX_VALUE_BYTES` 16,384 (packages/settings-registry/src/validate.ts): 400 ids are 15,601. No limit is raised; write the decision, and a second line: this step is built on opus, high although the spec's first table had sonnet, medium (COORDINATION section 13: database work across packages).
  `@erp/records` cannot import `@erp/config` (the dependency goes the other way), so TUP2 passes the numbers in, as design section 6 has it (`createPersonalValues({ …, limits })`). Write that too.
- **`node tools/kpi/personal.mjs [--only <id>[,<id>]] [--gate]`**: runs the measures of `tools/kpi/personal/*.mjs` (one file per KPI, named by its id in lower case, exporting `{ id, target, measure }`; `measure()` answers `{ value, pass, detail }`), one after the other, writes each with `writeReading` and
  `logRow` (step tag `stepTag`), exits 1 with `--gate` when one misses, and 1 for an unknown id or when nothing was measured. A measure that throws records nothing and exits 1. There is no measure yet; TUP5S08a and TUP1 to TUP4 add theirs. The root folder is a parameter for the test.
  The runner adds `; sources <hash>` to every `detail`, so that a reading of older code is known as such. The rule, which `node autobuild/steps/tup5-checks.mjs sources` follows too (both print the same): the files packages/db/src/logs.ts, packages/db/src/personal.ts, packages/server/src/jobs/personal-sweep.ts,
  packages/server/src/procedures/config.ts, packages/server/src/procedures/me.ts, tools/kpi/personal.mjs and every file under packages/config/src/personal/, packages/records/src/personal/, packages/server/src/personal/, tools/kpi/personal/, those that exist, sorted by path (`sort()` of JavaScript); for each `<path>\0<sha256 of its bytes, hex>\n`; of all that the sha256, the first 16 hex digits.

**Tests.** `personal-users-table.test.ts`, titles starting `personal_users`: defaults, primary key, one policy and forced row security, another tenant sees nothing, `markPersonal` on, off, twice, two parts, a second user of the tenant unchanged, a second call that waits for the row's lock. `tools/kpi/test/personal.test.ts`, titles starting `kpi personal`.

## Done when

- `node autobuild/steps/tup5-checks.mjs cases packages/db/test/personal-users-table.test.ts 'personal_users=9'` passes
- `node autobuild/steps/tup5-checks.mjs cases tools/kpi/test/personal.test.ts 'kpi personal=6'` passes
- `pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/write-path/exports.test.ts packages/config/test/personal-limits.test.ts packages/api-contract/test/contract.test.ts packages/server/test/billing` passes
- `ERP_CONTRACT=1 pnpm exec vitest run packages/db/test/contract packages/server/test/isolation/tables.test.ts packages/server/test/isolation/whole.test.ts` passes: these are what K1 asks of a new table
- `node autobuild/steps/tup5-checks.mjs surface` passes; the report has the lines `Rule 14:`, `K1 asks:` (each place the new table had to be named, and why) and `Verify:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run every command under "Done when" that judges this step (not the full verify). (2) Plant the faults below, and one of your own, in the code; see a test go red for each; one that stays green is a finding: add the
missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each changed or new exported function to **all** its callers (`grep -rn`). (4) Write into your report, each at the start of a line with its content on the same line: `Ran:` (the commands and their results), `Planted:` (each fault and the case that went
red), `Callers:`, `Read:` (the files read whole). `node autobuild/steps/tup5-checks.mjs reviewed TUP5S02` checks these lines. (5) If you changed only test files (`*.test.ts`, `*.test.tsx` under a `test/` folder) or documents (`docs/**/*.md`), the builder's full run counts on: run the changed test files and name each by its full path on the line `Ran:`; the gate runs them once more. Any other change (under `src`, a migration, a tool, a helper or a row file under `test/`): run steps 1 and 2 of the gate note again, alone, and write the new `Verify:` line in your report.
Faults to plant: `protect` left out of the migration; `personal_users` missing from `TENANT_TABLES`; `markPersonal` without the user condition; one key of the four put into a plan's list; `markPersonal` with `do nothing`; the hash of the sources left out of `detail`. Compare world.ts with `git show 640ee88df:packages/server/test/isolation/world.ts`: only a row was added.

## Out of scope

- The other personal tables (TUP1 to TUP4), the settings and the switch (TUP5S03), any measure (TUP5S08a).
