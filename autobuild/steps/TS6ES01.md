# TS6ES01 · The record store writes a record back from a copy

Group 1 (before the merge of `main`): this step needs nothing of tracks TS6A, TS6B, TS6D or T11F.

## Outcome

`@erp/records` can put one record back as an older copy of it says: a record changed since gets the copy's values, a
record deleted since is brought back with them (Q30.84; design part 30, 2.26). `docs/contracts/records.md` §6.10 says
"There is no restore": this is the one operation that brings a deleted record back, for the platform's own staff tool,
never for the API. It goes through the steps every write of the store takes, so links, unique keys, search, index,
history, audit and change feed stay right; a raw row copy would break them. TS6ES08 calls it once per record.

`packages/records/src/store/write-back.ts`, exported **only from `src/system.ts`** (`@erp/records/system`), never from
`src/index.ts`, and not a member of `RecordStore`. `docs/contracts/permissions.md` §6.1 and its frozen scan name the files that
may import that module, so no API handler can reach these two functions; a policy alone would not keep them away, because
an owner's role is an unconditional "everything" too. `write-back.ts` itself does not import `system.ts`:

```ts
/** The restored copy a value comes from: its id, the request, the moment (stored date-time form, UTC). */
export interface CopySource { copyId: string; requestId: string; at: string }
export interface CopiedRecord { id: string; values: Values }          // stored forms, as `readCopied` answers
export interface WriteBackResult { outcome: 'updated' | 'restored' | 'unchanged' | 'purged'; version: number | null;
  missingFiles: string[] }
export function readCopied(db: Pick<TenantDb, 'read'>, type: RecordTypeDef, ids: readonly string[]): Promise<CopiedRecord[]>;
export function writeBackRecord(deps: RecordStoreDeps, typeId: string, record: CopiedRecord, source: CopySource,
  fieldsThen: ReadonlySet<string>): Promise<WriteBackResult>;
```

**`writeBackRecord`** is one `commitChange` with the actor of `deps` (a staff id):

1. *Authorize.* The effective policy of the type must allow read, create, update and delete without `when` or `via`, with
   nothing hidden and nothing read-only except computed fields; else `ForbiddenError` (a second lock: half a policy would
   write half a record). Then lock the live row by type and id, deleted or not. No row at all: `purged`, nothing written.
2. *Written before?* When a `record_versions` row of this record has `cause.requestId` = `source.requestId`, answer that
   write's outcome and version and write nothing: a request that was killed and runs again never overwrites what a
   person saved after its first write.
3. *The patch.* For every field of the live type: the copy's value, or `null` where the copy has none. Left as they are
   live: computed fields (computed again), numbered fields (a number is never given back or changed), and fields that
   are not in `fieldsThen` (they did not exist at the moment: their values are newer data, not a change to undo).
   Values of fields the type no longer has are dropped. `ownerId`, `createdAt`, `createdBy` stay.
4. *Validate* as `update` does (`validateValues`, org units, the type's rules): a value that no longer fits is
   `ValidationError`, nothing written. `not_unique` likewise when another live record holds the value now.
5. *Files.* `claimFiles` lets a system write add no file. A file id of the copy goes back only when its
   `tenant.file_objects` row belongs to exactly this type, record and field and `deleted_at` is null: then `detached_at`
   is cleared. Any other id is left out of the value and answered in `missingFiles` (the daily sweep removed it 30 days
   after it was detached). A file that leaves the value is detached as today. Never take a file of another record.
6. *Write.* Version + 1, `updated_at`, `deleted_at` null. Live and nothing differs: `unchanged`, no write, no version, no
   event. For a record brought back, links, unique keys and files were released when it was deleted: give `afterSave`
   every value as `[null, value]`, while history and audit list only what differs from the stored row.
7. *History:* action `update` (the table's check allows no other), `cause` = `{ kind: 'copy', copyId, requestId, at, restored:
   true | false }`. The reader ignores unknown kinds today; TS6ES03 shows it. *Audit:* action `record.update` for a changed
   and `record.restore` for a brought back record, detail `{ typeId, version, changes, restoredFrom: copyId, at }`.
8. *Event:* `record.restored` for both, payload as the store's other events. The change feed knows that topic already and formulas recompute on `record.*`; the
   job `workflows.trigger` does not act on it. That is wanted: copying thousands of records back must not start the
   tenant's automations and mail its customers again.

**`readCopied`** answers at most 200 records (`GET_MANY_IDS_MAX`) that are not deleted in the database `db` reads, in
the layout **of that transaction** (`tx.storage.records`): the copy may be in `legacy` while the live tenant is `split`.
`rowColumns`, `tableOf` and `fieldSql` read the layout of the running live transaction and throw without one, so give the
functions you need an explicit layout with today's behaviour as default; no second copy of that SQL.

## Read

- docs/contracts/records.md §6.8 to §6.14; docs/design/part-30.md 2.26
- packages/records/src/store/write.ts, after-write.ts, attachments.ts (to line 140), history.ts (to line 260), get.ts
  (to line 145), unique.ts (header), src/sql/field-sql.ts
- packages/records/test/attachments/attachments.test.ts and test/links/delete-rules-fixture.ts (test style)
- packages/db/src/write-path.ts lines 180 to 200; packages/server/src/jobs/workflows-trigger.ts (header)

## Owns

- packages/records/src/store/write-back.ts; packages/records/src/system.ts (the exports, its header); the smallest changes in
  attachments.ts, after-write.ts, get.ts, history.ts (types of `cause`), field-sql.ts
- packages/records/test/copy-back/write-back.test.ts (new)

## Do not change

- packages/records/src/index.ts; packages/records/test/contract/**, docs/contracts/**; behaviour of `create`, `update`, `remove`, `history`

## Done when

- `pnpm test packages/records/test/copy-back/write-back.test.ts` passes (at least 25 cases), every one on a `json` and a `table` type where it
  applies: each outcome; a policy that is not `systemPolicy()` refused; the same request twice, also after a later save by
  a user; two write-backs of one record at once, and one beside a user's save (one waits, both versions in the history);
  a brought back record found again by list, search, index and unique lookup, its links and files back; a unique value
  taken since; a missing file and a file of another record; a field added since, removed since, and one whose value no
  longer validates; numbers and computed fields; a rule that refuses; both layouts for `readCopied`; the exact audit
  row, event topic and stored cause
- a case reads the code files of packages, apps and tools: nothing but `src/system.ts` imports `store/write-back.ts` (a relative
  path would pass the frozen scan by), and `src/index.ts` does not export it; `pnpm test:contract
  packages/permissions/test/contract` passes unchanged
- a case proves that `workflows.trigger`'s topics and `record.restored` do not meet (read its map, or assert the topic)
- every existing test of packages/records passes unchanged; `RECORDS_TEST_LAYOUT=legacy pnpm test
  packages/records/test/copy-back` passes (not `pnpm test:legacy <path>`: that runs its whole suite)
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Which records are written back (TS6ES02, TS6ES08), the contract text and the history API (TS6ES03). Rule 14: platform
  code, no search.

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database or service:
  `unset NEON_API_KEY` in every command you run.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s, and wait
  for it (12 to 23 minutes). It contains typecheck, lint, check and all ordinary tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests fail
  that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red twice is
  `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was checked. One
  who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit 0` alone on its
  line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- Ids and counts only in rows, reports, logs, errors and answers: never a value of a record, a URL, a password or a key.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
- No new screen and no new browser test (owner, 9 December 2026).
- **Only `packages/records/src/**` and `packages/records/test/**` (not `test/contract/`) change**, by the builder and the
  reviewer: tracks TS6A, TS6B, TS6D and T11F are open and change files everywhere else, and the gate compares. No line
  in `docs/`: a decision goes into the report as a line starting `DECISIONS:`; TS6ES03 writes it down.

## For the reviewer

What does a record look like after "deleted, unique value taken by another, brought back", "deleted by `cascade`", and "a
save with an old `expectedVersion` after a write-back"? Is there an import path around `system.ts`? Can any path reach a row, key or file of another record or type?
