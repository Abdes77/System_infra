Verdict: APPROVED, by reading only: no MUST found in the merge or in S4; it holds once the full verify that is running elsewhere is green.

Independent review of the two newest commits of `claude/final-build-t15d-f`. The reviewer did not see the work. Nothing was executed:
no test, typecheck, lint, check or database query (a full verify ran on the shared database at the time). Everything below is from
reading the code and from git. No tracked file was changed.

# Reviewed commits

- `5496f2460a93206e7eb3db8c3de64293f92bcdcb`: T15D merge 8. Parents `63b57790f09fd68158ebb6ad978389c77c05056f` (track) and
  `67c333883bac64b821d6bb8af80b5030eb5450c0` (main, chain F's bundles 2 and 3). Merge base `dc560ea14ebc7c5e8dbeba7698a3da7b8dd73bcb`.
- `2593b59e1d8245d7644bb965b47c9600d6d8101d`: S4, an account with a posted financial document is not deleted by the automatic job.
  Parent `5496f2460a93206e7eb3db8c3de64293f92bcdcb`.

# The four named files

- `docs/contracts/configuration.md`: sha256 `dcee9f62…e6cca0` at both commits. It is byte for byte the clean three-way merge
  (`git merge-file`) of the track's `5f679dee…` and main's `7dcf87ce…` over the merge base: the joined text of both sides, nothing
  written by hand. Its merge line in `docs/DECISIONS.md` names exactly these three hashes. Judgement: right.
- `docs/contracts/records.md`: sha256 `51a0effa…c173be`. The clean three-way merge of `e257a7f4…` (track) and `89889297…` (main):
  the track's §3.1 and §3.2 beside main's §3.4 (`AccessBranch.action`). Merge line true. Judgement: right.
- `docs/contracts/tenancy.md`: sha256 `3c7bd473…dac9fe`. The clean three-way merge of `936b80cc…` (track) and `9017299c…` (main):
  the track's §1.4 (its five tables) beside main's §1.7 (`door_*`). Merge line true. Judgement: right.
- `packages/server/test/isolation/not-compared.test.ts`: not a frozen contract file. Main did not change it since the merge base,
  the merge took the track's file unchanged, and S4 does not touch it. The track's earlier change widened the list of functions
  that build a statement at run time from two to four (`document_guard`, `document_line_guard`) and added a case that pins their
  three statements word for word and counts every `execute`. The one name put in is `tg_argv[0]` through `%I` under `tenant.`, set by
  the migrator when the trigger is made, never by a caller. Judgement: the widening is held by a stricter case; nothing weakened in
  the two reviewed commits.

`tools/contract-frozen.json` holds the three merged hashes. No file under `packages/*/test/contract/` differs from either parent.

# Findings

## MUST

None.

## SHOULD

### S1. The record line of merge 8 says something of main's side that the code does not do
Where: `docs/DECISIONS.md:15216` ("`restore/swap.ts` compares the guard triggers of the snapshot with the live ones (main)").
What the code does: main's side is `guardPrints` (in `prepare`) and `guardsChanged`
(`packages/server-admin/src/restore/swap.ts:632`): the tenant's ROWS of every `guard` table, as one hash per table, snapshot
against live, asked again under the writers' lock. No trigger is compared anywhere in `packages/server-admin/src/restore/`.
Failure scenario: somebody who reads the line believes a changed or dropped `document_guard` trigger refuses a restore, and builds
on it. It does not.
Smallest repair: one new line at the end of `docs/DECISIONS.md` that corrects it ("merge 8, correction: main's side compares the
rows of the `guard` tables of the snapshot with the live ones under the lock, not triggers"). The rest of the line is true: both
checks stand (swap.ts:632, 645, 690), `links.ts:315-317` holds both rules, `finance.periods` follows `lifecycle.auto_delete`, and
71 keep, 60 restore and seven guard are the sums of the merged `TENANT_TABLES`.

### S2. A tenant whose question fails at once, hour after hour, is named by no alert
Where: `packages/server-admin/src/lifecycle/auto.ts:279` and the `catch` below it; `packages/server-admin/src/lifecycle/posted-asks.ts:46`.
Scenario: the tenant's database answers the question with an error at once (a broken row, a missing grant after a migration). No
operation is made (`createFailed`), which is right: no answer is a refusal. But the only traces are a log line and one error report
per hour. `deletion_withheld` needs an operation, `lifecycle_failed` needs a failed one, `deletion_untold` is about the address. The
tenant stays closed and undeleted for ever and nothing a person watches says so.
It delays and deletes nothing, and the key is on for nobody: it need not hold this merge. Before the key is given to any account:
an alert rule on the platform rows alone (closed, key on, due for more than a day, no operation and no hold), or write the failed
try as a `failed` operation with `posted_unreadable` so that `lifecycle_failed` shows it.

## MAY

- M1. `packages/server-admin/src/lifecycle/delete.ts:820`: a look without an answer throws, so five tries about a minute apart end
  the deletion `failed`; the next one comes after 24 hours with a new email and 7 new days. A tenant database that is away for five
  minutes at the hour of the deletion costs the customer a second notice. Answering `{ wait: now + some minutes }` for
  `posted_unreadable` before the line would keep the same operation and its notice. Not wrong as it is.
- M2. `packages/server-admin/src/lifecycle/delete.ts:1220-1225` with `packages/db/src/purge.ts:165`: when the closing transaction
  finds a posted document on a tenant whose hosting row was `read_only` already (closed by an earlier committed closing, or by a
  move), the operation ends `posted_documents` and the file head says "open for writes", but the tenant stays `read_only`. No app
  path reaches this (nobody can post while it is closed); only the owner writing in the database does. One clause in the runbook's
  "Kept for its posted documents": if every write answers TENANT_MOVING afterwards, the owner opens it with `hosting.set_state`.
- M3. Commit `5496f2460` alone is not consistent: `packages/server-admin/src/lifecycle/export-columns.ts` (main) names the columns
  an export holds, and the track's five tables (`rt_invoice`, `rt_invoice_line`, `rt_invoice_tax`, `document_renders`,
  `period_locks`) get their rows only in `2593b59e1`. The two commits must land together, and a bisect must not stop between them.
- M4. `packages/server-admin/src/restore/swap.ts:632` and `:645-690`: since the merge two checks guard the same tables. For a write
  that committed before the swap took the writers' lock, main's check decides first with the same code, so of the track's three
  cases "V" in `packages/server-admin/test/restore/swap.test.ts` only the one that holds a row lock across the swap still needs the
  track's own guard to be refused. Fine as defence in depth; worth one planted fault (below).
- M5. `packages/db/src/purge.ts:165` (`closeTenantUnless`): the new try after an authentication failure (`poolAfterAuthFailure`) looks
  only at the error's code, so a 28P01 raised by the platform database inside `keep` (the checkpoint) would also drop the tenant
  pool and run the closing a second time. Both tries roll back; no harm, one wasted transaction.

# Part A: the merge

1. Files both sides changed, result compared with both parents. For each of `packages/records/src/store/{links,history,owner,get,rights}.ts`,
   `packages/records/src/{index,contract}.ts`, `packages/records/src/model/index.ts`, `packages/server/src/procedures/{audit,formulas}.ts`,
   `packages/server/src/testing.ts`, `packages/config/src/{contract,features}.ts`, `packages/config/src/format/schema.ts`,
   `packages/api-contract/src/schemas/config.ts`, `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts` the lines the
   merge added to the track's file are exactly main's own lines since the merge base, and the reverse. No rule of either side is lost.
   - `links.ts:313-331`: main's condition (`target.cascade?.has(id) ?? true`) sits inside the track's structure. A cascade that the
     restore does not name falls to the track's `clear`, which never empties the field that names the document of a line, then to
     `prune`. A document that is not a draft is not read at all (`liveRow`, `notFixed`), so no delete rule, also none queued by a
     restore, touches a posted document.
   - `history.ts`: the track's `writeVersions` and main's `lastDeletes` and `carryDeletes` stand side by side; `carryDeletes` writes
     delete rows of `record_versions` only, filtered by the transaction's tenant.
   - `swap.ts`: order under the transaction is the run's advisory lock, the writers' lock, main's `guardsChanged` (live rows against
     the snapshot's), `checkReviewed`, `lockBeforeSwap`, the track's `lockedGuardPrints` (rows locked by id), the replace, the layout
     check, the track's `guardTableRewound`, then main's `keepDeleted`. `keepDeleted` writes `records` or `records_v2`, the links,
     unique keys and search rows of the kept records, detaches their files and empties the formula hashes; it writes no `guard`
     table, so running after the track's check loses nothing. The `guard` tables stay out of the raised versions (`versionedNow`,
     swap.ts:513-521, the track's rule in main's new function). The header's lock order names both.
   - `tenant-tables.ts`: `period_locks` keep, the three invoice tables and `document_renders` guard, main's `voice_recordings` and
     payment tables keep. `features.ts`: all three new keys present, described "off unless granted".
2. What came from main and does not know this track.
   - Record writers (imports of Notion and monday, CSV, workflow steps, schedules, the unique recheck): all through the record
     store; a search of main's added lines found no statement that writes a typed table or `tenant.records` directly except the
     restore's `keepDeleted` (json records only) and `carryDeletes`. The store's document rules and the triggers apply to them.
   - Restore: above. A record deleted since the restore point in a typed table is a changed `guard` table, so the run is refused
     rather than rewound.
   - Staff write paths: `recordTypeMoves.*` writes a request row in `platform` only; staff jobs and archive exports read.
   - Jobs (`packages/jobs/src/account.ts`): a rule about whether a job runs for an unpaid or closed account; it deletes nothing.
   - Payments (`tenant/4531` to `4533`, `packages/server/src/tenant-payments/`): no reference to `rt_invoice` or to a paid amount of
     a document; the three tables are `keep` at a restore. They are purged with the tenant like every other table.
   - Hidden fields: main's `records.uniqueStatus` and `uniqueRecheck` now leave out a field hidden from the caller, through
     `effectivePolicy`, which holds the track's read-only system columns too. `fieldsWithValues` answers field ids only.
   - The reverse: `holdReadable` (main, comments) takes `for key share` on a document row; it meets the track's `for update` locks
     only by waiting, never in a cycle, because it holds no second row.
3. Record lines. The four lines that became change records (configuration.md `f3148995…` and `5f679dee…`, records.md `e257a7f4…`,
   tenancy.md `936b80cc…`) tell the truth: for each, git shows the merge commit that first held the file at that hash
   (`a36d9255c`, `79e7935b7`, `78f24dd26`, `78f24dd26`), its two parents hold the file at exactly the two hashes the line names, and
   the file is the clean three-way merge of them ("joined unchanged"). Main's `docs/DECISIONS.md` does name `ab3cf6e1…`,
   `9bfb1564…`, `3909c1a0…` and `164b3f1a…` as a merge parent in a merge line of its own, which is the reason given. In the merged
   file each of the six parent hashes of the three new merge lines is a merge parent once and a recorded hash once. Clauses named
   are the ones the hunks show. `docs/HOWTO.md`, "How to change a frozen contract", step 3, is followed. One wrong sentence: S1.

# Part B: S4

Own findings were formed first; the two earlier reviews were read afterwards. Their open points (the instructions that led staff to
a deletion by hand, the mark kept after a failed closing, the hanging database, the stale texts, the runner that slept through its
lease, the count instead of an existence question, the candidates of one dead database, the runbook's statement on the wrong
database) are all repaired in `2593b59e1`. The repairs nobody had reviewed:

- **The checkpoint under the lease inside the closing transaction** (`delete.ts:997-1006`, `957-967`; `purge.ts:165-200`). Order in
  the tenant's transaction: limits, `close_tenant_writes` (hosting lock whole, 2 s wait), read only, `hosting.enter` (sets the
  tenant, refuses a database that no longer holds it), the existence question, then the fenced checkpoint in a platform
  transaction of its own, then commit. A runner without the lease throws there and its closing goes with the rollback. After the
  checkpoint the lease is fresh for 60 s and the tenant's transaction may stand idle 10 s at most, so no other runner can end the
  operation between the checkpoint and the commit. A deletion past its mark cannot be cancelled by staff (`cancelOperation`).
- **Can a mark be cleared while a closing commits?** No. The mark goes only after `TenantNotClosedError`, which needs `provedOpen`
  (`purge.ts:140`): a write's own `hosting.enter` in a transaction that is always rolled back. It needs the shared lock that a closing
  holds whole until its commit is visible, so it sees `read_only`, or runs into its 2 s, and both keep the mark. A session left
  behind whose COMMIT was never sent can only roll back. A lost answer of the checkpoint's own commit ends as `lease_lost` with
  the mark kept.
- **Can a posted document be removed by an automatic path?** None found. Creation, notice, `check`, every `retain` slice, the line
  and the closing transaction ask; the first removal follows only a closing that committed after a clear "none", with every write
  under way decided. A retry asks again while `filesRemoved` is null. `deleteTenant` has no other caller than the runner and local
  tools. Not recognised, as documented: an invoice kept as a record of the customer's own type.
- **Does an error or a time-out ever count as "none"?** No. `anyPostedDocuments` and `postedDocuments` throw without a boolean;
  `askPosted` turns a throw into null and `mayDelete` throws `posted_unreadable` on null and refuses anything but `false`; the hourly
  part and the notice skip on a throw; a throw inside `keep` rolls the closing back. `status` is `not null`, so no row escapes
  `status <> 'draft'`. An empty registry gives a statement that fails, not a "none".
- **Holds of the hosting lock.** Per tenant only (an advisory lock on the tenant's id); nothing here stops a whole database. Bounded:
  2 s for the lock, 10 s per statement, 10 s idle in transaction, 2 s per statement of the checkpoint. A hung platform pool ends the
  tenant's transaction by the idle limit. Deadlocks: nobody holds the operation's row while waiting for a hosting lock, and the
  tenant's platform row is not held while the tenant's database is asked (the question comes before `beginRemoval`'s transaction).
- **Is a refusal without effect?** In the hourly part and at the notice: nothing queued, nobody told. In `check`: before Stripe is
  asked. Late (a document posted after `check`): the subscriptions are cancelled and the audit files registered, both named in the
  runbook; no row of the tenant is touched and the closing is undone. See M2 for the one state it does not put back.
- **Can a healthy tenant starve?** The candidates take turns by database, a database that hangs or is away is skipped for the rest
  of the run, a question cut short near the end of the run says nothing of its database, tenants with a hold leave the list, and
  the notices keep a reserve. What is left is S2 (no alert) and M1 (a new notice after five failed tries).
- **Logs and alerts.** Tenant id, database id, a scrubbed error, a day. No content of a customer.
- **The texts.** The alert `lifecycle_failed` and the runbook no longer send staff to `tenants.delete` after an automatic failure,
  and the statement staff run uses `hosting.enter`, so a wrong database refuses instead of answering 0.

The two known gaps, given that the keys stay off for every account:
- A deletion by hand does not ask about posted documents (S4-S1, step S5a). It need not hold this merge: without the invoicing key
  no account can post, so no posted document exists for staff to remove. It must be closed before that key is given to anybody,
  because the runbook's look is then the only guard.
- Payments without a posted invoice are deleted with the account by design. It need not hold this merge either: `payments.tenant`
  is off, the provider keeps the money's own record, and an account with a posted invoice is kept whole, its payments included.
  Decide the keeping of payment rows (`RETAINED_ON_DELETION` is empty) before both keys are on for one account.

# Part C: the project's rules

- `getTenantDb`: the question goes through `getTenantDb(tenantId, 'admin').read`. `closeTenantUnless` opens the admin pool itself,
  inside `@erp/db`, as its neighbour `closeTenantToChanges` does; it has to, the question must share the closing's transaction. It is
  in both inventories (`packages/db/test/write-path/exports.test.ts`, `packages/server-admin/test/tenant-access/logged.test.ts`), its
  transaction is read only after the mark, and row security binds it to the tenant that `hosting.enter` set.
- `commitChange`: no new write of tenant data. The restore's writes stay inside the swap's one `commitChange`.
- No statement joins `platform` and `tenant`: the new alert rule and the candidates read `platform` only.
- Migrations: the merge adds main's files, changes or removes none, and no number is used twice; S4 has none.
- Tests whose expectation changed. Merge: `packages/db/test/tenant-tables.test.ts` (the sums of both sides: 71, 60, 66, seven),
  `packages/api-contract/test/contract.test.ts` (both sides' keys), `packages/i18n/test/i18n.test.ts`,
  `packages/server/test/billing-stage/matrix.test.ts` (both lists), `packages/records/test/owner/callers.test.ts` (a comment). S4:
  `mayDelete` takes a fifth argument in `line.test.ts`; the two error cases of `close-writes.test.ts` expect the new type and the
  old failure as its cause; the rule count rose; `pools.test.ts` got a role parameter and keeps the client cases;
  `logged.test.ts` and `exports.test.ts` name the new opener. None asks less than before. No test was deleted by either commit.
- No file copied from elsewhere in either commit's own lines (rule 7); main's `THIRD_PARTY.md` rows came with main.

# Cases worth running

- The full verify on `2593b59e1`, and the planted faults the builder listed, each seen red.
- A planted fault in `guardTableRewound` and one in `lockedGuardPrints`: `swap.test.ts`, case "paid by a transaction that locks a
  second one while the swap waits", must turn red (M4).
- A restore with a record kept deleted (`keepDeleted`) that a posted invoice names as its customer: the swap goes through, the
  invoice row is unchanged, and the queued delete rules leave it alone.
- The stalled runner (`line.test.ts`, "a runner that slept past its lease…") with the checkpoint taken out of `keep`: red.
- An automatic deletion whose tenant is `read_only` before the closing and has a posted invoice (M2): the state of the hosting row.
- A tenant whose question fails at once for three hours in a row: what staff can see (S2).
- An export of a tenant with posted invoices on `2593b59e1`: the five tables are in the archive.

# Not checked

- Nothing was executed; whether any test passes is not known to this review.
- The 3,000 files main brought outside `packages/records`, `packages/db/src`, `packages/server-admin/src/{restore,lifecycle,record-type-moves}`,
  `packages/jobs/src/account.ts`, the unique procedures and the files both sides changed: the client app, the importers, billing,
  experiments, sign-in. They had their own reviews on main.
- Whether the tenant's move job refuses a staff request to move a type that already stands on a fixed table (the request itself
  only writes a platform row).
- Whether the reconcile that follows `keepDeleted` (every formula hash emptied) writes a stored computed value on a posted
  document, and what the guard answers then; the same happens at any publish, so it is not of this merge.
- Grants and row security of `erp_admin` on the document tables were read in the migration, not tried; behaviour behind a
  connection pooler and timings on large tables.
- The merged shared documents (`ARCHITECTURE`, `RUNBOOK`, `BUILD_REPORT`, `KPI_LOG`, `THREAT_MODEL`) beyond the lifecycle sections and
  the record lines.
