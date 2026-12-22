# TS6ES02 · Comparing two databases: what changed, was deleted, was created (LAST STEP BEFORE THE MERGE)

Group 1 (before the merge of `main`): this step needs nothing of tracks TS6A, TS6B, TS6D or T11F.

## Outcome

`packages/records/src/store/compare.ts` walks the records of one tenant in two databases, the copy and the live one, and
says which differ, in pages that can stop anywhere and go on (Q30.83; design part 30, 2.25 step 4 and 3.6). Staff see
its report; TS6ES08 walks it to copy back "everything changed" or "everything deleted". Ids and counts only: it never
selects a value of a record.

```ts
export type TenantReader = Pick<TenantDb, 'tenantId' | 'read'>;
export interface CompareCursor { table: string; after: string | null }      // plain JSON, kept by the caller
export interface RecordDifference { typeId: string; id: string; kind: 'changed' | 'deleted' | 'created' }
export interface ComparePage { differences: RecordDifference[]; counts: Record<string, { copy: number; live: number }>;
  next: CompareCursor | null }
export function compareRecords(copy: TenantReader, live: TenantReader, options: { types: readonly RecordTypeDef[];
  cursor?: CompareCursor | null; pageSize?: number; typeId?: string }): Promise<ComparePage>;
export interface CopyReport { types: { typeId: string; copyCount: number; liveCount: number; changed: string[];
  deleted: string[]; created: string[]; truncated: boolean }[] }
export const REPORT_IDS_PER_LIST = 10_000;
export const REPORT_IDS_TOTAL = 100_000;
export function addToReport(report: CopyReport | null, page: ComparePage, limits?): CopyReport;   // pure
```

- **What the kinds mean**, for a record that is not deleted on at least one side: `changed`: on both sides, and `version`
  or `updated_at` differ (both, because an in-place restore can bring an old version number back with other values);
  `deleted`: not deleted in the copy, deleted or gone live; `created`: not deleted live, deleted or absent in the copy.
  Counts are records that are not deleted.
- **How.** One merge by id over the table of all `json` types, then over each `table` type's own table (`types` names
  them). Each side reads at most `pageSize` (default 5,000) rows `id, type_id, version, updated_at, deleted_at is not null`
  after the cursor, in the order of the primary key `(tenant_id, id)`, keyset, never offset, each page its own short read
  transaction, with `tenant_id` in the condition beside the row policy. The page ends at the smaller last key of a full
  side, as `tablesStep` of packages/server-admin/src/restore/count.ts does (read it: it counts keys per table for a
  restore and knows no versions, so it is a pattern, not something to call). Times are compared as text of the
  database at microsecond precision, in UTC.
- Each side names its table by **its own** transaction's layout (`tx.storage.records`), so a copy in `legacy` compares with a
  live tenant in `split`. The two readers must be of one tenant (`TypeError`). `typeId` keeps only that type's rows in
  `differences` and `counts`.
- A type that exists only in the copy or only live is compared like any other; the ids come from the rows.
- **Report.** At most `REPORT_IDS_PER_LIST` ids per list and `REPORT_IDS_TOTAL` over all lists (30 types with full lists
  would be a row of 36 MB); `truncated` is true for a type whose list lost an id; the counts are always whole. Types in
  id order.
- Millions of rows: the walk holds one page in memory; 1,000,000 records are about 200 page pairs.

## Read

- docs/design/part-30.md 2.25 step 4 and 3.6; docs/HOWTO.md "Name a record table in SQL"
- packages/server-admin/src/restore/count.ts lines 120 to 330 (the merge of two sorted sides)
- packages/records/src/store/write-back.ts and get.ts (TS6ES01: the explicit layout)
- packages/records/src/testing.ts (`insertRawRecord`, `sampleSchema`); packages/db/src/testing.ts
  (`createFromScratchTemplate`, `LOCAL_SUPERUSER`); packages/db/test/dated/scratch.ts (scratch databases of a test file);
  packages/db/src/tenant-db.ts (`tenantDbFor(tenantId, role, env)`: a reader of the scratch database)

## Owns

- packages/records/src/store/compare.ts, packages/records/src/index.ts (added exports: ids and counts, as `countLiveByType`),
  packages/records/test/copy-back/compare.test.ts, packages/records/test/copy-back/kit.ts (new)

## Done when

- `pnpm test packages/records/test/copy-back/compare.test.ts` passes (at least 14 cases), with the tenant in the shared test database as live
  and in one scratch database as the copy, and a neighbour tenant in both: each kind and each way into it (deleted and
  gone, deleted in the copy and live now, equal version with another `updated_at`); `json` and `table` types; every page
  size from 1 to 5 over a small set gives the same result as one page; a cursor put through JSON goes on right; the live
  side written to between two pages; `typeId`; another layout on each side; the neighbour never appears; a hidden marker
  value in every field of a record appears nowhere in pages or report; both limits and `truncated`
- `explain` of both page statements with 20,000 rows uses the primary key and sorts nothing (a case)
- `RECORDS_TEST_LAYOUT=legacy pnpm test packages/records/test/copy-back` passes
- the report has `Plan changes needed:` with what TS6ES07 and TS6ES08 must know, or "none"
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Values, writing anything, the database of the copy (TS6ES06a), storing the report (TS6ES07). Rule 14: no search.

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
