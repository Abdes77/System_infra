# TS10Bmerge4: independent review of the fourth merge of main into track TS10B

Reviewed: `bb55015c0` (parents `9c3aadcce`, `3e7bada16`), `753fc65a1`, `7c04b4236`, `d6cb5483f`, by an agent that did not see the
work. The code was read before the builder's report.

**Verdict: approved after repairs.** The repairs are one test and two comments; no behaviour changed.

## Frozen contract files changed by the merge

| File | State | Judged |
|---|---|---|
| `docs/contracts/tenancy.md` | merged, then §2.5 changed for migration 3815 | §2.5 keeps main's sentences (`close_tenant_writes` too) and ours; the new clause says what 3815 does. Stricter than before for `erp_admin`, not looser. |
| `docs/contracts/records.md` | merged | §6.1 holds main's `beforeWrite` and our `RecordTypeMovingError`; §1.10 and the lines on `fieldSql` and the index are ours, unchanged. |
| `docs/contracts/configuration.md`, `docs/contracts/permissions.md` | main's file | same hash as main |
| `packages/config/test/contract/format.test.ts`, `packages/db/test/contract/platform-api.test.ts`, `packages/server-admin/test/contract/templates.test.ts` | main's file | same hash as main |

Compared by script: manifest of HEAD against both parents. No other frozen file differs from either.

## The restore functions and migration 3815

`packages/db/migrations/tenant/3815_restore_rule_documents.sql` is the function of 3814 with four names added at `compare`
(`diff`: nothing else). 3811 to 3814 are unchanged.

**Do the two changed cases of `packages/db/test/documents/tables.test.ts` break a promise of main?** No promise about a restore; they do
change what main's test said of the bare SQL function. The refusal is right by main's own written rules:

- `docs/RUNBOOK.md` (main, "`changed_since:<table>`"): "a table of posted documents changed after `at`; those are never rewound".
- `docs/design/part-38.md` 2.4, kind `guard`: the run is refused `changed_since:<table>` when the live rows differ from the snapshot's.
- `docs/DECISIONS.md`, T15DS02: `restore` was rejected for these tables; `docs/ARCHITECTURE.md`, track T15D, says the same.
- `docs/contracts/tenancy.md` §1.4: the app roles have no `DELETE` on the three invoice tables, and `SELECT, INSERT` only on `document_renders`.

On main a run reaches `restore_swap` only after `guardsChanged` found the rows equal, and `guardTableRewound` refuses again after it. So
"damaged invoices are written back" was never reachable by a restore. Main's case proved that the guards let the owner's insert
pass; `functions.test.ts`, "guard owner: tenant_fn.restore_swap puts posted rows back into a locked month", is unchanged and still proves it.

Making main's two cases pass again needs `replace`. Tried in a transaction that was rolled back: as `erp_admin`, `restore_stage_put` and
`restore_swap` with one made-up posted invoice.

    3815 (compare): P0001 changed_since:rt_invoice
    with replace:   {"rt_invoice": {"deleted": 0, "inserted": 1}}

With `replace` the staff role forges a posted invoice. The review of T15DS01 accepted that as the functions' purpose; this track closed it for
every table it may not write (3811). I left 3815 and the two cases as they are. They assert more than they lost: every order of the tables,
each table alone, the exact error, and that nothing was written. What did get lost was any proof that a workspace with posted
invoices can be restored at all: the only complete run of the suite is of a tenant without invoices. Repaired (R1).

**The count of deleted `guard` rows** (`packages/server-admin/src/restore/replay.ts` `guardTableRewound`, `swap.ts`): right. It is left out only when the
function wrote nothing (`deleted` and `inserted` both 0); a missing answer gives `NaN` and refuses. The rows are compared
before and after in every case, after the records lock is held exclusively and the rows are locked. Main's four cases "V: an invoice ... refuses
the swap" are unchanged and pass.

## Findings

| # | Severity | Where | What | Done |
|---|---|---|---|---|
| R1 | medium | `packages/server-admin/test/restore/swap.test.ts` | No test restored a workspace with posted invoices to the end. With 3814 that failed as `invalid_table`, and only `rule.test.ts` told. | New case: V's run ends `done`, its files are back, every invoice row has the same `xmin` and content. |
| R2 | low | `packages/server-admin/src/restore/swap.ts`, `swapChange` | The comment said a `guard` table is replaced below; none is any more. | Corrected. |
| R3 | low | `packages/server/src/middleware/procedure-errors.ts:18` | The merge left `/**` twice above `retryRefusal`. | One removed. |
| O1 | medium, open | `packages/server-admin/src/restore/deleted.ts`, `versions.ts`, `lifecycle/export-columns.ts` | They know `records` and `records_v2` only. The builder's report gives them to TS10BS28, but "Owns" of `autobuild/steps/TS10BS28.md` names none of the three and speaks of `guardTableChanged`, which is gone. A builder reads the brief, not that report. | Not mine to edit: the orchestrator must put them into the brief before TS10BS28 starts. No type can move before TS10BS26 and 27, which wait for it. |

## 1. Tenant isolation, sign-in, permissions

- `packages/db/src/tenant-db.ts`: compared with each parent. Main's `waiting`, `markHeldUp`, `noteWrite`, `endPool`, and our placements in the third
  statement of a write and the second of a read are all there; order of statements and the lock key unchanged.
- `packages/records/src/store/*`: `refuseWhileMoving` is first in `locked().authorize`, the create, the owner, the number fill, the computed values, the
  delete rules and the four system writes. Main's document locks, `beforeWrite`, `written` and branch actions are kept. A branch names its
  target through the placement and still asks the target's own access.
- `middleware/rpc.ts` differs from main in a comment only; `procedure-errors.ts` maps one error more; `workflows-step.ts` keeps main's failure
  hook and our rethrow. The answer of `RECORD_TYPE_MOVING` holds the type id and the wait.

## 2. Readers and writers of record rows

Searched: every name of a record table, `jsonRecordTable`, table names built from a variable, and every test of `type.storage` in `packages/*/src`.
On the request and job paths all go through `tableOf`, `placedType`, `recordTables` or `rowValues`. `fieldsWithValues`, `untouchedSince`, `countLiveByType` and the
intake's links leave out what a moved type left behind. Outside them are the restore and the export (`stage`, `count`, `swap`, `replay`, `export`: owned by
TS10BS28; the three files of O1), `records-split.ts` (the older copy between the two shared tables) and tools for the shared tables.

## 4. RECORD_TYPE_MOVING

Read every call of the store's writes in `packages/server/src`. The runner queues the job again without using an attempt; the last attempts of
`workflows.step`, `inbox.reply` and `inbox.send` hand it on; the assistant's door and the AI's proposals answer it. `workOnRun` of the intake ends a run on
any error of the last attempt but `TENANT_BUSY`; no intake job writes a record today, so it cannot meet this one. Whoever lets one write
records must except it there. Swallowed on purpose, recorded under TS10BS02: the `ai_state` mirrors and the records of discarded drafts, after their
change is committed. Clients: the offline queue waits and repeats; an import says the outcome is not known and does not repeat; the inbox has a sentence.

## 5. The other changed tests

None is looser. `leaving.test.ts` asks the table of the tenant's layout; `index-use.test.ts` waits for the log before its vacuum; `write-statements.json` differs in the
two number fills, main's `any($2)`; `written.test.ts`, `refused.test.ts`, `rule.test.ts`, `guard-prints.test.ts` and `binding-session.test.ts` ask for more than before.

## 6. Shared documents

Compared by line with both parents and the merge base (`docs/**`, `CLAUDE.md`, `THIRD_PARTY.md`, `.env.example`, lockfile, the shared files of `autobuild/`). Of main only the two
contract lines merged above and the one sentence of `JobContext` differ; none is lost. Of ours one CONTRACT line became a change line, with its reason.

## Commands

| Command | Exit | Result |
|---|---|---|
| `pnpm test packages/db/test/documents packages/db/test/restore packages/server-admin/test/restore packages/server/test/isolation/tenant-restore.test.ts` (before the repairs) | 0 | 38 files, 460 tests |
| `pnpm test packages/server-admin/test/restore/swap.test.ts` (after) | 0 | 33 tests |
| `pnpm test` on server isolation, records-moving, assistant, request-path; records move, documents, store, written, fields-with-values, moving-error; db index-use, write-path, tenant-tables, tenant-lock, storage-state, lifecycle; jobs; blocks list, inbox; runtime offline-app; server-admin intake-profiles, lifecycle | 0 | 268 files passed, 1 skipped; 8,423 tests passed, 3 skipped |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | 0, 0, 0 | |
| the forged invoice as `erp_admin` on `erp_test`, rolled back | 0 | above |

Not run: the full `pnpm verify` (as asked), `test:legacy`, `test:split`, `test:contract:indexed`, browser suites, KPIs. No full verify with exit 0 exists on this merge yet.
