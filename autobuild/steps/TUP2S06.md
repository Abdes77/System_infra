# TUP2S06 · A person who is a record, and what one person is given

## Gate note

You do not run `pnpm verify`, and the gate does not either: it takes 80 to 150 minutes here. One whole run is shared by the steps of a group; the track session starts it on the commit that holds them, and the last gate of a later step asks for its proof. Write exactly this line into the report, and no other line that starts with `Verify:`: `Verify: shared run of TUP2S06, not run yet`. The gate runs this step's own tests and `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`; run them yourself first. 
Machine: 4 CPUs, 15 GB; `pg_ctlcluster 16 main start` first. Put all named test files with a database into one `pnpm test` call. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. While a whole run or a measure of the track session goes on, start nothing heavy. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and counts work (statements, rows, calls) rather than time.
Report `autobuild/reports/TUP2S06.md` (`autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, no bullet, no bold, content on the same line: `Rule 14:`, `Makers:` (each importer), `Staff answers:` (what the log of staff and the tenant's log hold), `Exception:`. `Rule 14:` says what was looked for and reused. No private detail, account name or model name in reports, code or documents. When you find a fault that `main` has already, write only that there is one and where; its way of attack goes into your last message, not into a file. No process you started runs when you finish; you never commit or push.

## Outcome

When a customer is erased, every member's own values on that record can be deleted at once; when somebody asks what is stored about them, staff can give the own values on a record, or everything one member made for themselves. No admin of the tenant learns whether there was anything.

## Read

- autobuild/SPEC.md Q47.210 and Q47.211 with their lines "Plan:"; docs/design/part-47.md section 4 ("Statements that do not go by one user"); docs/HUMAN_TODO.md item 12.TUP2-1
- packages/server/src/personal/makers.ts (whole), parts.ts, batch.ts, forget.ts (`forgetPersonal`, `forgetPersonalIn`); packages/records/src/personal/values.ts
- tools/checks/personal-tables.mjs lines 1 to 180 and `MAKER_IMPORTERS`; tools/checks/test/personal-tables.test.ts
- packages/server-admin/src/tenant-access.ts (`staffTenantDb`), procedures/export.ts, procedures/personal-switch.ts, audit.ts; packages/api-contract-admin/src/contract.ts lines 380 to 390 and 1850 to 1890
- the staff tests with lists: packages/api-contract-admin/test/contract.test.ts, packages/server-admin/test/gate/gate.test.ts, test/overrides/no-record-data.test.ts, test/tenant-access/logged.test.ts

## Owns

- packages/records/src/personal/person.ts (new) and its named exports; packages/server/src/personal/export.ts (new), parts.ts (one optional member), parts/fields.ts; makers.ts (**only** the table's line of `exportUser` and its comment)
- packages/server-admin/src/procedures/personal-data.ts (new) with its line in procedures/index.ts; packages/api-contract-admin/src/contract.ts (group `personalData`) and index.ts
- tools/checks/personal-tables.mjs (`exportUser`'s importer and the rule on person.ts), its fixtures and test
- packages/server/test/personal/person.test.ts, packages/server-admin/test/personal-data.test.ts (new), makers.test.ts, the lists of the four staff tests above; docs/ARCHITECTURE.md (the makers' table, the staff procedures' table), docs/DECISIONS.md (`- TUP2S06:`)

## Interfaces

**`packages/records/src/personal/person.ts`**: the only statements on `personal_values` and `personal_fields` that go by a record and not by a user, each with its reason beside it.
- `erasePersonalOnRecord(tenantId, typeId, recordId): Promise<void>` deletes **every** user's row on that record now, asking nobody's access and not whether the record exists (T12I redacts a record that stays). Closed is not silent: keys `order by user_id for update`, at most 500, exactly those deleted, a differing count throws, repeated until nothing is read. It answers nothing: no count, so no caller can pass one on. It does not mark users: it holds no user's row, and a stale mark is put right by the sweep.
- `erasePersonalOnRecordIn(tx, { typeId, recordId }): Promise<void>`: the same inside a caller's transaction, for T12I's list of erasures that is run again after a restore, as `forgetPersonalIn` is.
- `personalOnRecord(db, typeId, recordId)` → `{ userId, fieldId, label, type, options, value, removed }[]` by user, then position; also values under removed fields and of taken-away options, as stored: it is what is stored. It takes the opened database, because on the staff side only `staffTenantDb` opens one (the spec's `tenantId` is corrected; one DECISIONS line).
- **The change of the erasure** has the form of `personalBatch('forget', …, { id: 'erasure' })`: action `personal.changed`, object `{ kind: 'personal', id: 'erasure' }`, detail `{ did: 'forget' }`, no user, event `personal.swept` with `{}` and no `feed`. `personalBatch` lives in `@erp/server`, which this package cannot import, so the form stands here a second time and a case compares both changes member by member.
- A member may write on a record that stays, after the erasure: that is new. A `set` under way at the same moment either commits first and is deleted, or comes after.

**`exportUser`** gets its one importer, `packages/server/src/personal/export.ts`:
- `exportPersonal(db: TenantDb, userId: string): Promise<Record<PersonalCallPart, Json>>`: `exportUser(db.tenantId, userId)`, then each part's new optional member `export?(tx: TenantReadTx, who: PersonalUser): Promise<Json>`, in one read. For `fields`: all fields, removed ones too, and all values by type and record. A part without the member that has a table is a fault: a case takes every table `personal_*` of `TENANT_TABLES` but `personal_users`, asks `OWNER_COLUMN` for its owner column, plants a row with a sentinel and finds it in the answer. So when TUP1's `personal_layouts` or TUP3's `personal_pages` is in `main`, or lands later, this case is red until that part has its `export`: say so under `Makers:`.
- In the check: `exportUser: ['packages/server/src/personal/export.ts']`; and a new rule: `person.ts`'s three functions are imported by the files of a list only (`personalOnRecord`: packages/server-admin/src/procedures/personal-data.ts; the two others: nobody yet, T12I), its package index aside. Fixtures: a second importer of each is refused. A new importer needs an independent review; this step is read again by TUP2S09's.

**`personalData.export`** (staff API; `adminProcedure('tenants.write')`, the right of `tenants.export`): input `{ tenantId, typeId, recordId }` or `{ tenantId, userId }`, strict, never both; output `{ kind: 'record', values: [...] }` or `{ kind: 'member', layout, fields, pages, share }` (a part without rows is null).
- Checks as `tenants.export` makes them: malformed ids, unknown tenant, other region, a running deletion, an open restore. Then `staffTenantDb(context, tenantId, 'export', 'admin')`, which writes the tenant's row `staff_access.export` (detail: procedure and staff name) **before anything is read**. Then the reading. Then the staff log: target `tenant:<id>`, detail the ids asked for, **never a count and never whether there was anything**.
- **Both rows are byte for byte the same whether there was something or not**, and the tenant's row names neither record nor member. An unknown record, an unknown member and one without anything are one answer: empty.
- It changes nothing, but it is a use worth its row: it is not in `READ_ONLY_PROCEDURES`.
- **It is the third named exception** to "no staff answer holds record data" (no-record-data.test.ts): its case there calls it for the workspace, finds the sentinel of an own value in this answer and in no other. Line `Exception:` with the reason. No other staff procedure gets one.
- No page in the staff app: staff call it as `tenants.export` before it had one; a page is named under "Screens for later".

Tests: `person <n>: ...` at least 14 (three members with values on one record, another record, another tenant; 1,200 members in batches; a `set` at the same moment, 20 rounds; a removed field; a record that does not exist; the form of the change; the variant in a transaction rolled back). `personal data <n>: ...` at least 14 (both inputs, who may not, each refusal, both log rows compared with and without anything, order "row, then read", fail closed when the row cannot be written, a member who left).

## Done when

- `pnpm test packages/server/test/personal/person.test.ts packages/server/test/personal/makers.test.ts packages/server-admin/test/personal-data.test.ts tools/checks/test/personal-tables.test.ts packages/api-contract-admin/test` passes with the counts above
- `pnpm test packages/server-admin/test/gate packages/server-admin/test/overrides/no-record-data.test.ts packages/server-admin/test/tenant-access packages/server-admin/test/boundary packages/server-admin/test/coverage.test.ts packages/server-admin/test/personal-switch.test.ts` passes
- `node tools/checks/personal-tables.mjs` passes with its two new lines and no other change
- typecheck, then lint, then check pass; the report has the lines named in the gate note

## What must not change

The makers' code, `personalBatch`, `hiddenFromTenant`, `staffTenantDb`, `tenants.export`, any procedure of the tenant's API.

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests. (2) Plant the faults below and one of your own in the code, one at a time; a named test or check must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what is small, with a case that was red before; a larger one goes back with its case. Run typecheck, lint, check only when you changed a file they cover: the gate runs them after you. (5) `autobuild/reports/TUP2S06.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`; then each finding with its severity and what you changed, or what must change first.
Faults: the tenant left out of a statement in person.ts; `for update` gone; a count in the staff log; the reading before `staffTenantDb`; `exportUser` imported by a second file; the part `fields` without `export`; the refusal of an unknown record as `NOT_FOUND`.
Read person.ts, export.ts and personal-data.ts line by line: they are the only code that reads a colleague's own values. Who can reach each, and what is left behind when they do?

## Out of scope

- T12I's procedures (Q47.211 is TUP2S10's), a page for staff, a download file.
