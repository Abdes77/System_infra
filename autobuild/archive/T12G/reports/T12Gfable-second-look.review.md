# Second look on Fable, 23 December 2026: the repairs of T12GS06b

Read only, at eeaa69993, against c598dc94c, by the reviewer of the audit half. SHOULD 1 is repaired at closing.

VERDICT: APPROVED

Second look at `git diff c598dc94c eeaa69993`, read only. Nothing was run. No MUST. Two low SHOULDs, neither blocks the merge.

All paths are under `/tmp/claude-0/s/954334659146/scratchpad/rev`.

## Findings

**SHOULD 1. A working-set filter that names a field hidden from the reader is still shown in the audit row.**
- Where: `packages/server/src/offline/settings.ts:400` and `:434` write `{ typeId, before, after }` with the stored filter. `auditDetails` (`packages/server/src/procedures/audit.ts:211-218`) has no case for kind `offline_working_set`, and `withoutCounts` only cuts top-level numbers.
- Why it matters: `offline.policy` deliberately leaves such a working set out for that caller (`packages/server/src/procedures/offline.ts:38-57`, "it would name that field to the caller").
- Scenario: a working set on deals is stored with a filter on `amount`; later `amount` is hidden from role X. A holder of X with `manageMembers` and no `customize` reads the field id and the comparison value in `audit.list` or the export. It is narrow: at write time the filter must be acceptable to every reader, so it needs a later hide.
- Fix: for kind `offline_working_set` and a reader without `customize`, cut `before` and `after` (as for module settings), or keep them only when `filterIssue` with the reader's hidden fields is null.
- Proving test: in `packages/server/test/procedures/audit.test.ts`, seed an `offline.working_set_set` row for `DEAL` whose filter names `AMOUNT`; the auditor's detail must not contain `AMOUNT`.

**SHOULD 2. Under a read rule, lists of record ids stay, so their length is still a count.**
- Where: `packages/records/src/store/audit-detail.ts:96-101` cuts numbers and `truncated` only. The id lists come from `packages/server/src/schedule/sweep.ts:245-252` (`deleted`, `confirmed`, `cancelled`, `moved`, `skipped`) and `packages/server/src/inbox/sweep.ts:160-166`.
- Scenario: a reader who may read only some bookings sees, in one `schedule.holds.sweep` row, the ids and number of bookings outside their rule. With no read access the row is `{}`, so this concerns partial readers only.
- This is a recorded choice ("lists of ids stay", DECISIONS T12GS06b). I flag it because it sits beside "counts are cut".
- Fix if wanted: for the two sweep kinds, cut arrays too when the reader is not a reader of all of the type.

**Carried over from the first review, still open and minor:** the usage stage and `endOfTenantRequest` close before a streamed export ends; refusals from stages before the mount carry no `no-store`. The brief did not ask for them.

## The six checks

1. **My findings are closed, in the list and the export.** Both go through `auditItems` and `auditDetails`.
   - File name: `name` is cut for kind `file` for every reader, before the `customize` branch (audit.ts:213). The test covers the list, CSV and JSON lines, for auditor and admin.
   - Module settings: `before` and `after` are cut without `customize` (audit.ts:215), tested in list and JSON lines.
   - Counts: a row about a type gives `{}` with no read access, loses its counts under a read rule or when it names a hidden field, and is unchanged for a reader of all of the type.
   - Cursor: the export throws inside `pull`'s try, so the stream errors and is reported (`routes/audit-export.ts:155-162`), with a test.
   - Front door: the exception is stated in the comment of `authorizeProcedure`. The probe comment is corrected.

2. **The extra masking is right and fails closed.**
   - Nothing is shown now that was not shown before; every changed path gives a subset.
   - "Reads all of the type" means the compiled read rule has no `when` and no `via` (`compileRule`), which is the same condition `get` applies, so it cannot be true for a partial reader.
   - Message author and AI state go through the record path. I confirmed the message row's object id is the record id (`inbox/outbound.ts:240,350`). The record must be readable now and the bound field visible.
   - `leadCandidates` and `newLead` are kept only for a reader of all leads.
   - Totals over all types (`tenant_storage`, `tenant_restore_run`) are kept only for a reader of all of every type; the member names match the writers (`records-split.ts:1061-1066`, `restore/swap.ts`, `restore/engine.ts:614`).
   - Over-hiding I consider unavoidable: `{}` for everyone when the inbox or schedule binding is gone, when a `field` row's field no longer exists, or when the record of a copy row is deleted. Under a read rule, non-count numbers (`seq`, `part`, `attempt`) are cut too.

3. **Import rows.** The job rows and `import.cancel` now carry `typeId` (`jobs/records-import.ts:213-229`, `procedures/csv.ts:420`); `import.start` already did. Older rows are looked up in `tenant.imports` by tenant and id; a gone import gives `{}` to every reader. That is acceptable and fail closed: what is lost is status and counts of imports older than 30 days. The daily sweep row (object is the tenant) passes as written; it counts imports, not records.

4. **Configuration left visible without `customize`.**
   - Offline settings (`allowed`, `maxDays`, `roleIds`): the first two are in `offline.policy` for every member, and role ids are what a `manageMembers` holder manages. Nothing new.
   - Working sets: `{}` for an unreadable type now; otherwise what `offline.policy` shows, except the case of SHOULD 1.
   - Inbox channel accounts: `externalId` is the workspace's own mailbox address or a test account, plus names of settings and secrets, never values. `inbox.channels.*` needs `customize`, so strictly this reader cannot list them elsewhere, but it is no record value, file name or count. The same holds for connection, email sender and domain rows. Acceptable; an owner choice if stricter is wanted.

5. **The 3 s lock wait.**
   - Scope: both sites use `set local` inside the transaction.
   - Reset: `platform-api.ts:562-566` puts `lock_timeout` back to default before the question; `managers.ts:76-79` reads the previous value and restores it with `set_config(..., true)`. A test checks `'0'` and `'7s'` are kept.
   - Redeem: on `55P03` the wrapper answers `false`. The first check then returns 404 before any row; the second deletes the session and returns 404 with no cookie (`routes/handoff.ts:222, 253-256`).
   - Start: the lock is taken before any write in the same transaction (`procedures/support.ts:69`), so a timeout leaves no hand-off and no staff audit row.
   - Seam: `setStaffChangeWaitForTests` is exported only through `@erp/db/testing`, as `setTenantWorkWaitMs` is. No file under `src` calls it, and no environment variable or request reaches it. `@erp/db` exports only the getter.

6. **No assertion weakened.** Every removed test line is an import, a moved cleanup, or the scan loop extracted into `scan()`. The "five moved files" case uses the same three-name pattern as before. The auditor and narrow roles only gained rules for inbox types. New cases were added; none removed.

## Not verified

- No test, typecheck or server was run. That `lock_timeout` ends a wait on an advisory lock with `55P03`, and that the driver exposes that code, is from knowledge of PostgreSQL and postgres.js; the new tests assert it but I did not see them pass.
- `set local lock_timeout to default` restores the connection's reset value. If a pool ever set a session-level value after connecting, the one following statement would run with the reset value instead.
- The support half's own repairs (`logged.test.ts` entries, staff cleanup) were read only for weakened assertions.
- `autobuild/reports/T12GS06b.md` was not read.

## Last look, same reviewer, at a32bf0df5 (`git diff eeaa69993 HEAD`)

VERDICT: APPROVED, no findings. Read only, nothing run. The cut of `before` and `after` on rows of kind
`offline_working_set` (closing) and the tolerance for an inbox binding without a type (review of
T12GS06b) are right and fail closed; the tests only gained cases.
