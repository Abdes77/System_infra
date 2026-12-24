# TUP5S01 · Whose rows: PersonalUser, ownRows, ownColumns and the makers

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md` difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 
`node autobuild/steps/tup5-checks.mjs verified TUP5S01`, which holds your full run to the source tree as it is, and `... reviewed TUP5S01`, which judges the review's report once there is one. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then, detached: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S01 >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s, tree <hash>`: `for i in $(seq 1 8); do tail -n 1 .tmp/TUP5S01-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUP5S01-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report. Else find the failing test in the log, repair what this track caused, and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the
   verify once more; fails it again, write `STATUS: BLOCKED` with the runs. A step is never closed over a failing test. On a retry first run `... verified TUP5S01`: when it passes, the last run still holds.

Nothing else runs beside a verify. No limit is raised, no test removed, skipped, retried or loosened. Tests that use the database run one command at a time. Report labels (`Rule 14:` and the others) stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.
Every test you add makes its own tenants and grants its own feature keys, and passes alone and in any order.

## Outcome

Code that reads or writes a personal table can only do so for a `PersonalUser`, a value that one file makes. Every `where` and every insert's owner come from one place. No table exists yet and no user notices anything.

## Read

- autobuild/SPEC.md: "Rules that hold for every step", Q47.1; docs/design/part-47.md section 4 (the paragraph after the table of tables) and rows 2, 14 and 16 of section 9
- packages/db/src/logs.ts lines 560 to 690 (how SQL text and parameters are built), packages/db/src/index.ts, packages/db/src/contract.ts (`TenantTx`, `TenantReadTx`)
- packages/server/src/middleware/context.ts lines 85 to 150 (`TenantContext`, `tenantContext`); packages/db/test/write-path/exports.test.ts lines 1 to 60

## Owns

- packages/db/src/personal.ts (new), packages/db/src/index.ts (export lines), packages/db/test/personal.test.ts (new)
- packages/db/test/write-path/exports.test.ts: the new functions in `ENTRY_FUNCTIONS`, with one comment line; nothing else of that file
- packages/server/src/personal/makers.ts (new), packages/server/test/personal/makers.test.ts (new)
- docs/DECISIONS.md: heading `## Final build, track TUP5` at its end (new) and `- TUP5S01:` lines under it

## Do not change

The `protect` list. No table, migration, feature key or setting (TUP5S02, TUP5S03); no `personalCaller` and no `personalReader` (TUP5S04 adds them to makers.ts).

## Interfaces

These names and shapes are **final**: TUP1 to TUP4, TAS6, TAS11 and T12I build on them.

The spec (Q47.1): "the branded type `PersonalUser` (tenant and user; a `unique symbol`) with its one constructor `personalUser(tenantId, userId)`, which the check lets only `makers.ts` and tests import; `ownRows(table, who, alias?)`,
the one builder of `tenant_id = … and <owner column> = …`, the column from a closed map (`owner_id` for `personal_page_shares`, `user_id` for the other five); `ownColumns(table, who)`, the same for inserts."

- `PersonalTable`: `'personal_users' | 'personal_layouts' | 'personal_fields' | 'personal_values' | 'personal_pages' | 'personal_page_shares'`.
- `personalUser(tenantId, userId): PersonalUser`: frozen, `tenantId` and `userId` readable, both checked as UUIDs and kept in lower case. The brand also holds at run time (a `WeakSet` or the symbol), so a cast object literal is refused by `ownRows` and `ownColumns` with a `TypeError` that names no id.
- `ownRows(table, who, alias?)` returns `{ text, params }`: `text` is `tenant_id = $1::uuid and user_id = $2::uuid` (with `alias.` when given; the alias matches `^[a-z][a-z0-9_]*$`), `params` is `[tenantId, userId]`. **They are always the first two
  parameters**, so a statement reads `where ${own.text} and id = $3` with `[...own.params, id]`. A table outside the map throws.
- `ownColumns(table, who)` returns `{ columns, values, params }`: `tenant_id, user_id`, `$1::uuid, $2::uuid` and the same two parameters.
- **makers.ts.** Head comment: every maker with the reason it may exist and the one file that may import it (TUP5S08 checks it: `sweepUser` sweep.ts, `forgetUser` forget.ts; the others nobody until TUP1, TUP2 and TUP4 add theirs), and the rule that a new one needs an independent review. This step makes the five that need neither switch nor settings; each takes what its caller must already hold:
  `sweepUser(row: { tenantId, userId })` (the sweep's walk), `forgetUser(tenantId, userId)` (`forgetPersonal`), `sharedPageOwner(share: { tenantId, ownerId })` (TUP4: the row of a share that was found), `resetUser(ctx: TenantContext, userId)` (TUP1: the
  admin's reset; the tenant is the context's), `exportUser(tenantId, userId)` (TUP2: the staff side's export).
- The same head comment names the statements of the part that do not go by one user and will stand in makers.ts: "the sweep's walk through `personal_users` and its stamp of `swept_at` there; a grantee's search in `personal_page_shares` and the deletion of the rows made **to** a
  person who is forgotten; `openShares`' test that the page of a share exists (it selects the id alone)". TUP5S07 and TUP4 write them.
- Rule 14: there is no existing builder of this kind (`grep -rn "tenant_id = \$1" packages/db/src | head`); the packages reused are the SQL seam of `@erp/db` (`tx.query(text, params)`) and `newId()` in tests. Say so in the report.

**Tests.** `packages/db/test/personal.test.ts`, titles starting `own rows` (each of the six tables, alias, a bad alias, an unknown table, an unbranded object, upper-case ids, frozen) and `own columns`; a type test with `// @ts-expect-error` for an object literal given as
`PersonalUser`. `packages/server/test/personal/makers.test.ts`, titles starting `maker`: each maker's ids, and a wrong id refused without the id in the message.

## Done when

- `node autobuild/steps/tup5-checks.mjs cases packages/db/test/personal.test.ts 'own rows=8' 'own columns=3'` passes
- `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/makers.test.ts 'maker=6'` passes
- `pnpm test packages/db/test/write-path/exports.test.ts` passes
- `node autobuild/steps/tup5-checks.mjs surface` passes
- the report has the lines `Rule 14:` and `Verify:` (gate note)

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run every command under "Done when" that judges this step (not the full verify). (2) Plant the faults below, and one of your own, in the code; see a test go red for each; one that stays green is a finding: add the
missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each changed or new exported function to **all** its callers (`grep -rn`). (4) Write into your report, each at the start of a line with its content on the same line: `Ran:` (the commands and their results), `Planted:` (each fault and the case that went
red), `Callers:`, `Read:` (the files read whole). `node autobuild/steps/tup5-checks.mjs reviewed TUP5S01` checks these lines. (5) If you changed only test files (`*.test.ts`, `*.test.tsx` under a `test/` folder) or documents (`docs/**/*.md`), the builder's full run counts on: run the changed test files and name each by its full path on the line `Ran:`; the gate runs them once more. Any other change (under `src`, a migration, a tool, a helper or a row file under `test/`): run steps 1 and 2 of the gate note again, alone, and write the new `Verify:` line in your report.
Faults to plant, one at a time: `user_id` missing from `ownRows`; the owner column of `personal_page_shares` set to `user_id`; the run-time brand check removed; the alias check removed. Read makers.ts line by line: can any maker be handed an id a caller took from a request's input
without holding what its parameter names? Is `personalUser` reachable by another way than the export (a re-export, `testing.ts`)?

## Out of scope

- The check that keeps other code off these names (TUP5S08), `markPersonal` and the table (TUP5S02), any statement on a personal table.
