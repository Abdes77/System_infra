REVIEW: PASS

Independent review (docs/REQUIREMENTS.md section 12) of merge commit 651c93bf on branch
`claude/final-build-t11a`: main 022739db (track T06A, the change feed) merged into T11A 3aee9061
(audit row and outbox rows to the tables the database's `logs` flag names). The reviewer did not
see the merge being made. No file was changed by this review besides this report.

## Findings

- **None blocking.** The combination is correct and keeps tenant isolation.
- `packages/db/src/write-path.ts`: `commitChange` runs, in one `runWriteTransaction`, authorize,
  checks, validate, apply, then `logTables(tx)` once, `writeAudit` (flag's audit table),
  `writeOutbox` (flag's outbox table plus one `jobs.due` pointer per row; now returns the events),
  then T06A's `writeFeed` on those events (`tenant.change_log` rows plus one `feed.ticks` row in a
  single statement). Every statement binds `$1 = tx.tenantId` (audit, outbox, pointer, feed CTE
  for both `change_log` and `feed.ticks`); table names come only from the closed maps
  `INSERT_AUDIT`/`INSERT_OUTBOX` keyed by `AuditTable`/`OutboxTable`, never from data. Event
  validation is unchanged (`checkedEvent` per event before its insert, malformed `feed` refused
  with `InvalidChangeError` inside the transaction, so it rolls back). Nothing of either side was
  lost: T06A's `writeFeed`, `recordRow`, `subjectRow`, `INSERT_FEED` are byte-identical to main;
  T11A's `logTables`, `insertEvent`, two-table `LOCK_EVENT`/`PROCESS_WHEN_ALL_DONE`/`OPEN_TOPIC`,
  `settleOutboxRows`, `updateOutboxRow` are as on 3aee9061. `logs.ts` is unchanged by the merge.
  T06A's product code reaches the log tables only through `commitChange` (`log-tables` check ok).
- `docs/contracts/tenancy.md`: a sentence-by-sentence comparison finds every sentence of
  3aee9061 present word for word, and every sentence of 022739db present except the two that T11A
  itself had already reworded before this merge (§5.2 opening, §5.4 `processOutbox` claim), which
  T06A did not touch. T06A's §1.9 and its §5.1 sentence pair are word for word, placed after T11A's
  `logTables` sentence and before "It resolves to the result of `apply`", consistent with the code
  order (audit, outbox, pointers, then feed; feed has one table whatever the flag).
- `packages/db/test/contract/write-path.test.ts` (frozen): the only change against the git merge
  result (sha 9030c07e…, recomputed by reverting `NAMED`) is `NAMED` reading `outbox_v2 union all
  outbox`, exactly as T11A's `OUTBOX`. Expectations unchanged (3 on success, 0 after a throw or a
  refused change); a write to both tables or to the wrong one would still fail (6 or 0). Both flag
  states proven: legacy in `pnpm test:contract`, v2 in `pnpm test:logs-v2` (verbose run confirmed
  all 18 cases of the file executed (none skipped) under `LOGS_TEST_FLAG=v2`).
- `change-feed.test.ts`, `change-feed-read.test.ts`: only the `from` source changed to
  `AUDIT_LOG_SOURCE`/`OUTBOX_SOURCE`; no assertion changed; both pass under legacy and v2.
- `docs/DECISIONS.md`: record chain verified against the manifests: 3aee9061 holds tenancy
  997d572f… and write-path test 2c616cca…; 022739db holds 763a7c4e… and b7cba74b…; merge lines
  997d572f+763a7c4e → df6f6567 and 2c616cca+b7cba74b → 9030c07e, then a change line 9030c07e →
  652181f9 (current files hash to df6f6567… and 652181f9…). Converting T11A's earlier merge line
  (997d572f = merge of ac764bb9, 0cbc69c3) into a change record is the HOWTO step 3 remedy, since
  T06A's merge line also names 0cbc69c3 as a parent. The "T11A merge of main (T06A)" lines describe
  the code accurately.
- **Low (documentation, not fixed):** that converted record line (sha 997d572f…) gives the clause
  as "§5.1, §5.2, §5.3, §5.4", but 997d572f differs from main's 0cbc69c3 also by T11A's earlier,
  separately recorded and reviewed §1.4/§1.5/§1.7/§2.3 wording (record lines aa4c5215…, 1e6a0fde…,
  1b271163…), which ac764bb9 already contained. I checked that wording too: it is T11A's text
  unchanged. The clause field is incomplete but the content is correct and reviewed.

## Commands run

- `pg_ctlcluster 16 main start`: cluster already running.
- `pnpm test packages/db/test/write-path packages/db/test/contract/write-path.test.ts packages/db/test/change-feed.test.ts packages/db/test/change-feed-read.test.ts packages/db/test/logs`: 11 files, 116 tests passed.
- `pnpm test:logs-v2`: 11 files, 83 tests passed.
- `pnpm test:contract packages/db/test/contract`: 7 files, 1501 tests passed.
- `LOGS_TEST_FLAG=v2 ERP_CONTRACT=1 npx vitest run` on the frozen write-path test and both change-feed tests (verbose): 52 passed.
- `node tools/checks/frozen.mjs`: "frozen ok: 52 frozen files match the manifest".
- `node tools/checks/log-tables.mjs`: "log-tables ok: 3065 files".

## Changed frozen files

- `docs/contracts/tenancy.md`
- `packages/db/test/contract/write-path.test.ts`

## After writing this report

- `node tools/checks/frozen.mjs --reviewed`: "frozen ok: 52 frozen files match the manifest and are reviewed" (exit 0).
