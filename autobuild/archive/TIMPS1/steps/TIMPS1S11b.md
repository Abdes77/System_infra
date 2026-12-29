# TIMPS1S11b · What a restore does to the versions an import remembers

> **Ruling of the chain session, 25 December 2026:** "rename the column in your own unreleased migration 4003 (no hosted database has the table, so it is no breach of the additive rule; a name that says what it is, such as
> written_version), as a step of its own with an independent review that did not see the work, because it touches the tenant restore; never add the table to VERSIONED to get green; the question on links after a restore goes into that step's plan."

## Outcome

After a tenant is restored, the ledger of an import still says which version of a record each write made, and a record nobody has touched since its import is still known as untouched: the next import may update it and an undo may take it back.

## Read

- autobuild/handoff/TIMPS1/MERGE_226.md (the fault, with the five red tests)
- packages/server-admin/src/restore/{versions,swap,replay,intake}.ts; docs/DECISIONS.md KR3-1, KR3-2, KR3-5, KR3-11, KR3-17, KR3-19
- packages/server/src/intake/settle.ts whole; packages/records/src/store/written.ts; the callers of `settleRun`, `afterWritten` and `ledgerOf`
- docs/design/part-40-core.md lines 165 to 175 ("Another version than the link's: the record was changed here since; the row is skipped"), 718 and 770 to 780 (the undo); autobuild/CORRECTIONS.md 10 and 12
- packages/server-admin/test/restore/{intake,swap,other-tenants,swap-support}.test.ts or .ts, as far as they concern this

## Owns

- packages/db/migrations/tenant/4003_intake_links.sql (this one column and its comment), packages/db/src/schema/tenant.ts and what is generated from it
- packages/server/src/intake/{settle,store}.ts; packages/server-admin/src/restore/intake.ts
- packages/server-admin/test/restore/intake.test.ts, packages/server/test/intake/{settle,mark,mark-support}*.ts, packages/db/test/{intake-tables.test.ts,tenant-rows.ts}, and in packages/server/test/isolation the SQL that names the column, nothing else there
- docs/DECISIONS.md (a line `- TIMPS1S11b:`), docs/ARCHITECTURE.md (the sentence on the hook `intake.stop`, if there is one)

## Do not change

- `packages/intake/**`, `packages/intake-files/**`, `packages/server/src/intake/ai-map*.ts`; nothing under `packages/server/src/intake/sources/`, no `sources.ts` in `packages/server/src/intake/`.
- `packages/server-admin/src/restore/{versions,swap,replay}.ts`, and `VERSIONED` in `swap-support.ts`: the rule that every column `version` is a save counter is main's and right. **Adding `intake_writes` to `VERSIONED`, or leaving the column out of a comparison, would turn the tests green and keep the fault.**
- `docs/contracts/**`, `**/test/contract/**`, `docs/design/**`, `apps/**`.

## Interfaces

**1. The ledger.** `tenant.intake_writes.version` becomes `written_version`, in migration 4003 itself, with a comment that says what it is (the version of the record this write made; null while there is none; never a save counter). The field `version` of `LedgerRow` in TypeScript
may stay. A database already migrated here is made anew: `su postgres -c "dropdb erp_test"`, `pnpm -s db:setup`, `pnpm -s db:migrate`.

**2. The links.** `intake_links.record_version` is compared with the record's version to know whether the record was changed here since the import. The restore gives every record one new, higher version (`records.versions.raise`), and writes no history row for it. So the restored link would lie
behind every record for good, every later import would skip every record as "changed here", and every undo would keep all of them. The hook `intake.stop`, which runs after that step in the same transaction, moves the links along:

- a link whose record nobody changed after the import's last write gets the record's present version; a link whose record was changed after it keeps a number below the record's, so that the change still shows. The history (`record_versions`, restored with the records) tells
  the two apart: the greatest version there is not above the link's number. Mind a second restore, or the undo of a restore: the link then holds a number an earlier restore gave, for which the history has no row either.
- both layouts of the records (`records`, `records_v2`; only the one the tenant reads, `tx.storage.records`) and the typed record tables. A type may have been deleted, a record may be gone or deleted: such a link stays as it is.
- one statement a table, by the tenant, on existing indexes: the swap has a time limit. Say in the report what it costs with 20,000 links (measure once, no test that times).

**3. A write that is settled only after the restore.** The snapshot may hold a write that is in the history while its ledger row is still `handed` and its link still names the version before. After the restore, `settleRun` finds the write's version in the history and moves the link to it, which is
below the raised record again. The same question comes up for the first import after a restore: its write makes the raised number plus one, and `next` in `setLinks` compares with the link. Find out by a test what happens in both, and repair what is wrong so that the
rule of CORRECTIONS 10 stands: the link moves only when nobody else wrote in between, and an untouched record is known as untouched. The smallest repair wins; no new column.

**Rule 14.** Reuse what `written.ts` and the restore already have; record data is read through the record store in `packages/server`; the hook in `server-admin` works in SQL as its neighbours do.

## Done when

- `pnpm test packages/server-admin/test/restore` passes, the five tests of MERGE_226.md among them, with `versions.ts`, `swap.ts`, `replay.ts`, `swap-support.ts`, `swap.test.ts` and `other-tenants.test.ts` unchanged.
- New tests, in files that exist, each seen red before its repair (say which failed how):
  - after a restore every row of the ledger has the `written_version` of the snapshot, one without a version still has none;
  - after a restore: a record nobody touched has its link at its present version; one a person changed after the import, before the restore point, has not; one a person changed after the restore point (so the restore took the change back) has; a deleted one is left alone;
  - the same after a second restore, and for a tenant in the split layout;
  - point 3, both cases, through the settling and not only by SQL;
  - tenant B's links and ledger are untouched.
- `pnpm test packages/server/test/intake packages/db/test packages/server/test/isolation/intake.test.ts packages/server/test/isolation/fence.test.ts` passes (leave out a file that does not exist)
- `node autobuild/steps/timps1-gate.mjs cases 1 3 8 9 10 11 15 16` and `fences` exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- The report holds `For the chain session:` (the new column name; what TIMPS2 may rely on when it compares a link with a record) and `Red before:` (each new test and what it said before the repair)

## No whole verify in this step

Neither builder nor reviewer runs the whole `pnpm verify`: the orchestrating session runs it once after the review, on the final tree. Work quickly: the account may be cut off from 09:00 UTC on 25 December. Aim to have the report written within 40 minutes.

## Out of scope

- Any procedure, screen or job; what the next import or the undo do with the comparison (TIMPS2).

## Note for the reviewer

You did not see the work; do not go by the report. Run the whole of `packages/server-admin/test/restore` and the intake tests. **Plant faults**: take each condition of the new statement out, one at a time (the tenant, the history, the layout, the record gone), see a test fail, put it back; a condition no test
holds gets a test. Look for a way in which a person's change is no longer seen after a restore: that is the worse of the two mistakes, for the next import would then overwrite it. Follow every reader and writer of `record_version` and `written_version` to its callers, and check that no
place still names the old column. List what you ran, what you tried and what you only read.
