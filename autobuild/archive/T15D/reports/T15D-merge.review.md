# T15D · Review of the merge of T14N (1781bef8e)

One problem found, repaired. No side of a conflict was lost or doubled.

## Problems

1. **Repaired. Minor today, a leak once documents are rendered: the audit log told of documents the reader cannot read.** `packages/server/src/procedures/audit.ts:178` (`aboutOf`), with the rows of `packages/server/src/finance/renders.ts:271`.
   One side made `audit.list` and the audit export readable by the workspace and masks each kind of row it knew; the other side writes rows of kind `document_render` (`{ typeId, documentId, kind, fileId, bytes, sha256 }`), which it did not know.
   Scenario: a member with `manageMembers` whose read rule covers only some invoices opens the log. For an invoice outside the rule the row still gave `documentId`, `fileId` and `sha256` (only the number `bytes` was cut). A member who may read the invoice but not its amounts got the size and the hash of a file that shows them, although `renderDownloadAllowed` refuses that file; the hash confirms a guess of an electronic invoice's content.
   Now: the row follows the rule of a record's row, with the document as the record: `{}` when the reader cannot read it now. Size and hash reach no reader of the log, as the name of a file does not. The stored row is unchanged.
   Nothing in the product calls `storeDocumentFile` yet, so no such row exists outside tests.
   Test added: `audit.list: record values outside the plain record writes > the row of a stored document file: {} without the document, never its size and hash` (`packages/server/test/procedures/audit.test.ts`). Types and formatter pass; **the test has not been run** (no suites during the background run).

## Checked, nothing found

- **Hand-settled files**: compared with both parents and with the automatic merge result. Counts in `tenant-tables.test.ts` add up (55 restore, 44 keep, 2 counter, 3 transient, 7 guard). Feature key `finance.periods` is once in `features.ts`, in the contract test, and in both helper plans' exclusions. The three contract documents hold the changes of both sides; the hashes in `tools/contract-frozen.json` match the files. No line of DECISIONS.md of either parent is missing.
- **Migrations**: 1510 to 1514 and the other side's (0950 to 3617) touch no function, table or grant of each other; each guard function is created once. No later migration grants over all tables. Read from `erp_test`: the grants of the invoice tables, `period_locks` and `document_renders` are as tenancy.md §1.4 says, and all guard triggers are on.
- **Restore**: the new comparison of `guard` tables also covers `record_type_placements` and `record_type_columns`, whose triggers raise `rev` and `updated_at`. The swap works in the sorted order of names, columns before placements, for the delete and the insert, so no placement is there when a column row fires its trigger and the rows come back exactly. `storage_state` cannot be locked by the admin role and is only compared, as intended.
- **Purge, move, copy, standby**: they work from the catalog and as the owner, whom the guards let pass; no list by name lacks the new tables.
- **Generated tables and the registry**: `rt_m_*` names are never in `TYPED_TABLES`, so no type can name one with `storage: 'table'`; generated DDL only takes `rt_m_` and 40 hex digits, so it cannot reach a guarded table.
- **Field type `legalEntity`** of the other side is stored as `uuid`, the kind the registry declares for `legal_entity_id`.
- **Locks**: `lockEntitiesIn` and the posting both take the entity `for key share`; a period lock takes it `for update` before any other row. No circle.
- **Procedures `finance.periods.*`**: feature, scope, effect and grant are in `meta` as for `money.*`; the network allow-list is asked in the session step, so it covers them.
- **Audit rows `period_lock`**: day and reason are what `finance.periods.list` gives every member. The staff log hides all values but ids.
- **Reporting copy**: only the CSV export opens it. Period and document state are read from the tenant's own database, in the change that depends on them.
- **Files of kind `document`**: every reader, claim and clean-up job that came with the other side filters by its own kind.
- **Static**: types of db, records, config, api-contract, server and server-admin pass; `record-tables`, `log-tables`, `frozen`, `no-crm-code` and `connector-call-sources` pass.

## Open points for later steps

- The audit rows of period locks keep every earlier reason, also after a later lock emptied it in the list; any reader of the log sees them. Same text every member could read at the time, so left as it is.
- A running move of a record type changes its placement often, so a restore during one is refused (`changed_since:record_type_placements`). It refuses too much, never too little.
- A later step that writes audit rows about documents under a new object kind (posting, delivery, payment) must add that kind to `aboutOf` in `audit.ts`; an unknown kind is masked by type only.
