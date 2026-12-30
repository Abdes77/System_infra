No changes needed.

# Review of TADSS04b: tables for the platforms' fees and for the country of a place

Independent: the reviewer did not make the step. Range babeff3eb9 to 8ee609bbdd; the step's own work is 4db032b045 (with 5e1f43fc15, 11eb96f48e and 8ee609bbdd, which hold records only). The merges of `main` were read only where they touch the step's files.

Review model: Opus. Planned on Fable; it ran on Opus at high effort because the account's week is over 70 percent (contract section 2). The line for the second look is at the end of `autobuild/FABLE_OWED.md`.

## Findings

BLOCKER, HIGH, MEDIUM: none. Nothing was changed in the code.

1. **LOW, for TADSS22d and 22e, no fault of this step.** The archive of a customer holds `audit_log.detail` and `outbox.payload` whole. A step that writes a fee day must put neither `rate_ppm` nor `fee_minor` into the audit row or the event, or our cost leaves by that way although its columns are left out. The only writer today, `clearOld`, puts counts there. The attack case or the export test of 22d should plant the day through `recordFeeDay`, so that these two tables are searched too.
2. **LOW, `4116_ads_platform_fees.sql`.** A row `unassigned` with `known` true is accepted, and a test names it as good, although it contradicts the comment on `known`. It costs nobody money: `ads_platform_fee_days_customer_known` refuses a customer's part on it. The brief asks for no such check, and 22d counts rows that are not known as unassigned. Left as it is.
3. **LOW, `cap_reading`.** An empty object or one with half of its members passes the check. The brief wants it so: only `limits/cap.ts` reads and makes the inside. So 13b has to treat a reading that is not complete as none, and test it.
4. **Seen while checking, no fault of the step.** The first run of `pnpm kpi:k1 --gate` ended with exit 1: one case, the export of a tenant from a branch, passed its limit of 5 seconds at a load of 7.5, beside the simulation. The message was the time limit, no foreign value. The case alone took 2.0 seconds, and the second whole run was green. `autobuild/kpi.json` holds the second reading and equals the committed file.

## What was checked

- **Grants and row protection.** Read in the catalog of `erp_test`: `erp_client` has select, insert, update, delete; `erp_admin` the same without delete; nobody else but the migrator has anything, by table or by column. Row security is on and forced, with the one policy of `tenant_fn.protect` for reading and writing, empty tenant included. As staff inside tenant B only B's row is seen. The tests cover reading, updating, deleting, planting, an upsert on a foreign key and moving a row, for both roles.
- **Checks and half-filled rows.** Each check was gone through for null, which a check lets pass. The customer's two columns are held together by `num_nulls`; the part is held to 0 up to `fee_minor`; `known` and `country` cannot be null. `port_owed` was tried by hand with a JSON null and with a list as `what`: refused. `country_fees_at` needs a version of the terms and `percent_on_all_at` needs `country_fees_at`. No amount and no rate has a default. All checks are validated, and the tests compare their cases with the catalog.
- **Export.** `rate_ppm`, `fee_minor`, `cap_reading` and `port_owed` are left out and named in the manifest; the customer's part, `country_fees_at`, `percent_on_all_at` and the country of a place are in it. The test searches every entry of the archive for the planted fee. A null in the customer's part says "our cost" and no amount. `capReading` is in the row that the server reads, but no audit, event or procedure passes that row on.
- **Restore.** `keep`, as the ledger of the prepaid money is, so a restore never sets one back against the other.
- **Deletion.** The table is in `purge_order`. By hand, in a transaction rolled back: `purge_tenant` took the three rows of one tenant and left the row of the other.
- **`clearOld` and its locks.** Settings, accounts, figures, fee days, changes, readings, plans. The accounts are locked before the statement that picks rows by their place, so who writes a day is waited for. A slice that the figures filled leaves 0 for the fee days and answers `more`. The border of 25 months is right by one day. A fee day never goes into `spent_archived_minor`.
- **`noteAsset`.** A place's label is kept word for word or refused before any statement; the database counts characters as the code does. Another kind is cut as before. The country is replaced with the answer it came with.
- **Migration.** Additive; the wider check of `ads_reads.kind` stands before the old one goes. No older file of the track was changed.
- **Frozen files.** The step's own commits change none. In the range `docs/contracts/configuration.md` and `docs/contracts/permissions.md` differ; both came with the merges of `main`.
- **Scope, copied code.** Nothing copied, no stub, no writer that belongs to a later step. The deviations of the builder's report are right.

## Commands run

- `node autobuild/steps/phases.mjs`: exit 0 (typecheck, lint, check with `migrations`, `frozen`, `record-tables` among them).
- `pnpm test` in all projects over the advertising tables, `tenant-tables`, `base-tables`, `packages/server/test/advertising`, `packages/server/test/export`, five isolation files, `packages/server-admin/test/lifecycle` and three restore files: exit 0, 149 files, 7910 tests.
- `pnpm kpi:k1 --gate`: second run exit 0, 0 leaks, 5022 cases, tables covered 177 of 177 (finding 4 for the first run).
- Both `pnpm db:migrate` commands: 0 files applied. `tads-checks.mjs scope` and `attacks --step TADSS04b`: exit 0.

## What was not checked

- The full `pnpm verify` was not run, as ordered; the step has GitHub's green run of 731a4984f1.
- `pnpm test packages/db` was not run whole, only the files named above.
- No test was tried against deliberately broken code: a simulation was running from the same working tree. That the tests of the locks and of the export would turn red was judged by reading them.
