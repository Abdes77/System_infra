# Spec of track TS9B: stored totals in the record store

Part 32 of `docs/plan/BUILD_ORDER.md` (work group S9, pre-computed totals; trigger: the first
dashboard over a record type with 50,000 or more records). The design is
`docs/design/part-32.md`: sections 2.2 to 2.12, 2.16, 2.17, 3.1, 4.3, 5.3, 6 (rows TS9B), 7, 8, 9
(TS9B), 10. Where this spec names something without its full shape, the shape is there.
Requirement ids `Q32.20` to `Q32.44`; step ids `TS9BS01` to `TS9BS19`; tenant migration `3200`.
Corrected on 22 December 2026 against the code of `main`: where this spec and the design differ, this spec holds; the reasons
are in `docs/DECISIONS.md` ("Final build, track TS9B") and `autobuild/steps/TS9B-common.md`, section 2.

## Where the track starts

- Tracks T00, TS9M, T02A (through T02B), T02B and T06A are merged. If their code differs from
  their designs in a detail, this track follows the code (design section 10 lists what is relied
  on).
- From TS9M: `@erp/records/rollup-plan` with `toConstraints`, `intersect`, `matchRollup`,
  `defHash`, `scopeFieldsOf`, `planRollups`, the constants and types;
  `packages/server/src/totals/shapes.ts` with the `figure` and `chart` extractors.
- From T02A: `defineJob`, `onEvent`, `defineSchedule`, `jobEvent`, `JobContext.commit`, `again`,
  queue `bulk`, `runJobsUntilIdle()`, `registerServerJobs()`; every job needs its K1 case
  `tenant job <name>: …`; a tenant without a job's feature gets the job recorded as done.
- From T02B: `tableOf(type)`, `rowColumns`, `fieldSql` choose the layout inside the transaction;
  `tenant.record_counts`; the guard and `capped` in `packages/records/src/store/totals.ts`;
  `RECORDS_TEST_LAYOUT=legacy` and `pnpm test:legacy`; the staff tenant page section "Record
  storage".
- From T06A: `tenant.change_log` (`txid`, `type_id`, `record_id`, `kind`, `version`; index
  `(tenant_id, txid)`; a row for every record write through the store; `erp_client` may select),
  `tenant.change_feed_epoch`, the horizon as `readChanges` computes it, T06A's totals memory in
  `totals.ts`.
- `totals` today (`docs/contracts/records.md` §6.7): one statement over the record table with the
  read condition in the `WHERE`; the result `{ groups, truncated }`. Writes only through
  `commitChange`; every change needs at least one event.

## Requirements

- **Q32.20 Tables.** Migration `packages/db/migrations/tenant/3200_totals_rollups.sql`: `tenant.totals_rollups`,
  `tenant.totals_rollup_rows`, `tenant.totals_rollup_members`, each protected; `tenant_fn.totals_key`, `totals_add`,
  `totals_add_1`, aggregate `totals_sum`, executable by `erp_client` and `erp_admin`, reading no table. The rows' primary key ends in
  `kh`, a generated SHA-256 of the four dimension values (long values do not fit an index entry); members carry it with an index.
  Row factories, client-role lines, and restore kinds in `TENANT_TABLES`: definitions `keep`, rows and members `transient`.
  `pnpm db:migrate` and the migration check pass; `totals_add` adds and subtracts numbers and money per currency exactly (tests
  with negative deltas, many currencies, values beyond 2^53).
- **Q32.21 Feature and result.** Feature `totals.rollups` in `packages/config/src/features.ts`
  (in no plan). `TotalsResult` gains `computedAt?: string` and `advice?: { reason }` in
  `packages/records/src/contract.ts` and in `totalsResultSchema`
  (`packages/api-contract/src/schemas/records.ts`).
- **Q32.22 Applying records.** `applyRecords` in `packages/records/src/store/rollup/maintain.ts` (entry
  `@erp/records/rollup-maintenance`): `+row -member` deltas through `totals_add` for records whose version differs from their
  member's, rows at `n = 0` deleted, members written or deleted, counts adjusted, under the tenant's advisory lock; buckets and dimension
  values with the same `fieldSql` the live query uses. Applying the same ids twice changes nothing; deletes and restores are
  applied; both layouts of T02B and typed tables work.
- **Q32.23 Building and deleting.** `buildBatch` (1,000 live records after `backfill_after`, then
  `live`, or `disabled` with `no_saving` by design 2.9 step 3) and `purgeBatch` (5,000 members and
  rows of a switched-off rollup). A stop between any two batches, then a new run, gives the same
  stored rows as an uninterrupted build (test).
- **Q32.24 Upkeep from the change log.** A pass reads the horizon `H`, the time `T` and the epoch first, then every change-log row it
  can see for the rollup's type from `cursor_txid` on, those at or above `H` included, in batches of 1,000 by `(txid, id)`; at its end
  `cursor_txid = H` and `synced_at = T`, so every change committed up to `synced_at` is in. When idle it writes only if
  `synced_at` is older than 10 minutes. Rebuild (a new rollup id, the old one `disabled` with its reason) on an epoch change, a
  cursor above the horizon, a cursor older than 12 days, or a changed or no longer allowed definition. A field with `computed` is never in stored
  totals, and a recalculation switches off a rollup that names a field it changed. Building and upkeep interleaved in any order converge to the stored
  rows of a fresh build (test with writers during the build).
- **Q32.25 Only maintenance code reads without a policy.** `@erp/records/rollup-maintenance`
  returns counts only. Check `rollup-importers` (`tools/checks/rollup-importers.mjs`, allow list
  `tools/checks/rollup-importers.json` as design 4.3, entry in `tools/checks/index.json`, selftest
  fixtures) fails for any other importer.
- **Q32.26 Answering.** `answerFromRollup` in `packages/records/src/store/rollup/answer.ts` feeds the stored rows as partial sums to the
  statement of the live totals (one builder, `store/totals-sql.ts`): keys, their order (choice positions, ICU text order, nulls
  last), periods from buckets (`-infinity` groups as `null`), measures by the rules of records.md §6.7 (sum 0 and average null
  without a value; money per currency in code order, averages rounded half away from zero), 1,000 groups and `truncated`; an
  ungrouped count is exact. Null when the rollup was switched off meanwhile.
- **Q32.27 The store answers from stored totals.** With `createRecordStore({ …, rollups: true })`, the public `store.totals` validates the
  query exactly as today (same refusals, same messages), then reduces the filter (with the query's scope) and the read rule
  (with the policy's scope), asks `matchRollup`, tests freshness and, when all hold, answers from the stored rows with
  `computedAt`; otherwise it runs live as today. A rollup is never used that is `building`, whose hash differs from the current
  schema, that is older than 120 seconds with changes pending, whose epoch is not the tenant's, whose cursor is above the horizon, or that was not synced for
  an hour. With `fresh: true` any pending change sends the query live. A stored answer is not kept in the totals memory. Saves, rules and formulas
  (`systemReader`, `readComputed`) never read stored totals. Without `rollups` nothing changes (the frozen store tests pass
  unchanged).
- **Q32.28 Advice.** With `explainTotals: true`, a live result on a type that has a rollup or at
  least 40,000 live records carries `advice: { reason }` (design 2.12); never otherwise. For a request of a signed-in person of a tenant
  with `totals.rollups` the server sets `rollups`, and `explainTotals` only for a preview (`x-config-preview`, a `config.*` grant;
  `packages/server/src/context.ts`); a job, the portal and the public API get neither.
- **Q32.29 The loop.** Job `totals.sync` (queue `bulk`, feature `totals.rollups`, schedule of 60 seconds): each run works at most 4 seconds
  (checks, upkeep, building, deleting, in that order) and continues at once while work is left, else after 15 seconds, by a looping `again` whose two
  queue keys let duplicate loops merge; it ends when nothing is building, live, or left to delete, and the schedule restarts a dead loop.
  All writes through `ctx.commit` (audit `totals.sync` with counts only; event `totals.synced`). Works in the worker and in drain mode.
- **Q32.30 The plan job.** Job `totals.plan` (queue `bulk`, feature `totals.rollups`, on
  `config.published` and a schedule every 86,400 seconds) via `planTenant` in
  `packages/server/src/totals/plan-tenant.ts`: types with at least 40,000 live records, shapes of
  the published blocks (`totalsShapesOf` over every block node), the roles, `planRollups`, then
  one change that inserts, keeps and marks rollups (`unneeded_since`; `disabled` with `unused`
  after 7 days) and queues `totals.sync`. A definition that failed on bad data is not tried again until it changes or staff rebuild it. Audit
  `totals.plan` with counts.
- **Q32.31 The daily check.** Job `totals.check` (queue `bulk`, feature `core`, schedule every 86,400 seconds) compares rows with members in slices of
  keys and members with the next 2,000 records, over as many runs as it takes; a difference rebuilds with reason `mismatch` and writes the log line
  `totals.mismatch` with ids only. A test corrupts a stored row and a member and sees both found
  and rebuilt. In a tenant without the key it deletes what stored totals are left.
- **Q32.32 Freshness in practice.** With a worker, a saved record is in the stored totals within
  30 seconds at p95 (TS9B-KT3), after a burst of saves and during a build as well; an answer's `computedAt` is the transaction's time when no change of
  the type is pending, else `synced_at`.
- **Q32.33 Every totals case through stored totals.** `packages/records/test/rollup/
  store-rollups.test.ts` runs every totals case of the frozen `store-cases.json` (read only) with
  rollups built for its shape: every case the matcher accepts is answered from stored totals
  (`computedAt` present) and equals the expected result (an expected count capped at 10,000 is
  met by a stored count of at least 10,000); in both layouts.
- **Q32.34 Stored equals live, generated.** `oracle.test.ts`: generated datasets (fixed seed),
  roles from the shapes of the frozen permission matrix, and queries; at least 5,000 comparisons
  of the stored answer with the live answer of the same store; 0 differences (TS9B-KT2). Suite
  `test:rollups` (script `pnpm test:rollups`) runs Q32.33, Q32.34 and the maintenance tests in
  both layouts.
- **Q32.35 Blocks.** `TotalsState.computedAt?` and `advice?` (`packages/blocks/src/hooks.ts`),
  passed by the runtime; while the change feed is on, a total answered
  with `computedAt` is still asked again every 30 seconds, so an old number does not stay on an open page. `packages/blocks/src/blocks/shared/TotalsNote.tsx` ("As of {time}" when
  `computedAt` is more than 60 seconds old; the advice text with `role="note"`), its use by
  `figure` and `chart` and the eight catalog texts of design 4.3 under `blocks:totals.*` are
  deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q32.36 Staff.** Procedures `totalsRollups.tenant`, `.create`, `.rebuild`, `.setEnabled`
  (design 4.3, without `generation`), permission `totals.manage` for role `owner`, staff audit rows, the tenant
  checks; staff matrix rows for the four procedures (owner, support, no session). The section
  "Pre-computed totals" on the tenant page of `apps/admin` with its actions and a create form is
  deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q32.37 Isolation.** The K1 cases of design 5.3 exist and pass, in both layouts where the
  layout matters; the three jobs and three tables have their cases.
- **Q32.38 Permissions.** `packages/permissions/test/matrix/part-32.test.ts` with at least 300
  cases as design 5.3, in both layouts; K2 counts them and stays 100 %.
- **Q32.39 Contracts.** `docs/contracts/permissions.md` §3.2, §5.2 and §6 and `docs/contracts/records.md` §6.7
  gain sentences that name stored totals as the one exception to the copy rule, with their greatest age ("Frozen clauses changed"), each with its record line and an independent review.
- **Q32.40 Measured.** `pnpm kpi:totals` (`tools/kpi/totals.mjs`, on the `perf` target after
  `pnpm perf:seed`) turns the feature on for the large perf tenant, builds through the real
  job in a worker, and records TS9B-KT1 to TS9B-KT4 in `autobuild/kpi.json` and `docs/KPI_LOG.md`; `--gate` exits 1
  on a miss; nobody writes a reading by hand. It is run directly and is no suite; `test:rollups` is one. K3 is measured with the feature off and stays at target. (The browser test `e2e/totals/stored-totals.spec.ts` of design section 9 is deferred to UI_DEFERRED.md, owner 9 December 2026.)
- **Q32.41 Written down.** `docs/ARCHITECTURE.md` ("Stored totals": tables, the loop, freshness,
  the exactness rule, the advice), `docs/RUNBOOK.md` (switching the key on for a tenant, reading
  the staff answer, what the log line `totals.mismatch` means, starting a rebuild),
  `docs/HOWTO.md` (a new block type that asks for totals registers a shape extractor; code that changes values unseen calls `rebuildRollups`),
  `docs/BUILD_REPORT.md`, `docs/THREAT_MODEL.md`, `docs/HUMAN_TODO.md` (the TS9B lines of design section 8, and the sentence proposed for `CLAUDE.md`).
- **Q32.42 Copies end with their records.** After a restore of the tenant (the swap marks every active rollup for rebuild), tenant deletion, export, soft delete, an erasure
  in place, a removed field or type and the key switched off, no stored total, row or member shows or keeps what is gone.
- **Q32.43 The guarantees of T12D.** QT12D-TK3.1 and QT12D-TK3.2 (the note at the end) hold over stored totals.
- **Q32.44 Independent review** of the whole diff for tenant isolation and permissions by an agent that did not see the work, before acceptance; its findings are
  repaired with tests.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0, in both layouts; every new table and job covered | `pnpm kpi:k1 --gate`, `pnpm test:legacy` |
| K2 permission matrix | 100 %, the part-32 cases included | `pnpm kpi:k2 --gate` |
| TS9B-KT1 answer time at 2,000,000 records | p95 at most 150 ms for each of three shapes, through the record store with a person's compiled policy, as K3 | `pnpm kpi:totals --gate` |
| TS9B-KT2 exactness | 0 differences in at least 5,000 comparisons | `pnpm kpi:totals --exactness --gate` |
| TS9B-KT3 lag | p95 at most 30 s from a save to its inclusion, with a worker | `pnpm kpi:totals --gate` |
| TS9B-KT4 building 2,000,000 records | at most 20 minutes for each rollup; rows per member recorded | `pnpm kpi:totals --gate` |
| K3 list and total at 2,000,000 records (feature off) | list p95 at most 300 ms, total at most 1,000 ms | `pnpm kpi:k3 --gate` |
| K4 upgrade under load | 0 failed of at least 5,000 requests | `pnpm kpi:k4 --gate` |
| K5 to K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

## What changes for people using the app

Only in a workspace with `totals.rollups`: figures and charts over large record types answer in a
fraction of a second, and can be up to two minutes behind. Until the owner's mock-ups are built the screen does not
say so (the API gives the time and, in a preview, the reason a total is still computed on the records); staff use the API. Nothing changes below
40,000 records of a type or with the key off.

## Frozen clauses changed

- `docs/contracts/permissions.md` §3.2, §5.2 and §6: stored totals as the one named exception to the copy rule, when `totals` answers from
  them, their greatest age of 120 seconds, and who may read without a policy to keep them.
- `docs/contracts/records.md` §6.7: `computedAt`, the exact count, `advice` (design section 6), and what `fresh` does.

Each has a record line in `docs/DECISIONS.md` and an independent review; where T02B, T06A or T10B
changed the same file, the merged file gets a merge record line (`autobuild/CHAIN.md`, rule 6). No
frozen test is expected to change.

## Out of scope

- Report blocks and `thenBy` (TS9C; until then a query with `thenBy` is answered live with advice
  `group`); report exports and the reporting copy (TS9A, TS9C).
- A tenant-facing screen to define stored totals; stored totals for lists; approximate answers.
- Extending the reduction for new variables of T12C or T14F.

## Decisions taken by default

- Definitions are rows planned from the published pages and roles, not configuration (design
  2.2, 2.3); staff may add their own.
- Upkeep reads the change log, not outbox events (2.8); one loop per tenant, kept single by the queue's keys and restarted by a schedule of 60 seconds.
- A stored answer is at most 120 seconds behind and says when it was computed (2.10).
- A rollup that saves less than four members per row (from 10,000 members) is switched off.
- `fresh: true` (sent after a person's own save) is answered from stored totals only when nothing is pending for the type, else live.
- The feature key off means stored totals are ignored at once and deleted within a day: they hold copies of record values.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old TS9BS13 (part) | `TotalsNote.tsx` ("As of {time}" when `computedAt` is more than 60 seconds old; the advice with `role="note"`) used by `figure` and `chart`; the eight catalog texts `blocks:totals.*` | `useTotals` (`computedAt`, `advice`) → `records.totals` |
| old TS9BS14 (part) | Admin: section "Pre-computed totals" on the tenant page with its actions and a create form | admin `totalsRollups.tenant`, `.create`, `.rebuild`, `.setEnabled` |
| old TS9BS16 (part) | `e2e/totals/stored-totals.spec.ts` (design section 9) | as above |

## Step outline

The plan is `autobuild/plan.json`, the briefs `autobuild/steps/`. Reviews are by an agent that did not see the work.

| Step | Title | Build | Review | Covers |
| --- | --- | --- | --- | --- |
| TS9BS01 | Tables, exact arithmetic, feature key and result members | opus, high | opus, high | Q32.20, Q32.21 |
| TS9BS02 | Which definitions stored totals may have | sonnet, high | opus, high | Q32.24 |
| TS9BS03 | Applying records, building and deleting stored totals | opus, high | opus, high | Q32.22, Q32.23, Q32.25 |
| TS9BS04 | Upkeep from the change log, rebuild and the daily comparison | opus, high | opus, high | Q32.24, Q32.31 |
| TS9BS05 | Answering from stored rows | opus, high | opus, high | Q32.26 |
| TS9BS06 | The record store answers from stored totals | opus, high | opus, high | Q32.27, Q32.28, Q32.39 |
| TS9BS07 | Proof: every totals case and generated queries, stored against live | opus, high | opus, high | Q32.33, Q32.34, Q32.43 |
| TS9BS08 | The upkeep loop and the daily check | opus, high | opus, high | Q32.29, Q32.31, Q32.32, Q32.37 |
| TS9BS09 | The plan job: which stored totals a tenant keeps | opus, high | opus, high | Q32.30, Q32.37 |
| TS9BS10 | The request path, the block hook and the open page | sonnet, high | opus, high | Q32.28, Q32.35 |
| TS9BS11 | Staff procedures | sonnet, high | opus, high | Q32.36, Q32.37 |
| TS9BS12 | Stored totals end with their records | opus, high | opus, high | Q32.42 |
| TS9BS13 | Isolation cases and the permission matrix of part 32 | opus, high | opus, high | Q32.37, Q32.38 |
| TS9BS14 | The measuring tool, and room for the new suite | opus, high | opus, high | Q32.40 |
| TS9BS15 | Measured at 2,000,000 records, and tuned | opus, high | opus, high | Q32.32, Q32.40 |
| TS9BS16 | Independent review of the whole track | opus, high | opus, high | Q32.44 |
| TS9BS17 | Acceptance: the readings | sonnet, medium | none | Q32.32, Q32.34, Q32.40 |
| TS9BS18 | Acceptance: the suites and the full verify | sonnet, medium | none | all but Q32.41 |
| TS9BS19 | Documents | sonnet, medium | opus, medium | Q32.41 |

## Note (11 December 2026, chain session)

Stored totals must keep the isolation guarantees of live totals proven in T12D (QT12D-TK3.1, QT12D-TK3.2): same tests over stored totals (another tenant's rows beside, read conditions, hidden fields).
