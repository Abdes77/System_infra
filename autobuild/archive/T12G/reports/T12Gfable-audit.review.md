# Independent review on Fable, 23 December 2026: audit half of track T12G

Read only, at 52324d729, against b72034c57, by an agent that did not see the work.

VERDICT: CHANGES NEEDED

One confirmed leak of hidden-field data through audit details (small, cheap to fix). Everything else in my half held up on reading. No test or server was run; each finding names the test that would prove it.

All paths are under `/tmp/claude-0/s/954334659146/scratchpad/rev`.

## Findings

**MUST 1. File names of attachments are shown unmasked to a reader who may not see the field or record.**
- Where: `packages/server/src/procedures/files.ts:176` writes `{ fileId, name, size, contentType }` on action `file.upload.start`, object kind `file` (line 154). `packages/records/src/store/audit-detail.ts:107` returns every non-`record` row without `copies` as written, and `auditDetails` in `packages/server/src/procedures/audit.ts:75-107` has no case for kind `file`.
- Why it is hidden data: elsewhere the name is given only to the uploader (`files.pending`, files.ts:283-287) or after the record-store check of type, record and field (`files.info`, `files.download`, files.ts:305-333). The staff reader's `cleanDetail` already hides it.
- Scenario: a member uploads `Payroll-2026-Jane-Doe.pdf` into an attachment field that is hidden from role X, or on a type X cannot read. A holder of X with `manageMembers` calls `audit.list { objectKind: 'file' }` or the export and reads the name, uploader and time.
- This also makes the DECISIONS line for T12GS03b wrong ("other writers hold ids, counts, configuration, settings or roles, not record values"); that line was already corrected twice.
- Fix: in `auditDetails`, cut `name` from rows of kind `file` for every tenant reader (simplest). Or keep it only when the file is attached to a type, record and field the reader's store can read.
- Proving test: a new case in `packages/server/test/procedures/audit.test.ts` under "record values outside the plain record writes". Admin calls `files.uploadStart` with a marked name; `walk({ objectKind: 'file' }, 100, auditor)` and the CSV and JSONL export as the auditor must not contain the marker. It fails today.

**SHOULD 2. Module setting values are shown to a reader without `customize`.**
- Where: `packages/server/src/settings-module/store.ts:106-114` (used at 192 and 258) writes `{ module, key, version, before, after }` for every non-sensitive setting.
- `settings.module.*` needs `customize` (`packages/api-contract/src/contract/settings.ts:15`). This is the same case the change already handles for money rows with `MONEY_SHOWN`.
- Fix: for a reader without `customize`, cut `before` and `after` on those rows.
- Proving test: in `audit.test.ts`, set a setting as admin, list as the auditor (who has `manageMembers` only), expect no `before` or `after`.

**SHOULD 3. Record counts of types the reader cannot read are shown as written.**
- Where: `packages/server/src/procedures/csv.ts:220-228` (`records.exported`: `rows` is how many records another member exported). Also `packages/records/src/index-fill.ts:217` and `packages/records/src/store/computed.ts:2065` and `2467` (live-record counts per type). All have object kind `type`.
- Scenario: the auditor role cannot read companies, yet reads how many company rows exist or were exported.
- Fix: for rows whose detail carries a `typeId` the reader has no read access to (`readAccessOrNull` is null), give `{}`; for a type under a read rule, drop the count members.
- Proving test: admin runs `records.exportCsv` on a type the auditor cannot read; the auditor's `audit.list { action: 'records.exported' }` must not show `rows`.

**SHOULD 4. The export does not pass the front door, although `authorizeProcedure` is documented as holding every check once.**
- Where: `packages/server/src/limits/front-door.ts:216` acts only on `/api/rpc/`. So `c.get('frontDoor')` at `packages/server/src/middleware/rpc.ts:226-232` is always undefined for `/api/audit/export`.
- Scenario: a tenant at its in-flight cap gets `429 TENANT_BUSY` on `audit.list` but 200 on the export, and in observe mode nothing is counted. Impact is limited because the `db.concurrent` cap and both rate buckets still apply.
- Fix: let the front door stage also cover the export path, or state the exception in the comment of `authorizeProcedure`.
- Proving test: in `packages/server/test/procedures/audit-export-limits.test.ts`, pass a `frontDoor` whose `enter` answers not ok; expect 429 from the export as from `audit.list`.

**SHOULD 5. A cursor that fails to decode restarts the export from the newest row.**
- Where: `packages/server/src/routes/audit-export.ts:155-156` passes `decodeAuditCursor(cursor)`, which is null on failure, and null means "first page".
- I found no way to trigger it with today's data (`at` is always `now()`, ISO date style). If the database ever printed a time the strict pattern refuses, the file would repeat without end instead of breaking off.
- Fix: throw when a non-null cursor decodes to null.

**SHOULD 6. Small points.**
- The comment at `packages/db/src/isolation-probe.ts:278` still says "more than `INSERT` on `tenant.audit_log_v2`".
- `endOfTenantRequest` and the usage stage close when the handler returns, so what later pages of a streamed export count in observe mode is not written.
- Refusals from stages before the mount (build check, unknown host) on the export path carry no `no-store`, unlike the T12GS03c claim "every answer of the path".

## Checked and found right

- **Migration 1220 and row level security.** Only `SELECT` on `tenant.audit_log` and `tenant.audit_log_v2` is granted to `erp_client`; nothing in `tenant_time`. Both parents have forced row level security with a `for all` policy (`tenant_fn.protect`, migrations 0001, 0002, 1121), and a read through the parent applies the parent's policy to every part. `AUDIT_LOG_SOURCE`, the twin test and `auditStaffNames` all name the tenant as well.
- **Frozen clauses.** The diff of `tenancy.md` is exactly §1.4, §1.5, §5.3 and the §3 row. `client-role.test.ts` moved from INSERT to exactly `INSERT,SELECT`. `write-path.test.ts` still refuses UPDATE, DELETE and TRUNCATE and adds a same-database cross-tenant read case. Hashes in `tools/contract-frozen.json` match the files and the CONTRACT lines in DECISIONS (5851-5854, 5894-5895, 5826-5827). Nothing was weakened beyond the stated grant. The probe allows exactly SELECT and INSERT on both tables.
- **The extraction of `authorizeProcedure`.** I compared old and new `rpc.ts` line by line. The order is unchanged: tenant state, work limit, switched-off sign-in, front door, tenant bucket, unknown path and kind of host, session, user bucket, inactive tenant, billing stage, feature, access (lazy or not), grant, quota. The `TenantBusyError` catch no longer wraps `handler.handle`, which changes nothing: oRPC 1.17.3 turns handler errors into answers inside its interceptor chain. Rate headers, `overOfTenantWork` and `no-store` behave as before. Session lookup and `withAccess` do not depend on the path.
- **The export route.** It runs `authorizeProcedure` with the meta of `audit.list` before reading the query. The `audit.export` row is committed before the first page is read, and a failure there sends nothing. HEAD writes no row (Hono 4.13 dispatches HEAD to the GET handler). Cross-site and same-site starts are refused. The window is at most 366 days in milliseconds. Rows, staff names and masking come from the same `auditItems` as the list.
- **CSV.** Every cell passes `neutralise` (`= + - @`, tab, CR) and then RFC 4180 quoting; `detail` is JSON text.
- **Keyset paging.** Order and cursor are both `(at, id)`; the cursor carries `at` at microsecond precision; no rows are filtered after the query. The id window is ±1 day, and the window branch and the non-version-7 branch do not overlap. `at` is always the database default and the id is made at write time, so the window cannot drop a row. `uuid7Floor` is tested equal to `tenant_fn.uuid7_floor`.
- **Record masking.** `auditDetailsFor` builds the same context as `createRecordStore` and uses the same statement as `get` (type, id, not deleted, read conditions). The default is `{}`; `changes` and `fields` are cut to visible fields of the type as it is now. I read every `audit:` writer in `packages/*/src` (about 230); apart from findings 1 to 3 they hold ids, codes, configuration or member data.
- **Staff `audit.list`.** Same statement through the shared reader, `cleanDetail` kept, now through `staffTenantDb`.
- **Tests.** They plant rows of B and first assert B holds rows under each filter, then that A sees none; they use a cursor of B on A; they compare the export's refusals with the rpc answers (401, 403, 404 feature off, billing stages, rate bucket, switched-off sign-in, `TENANT_BUSY`). They would fail if masking or isolation were removed. Not covered: the export on the platform host and on an inactive tenant, and the cases of findings 1 to 4.

## Not verified

- Nothing was executed: no test, migration or server, so row level security on a live database and the streaming behaviour under the real Node adapter (back-pressure, client abort) are read from code only.
- The exact acceptance of Zod 4.6 `z.iso.date()` and `z.iso.datetime({ offset: true })` for edge inputs.
- That every pooled connection keeps the ISO date style (finding 5 depends on it).
- The other half (support sign-in, redeem, `staffTenantDb`, `handoff_staff_allowed`) was not reviewed, and `autobuild/reports` was not read.
