# Spec of track TS9B: stored totals in the record store

Part 32 of `docs/plan/BUILD_ORDER.md` (work group S9, pre-computed totals; trigger: the first
dashboard over a record type with 50,000 or more records). The design is
`docs/design/part-32.md`: sections 2.2 to 2.12, 2.16, 2.17, 3.1, 4.3, 5.3, 6 (rows TS9B), 7, 8, 9
(TS9B), 10. Where this spec names something without its full shape, the shape is there.
Requirement ids `Q32.20` to `Q32.41`; step ids `TS9BS01` and so on; tenant migration `3200`.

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

- **Q32.20 Tables.** Migration `packages/db/migrations/tenant/3200_totals_rollups.sql` exactly as
  design 3.1: `tenant.totals_rollups`, `tenant.totals_rollup_rows`, `tenant.totals_rollup_members`,
  `tenant.totals_sync`, each protected; `tenant_fn.totals_add`, `totals_add_1`, aggregate
  `totals_sum`, executable by `erp_client` and `erp_admin`, reading no table. Row factories in
  `packages/db/test/tenant-rows.ts`, lines in `packages/db/test/client-role.extras.json`; a
  `MOVE_POLICIES` line per table if TS6D is merged. `pnpm db:migrate` and the migration check
  pass; `totals_add` adds and subtracts numbers and money per currency exactly (tests with
  negative deltas, many currencies, values beyond 2^53).
- **Q32.21 Feature and result.** Feature `totals.rollups` in `packages/config/src/features.ts`
  (in no plan). `TotalsResult` gains `computedAt?: string` and `advice?: { reason }` in
  `packages/records/src/contract.ts` and in `totalsResultSchema`
  (`packages/api-contract/src/schemas/records.ts`).
- **Q32.22 Applying records.** `applyRecords(tx, rollup, type, ids)` in
  `packages/records/src/rollup/maintain.ts` (entry `@erp/records/rollup-maintenance`) as design
  2.9: version rule, `+row −member` deltas through `totals_add`, rows at `n = 0` deleted, members
  written or deleted, counts adjusted, under the tenant's advisory lock; buckets and dimension
  values with the same `fieldSql` the live query uses. Applying the same ids twice changes
  nothing; deletes and restores are applied; both layouts of T02B and typed tables work.
- **Q32.23 Building and deleting.** `buildBatch` (1,000 live records after `backfill_after`, then
  `live`, or `disabled` with `no_saving` by design 2.9 step 3) and `purgeBatch` (5,000 members and
  rows of a switched-off rollup). A stop between any two batches, then a new run, gives the same
  stored rows as an uninterrupted build (test).
- **Q32.24 Upkeep from the change log.** `syncRollup` reads the change log of the rollup's type
  from `cursor_txid` below the horizon in batches of 1,000 by `(txid, id)`, advances the cursor
  after each batch, sets `cursor_txid = H` and `synced_at` at the end, and writes when idle only
  if `synced_at` is older than 10 minutes. Rebuild (a new rollup id, the old one `disabled` with
  its reason) on an epoch change, a cursor older than 12 days, or a changed definition hash.
  Building and upkeep interleaved in any order converge to the stored rows of a fresh build
  (test with writers during the build).
- **Q32.25 Only maintenance code reads without a policy.** `@erp/records/rollup-maintenance`
  returns counts only. Check `rollup-importers` (`tools/checks/rollup-importers.mjs`, allow list
  `tools/checks/rollup-importers.json` as design 4.3, entry in `tools/checks/index.json`, selftest
  fixtures) fails for any other importer.
- **Q32.26 Answering.** `answerFromRollup(tx, plan, type, …)` in `src/rollup/answer.ts`: one
  statement over the stored rows; keys, their order (choice positions, ICU text order, nulls
  last), periods from buckets (`-infinity` groups as `null`), measures by the rules of records.md
  §6.7 (sum 0 and average null without a value; money per currency in code order, averages
  rounded half away from zero), 1,000 groups and `truncated`; an ungrouped count is exact.
- **Q32.27 The store answers from stored totals.** With `createRecordStore({ …, rollups: true })`,
  `totals` validates the query exactly as today (same refusals, same messages), then reduces the
  filter (with the query's scope) and the read rule (with the policy's scope), asks `matchRollup`,
  tests freshness as design 2.10 and, when all hold, answers from the stored rows with
  `computedAt`; otherwise it runs live as today. Both in one read transaction. A rollup that is
  `building`, whose hash differs from the current schema, or that is older than 120 seconds with
  changes pending, is never used. Without `rollups` nothing changes (the frozen store tests pass
  unchanged).
- **Q32.28 Advice.** With `explainTotals: true`, a live result on a type that has a rollup or at
  least 40,000 live records carries `advice: { reason }` (design 2.12); never otherwise. The
  server sets `rollups` when the tenant has `totals.rollups` and `explainTotals` only for a
  preview request (`packages/server/src/context.ts`).
- **Q32.29 The loop.** Job `totals.sync` (queue `bulk`, feature `totals.rollups`, payload `{
  generation }`) as design 2.9: a run with an old generation ends without `again`; each run works
  at most 5 seconds (checks, upkeep, building, deleting, in that order) and returns `again` after
  0 seconds while work is left, else after 20; it ends when nothing is building, live, or left to
  delete. All writes through `ctx.commit` (audit `totals.sync` with counts only; event
  `totals.synced`). Works in the worker and in drain mode.
- **Q32.30 The plan job.** Job `totals.plan` (queue `bulk`, feature `totals.rollups`, on
  `config.published` and a schedule every 86,400 seconds) via `planTenant` in
  `packages/server/src/totals/plan-tenant.ts`: types with at least 40,000 live records, shapes of
  the published blocks (`totalsShapesOf` over every block node), the roles, `planRollups`, then
  one change that inserts, keeps and marks rollups (`unneeded_since`; `disabled` with `unused`
  after 7 days), raises `totals_sync.generation` and queues `totals.sync` with it. Audit
  `totals.plan` with counts.
- **Q32.31 The daily check.** Job `totals.check` (queue `bulk`, schedule every 86,400 seconds)
  as design 2.11; a difference rebuilds with reason `mismatch` and writes the log line
  `totals.mismatch` with ids only. A test corrupts a stored row and a member and sees both found
  and rebuilt.
- **Q32.32 Freshness in practice.** With a worker, a saved record is in the stored totals within
  30 seconds at p95 (TS9B-KT3); an answer's `computedAt` is the transaction's time when no change of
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
  passed by the runtime. `packages/blocks/src/blocks/shared/TotalsNote.tsx` ("As of {time}" when
  `computedAt` is more than 60 seconds old; the advice text with `role="note"`), its use by
  `figure` and `chart` and the eight catalog texts of design 4.3 under `blocks:totals.*` are
  deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q32.36 Staff.** Procedures `totalsRollups.tenant`, `.create`, `.rebuild`, `.setEnabled`
  (design 4.3), permission `totals.manage` for role `owner`, staff audit rows, the tenant
  checks; staff matrix rows for the four procedures (owner, support, no session). The section
  "Pre-computed totals" on the tenant page of `apps/admin` with its actions and a create form is
  deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q32.37 Isolation.** The K1 cases of design 5.3 exist and pass, in both layouts where the
  layout matters; the three jobs and four tables have their cases.
- **Q32.38 Permissions.** `packages/permissions/test/matrix/part-32.test.ts` with at least 300
  cases as design 5.3, in both layouts; K2 counts them and stays 100 %.
- **Q32.39 Contracts.** `docs/contracts/permissions.md` §5.2 and `docs/contracts/records.md` §6.7
  gain the sentences of design section 6, each with its record line and an independent review.
- **Q32.40 Measured.** `pnpm kpi:totals` (`tools/kpi/totals.mjs`, on the `perf` target after
  `pnpm perf:seed`) turns the feature on for the large perf tenant, plans and builds through the
  jobs, and records TS9B-KT1, TS9B-KT3, TS9B-KT4 in `autobuild/kpi.json` and `docs/KPI_LOG.md`; `--gate` exits 1
  on a miss. K3 is measured with the feature off and stays at target. (The browser test `e2e/totals/stored-totals.spec.ts` of design section 9 is deferred to UI_DEFERRED.md, owner 9 December 2026.)
- **Q32.41 Written down.** `docs/ARCHITECTURE.md` ("Stored totals": tables, the loop, freshness,
  the exactness rule, the advice), `docs/RUNBOOK.md` (switching the key on for a tenant, reading
  the staff section, what the log line `totals.mismatch` means, starting a rebuild),
  `docs/HOWTO.md` (a new block type that asks for totals registers a shape extractor),
  `docs/HUMAN_TODO.md` (the TS9B lines of design section 8).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0, in both layouts; every new table and job covered | `pnpm kpi:k1 --gate`, `pnpm test:legacy` |
| K2 permission matrix | 100 %, the part-32 cases included | `pnpm kpi:k2 --gate` |
| TS9B-KT1 answer time at 2,000,000 records | p95 at most 150 ms for the three shapes of design section 9 that exist without T10B | `pnpm kpi:totals --gate` |
| TS9B-KT2 exactness | 0 differences | `pnpm test:rollups` |
| TS9B-KT3 lag | p95 at most 30 s from a save to its inclusion, with a worker | `pnpm kpi:totals --gate` |
| TS9B-KT4 building 2,000,000 records | at most 20 minutes; rows per member recorded | `pnpm kpi:totals --gate` |
| K3 list and total at 2,000,000 records (feature off) | list p95 at most 300 ms, total at most 1,000 ms | `pnpm kpi:k3 --gate` |
| K4 upgrade under load | 0 failed of at least 5,000 requests | `pnpm kpi:k4 --gate` |
| K5 to K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

## What changes for people using the app

Only in a workspace with `totals.rollups`: figures and charts over large record types answer in a
fraction of a second; one answered from stored totals that is more than a minute old shows "As
of 14:32". An author previewing a page sees a short note under a figure or chart that is still
computed on the records of a large type, with the reason. Staff see "Pre-computed totals" on the
tenant page. Nothing changes below 40,000 records of a type or with the key off.

## Frozen clauses changed

- `docs/contracts/permissions.md` §5.2: stored totals as a copy, and when `totals` answers from
  them (design section 6).
- `docs/contracts/records.md` §6.7: `computedAt`, the exact count, `advice` (design section 6).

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
- Upkeep reads the change log, not outbox events (2.8); one loop per tenant with a generation
  number, restarted by the daily plan (2.9).
- A stored answer is at most 120 seconds behind and says when it was computed (2.10).
- A rollup that saves less than four members per row (from 10,000 members) is switched off.
- `fresh: true` does not bypass stored totals.
- The feature key off means stored totals are ignored, not deleted.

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

Tier and effort are suggestions. Fable reviews the steps that add tenant tables and that decide
answers under the permission rules.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS9BS01 | Tables and arithmetic | build | `3200_totals_rollups.sql`; row factories; extras lines; `MOVE_POLICIES` lines if present; `packages/db/test/totals-tables.test.ts`. Proven by `pnpm db:migrate`, `pnpm check`, `pnpm test packages/db` | opus, high | fable, high (isolation: new tenant tables and functions) | Q32.20 |
| TS9BS02 | Feature key and result members | build | `totals.rollups` in `features.ts`; `computedAt`, `advice` in `contract.ts` and `totalsResultSchema`; `createRecordStore` options `rollups`, `explainTotals` (accepted, unused yet). Proven by `pnpm check`, `pnpm test packages/records packages/api-contract` | sonnet, high | opus, medium | Q32.21 |
| TS9BS03 | Applying records, building, deleting | build | `maintain.ts` (`applyRecords`, `buildBatch`, `purgeBatch`), entry `@erp/records/rollup-maintenance`; `packages/records/test/rollup/maintain.test.ts` (twice, versions, deletes, restores, stops, both layouts, a typed table). Proven by `pnpm test packages/records/test/rollup`, `pnpm test:legacy` | opus, high | opus, high | Q32.22, Q32.23 |
| TS9BS04 | Upkeep from the change log | build | `syncRollup`, `readHorizon`, `tenantEpoch`, the rebuild rules; tests with writers during a build, epoch bump, old cursor, changed field type. Proven by `pnpm test packages/records/test/rollup` | opus, high | opus, high | Q32.24 |
| TS9BS05 | The importers check | build | `tools/checks/rollup-importers.mjs`, its allow list, entry in `index.json`, selftest fixtures. Proven by `pnpm check`, `pnpm check:selftest` | sonnet, high | opus, medium | Q32.25 |
| TS9BS06 | Answering from stored rows | build | `answer.ts`, `directory.ts`; `answer.test.ts` (keys, order, periods, money, limits). Proven by `pnpm test packages/records/test/rollup` | opus, high | opus, high | Q32.26 |
| TS9BS07 | The store answers from stored totals | build | `totals.ts` (validate, reduce, match, freshness, answer, advice, one transaction); `permissions.md` §5.2 and `records.md` §6.7 with their record lines. Proven by `pnpm test:contract`, `pnpm test:contract:indexed`, `pnpm test packages/records`, `pnpm test:legacy` | opus, high | fable, high (permissions: answers from a copy) | Q32.27, Q32.28, Q32.39 |
| TS9BS08 | Every case and the oracle | build | `store-rollups.test.ts`, `oracle.test.ts`, script and suite `test:rollups`. Proven by `pnpm test:rollups` | opus, high | opus, high | Q32.33, Q32.34 |
| TS9BS09 | The loop | build | `packages/server/src/jobs/totals-sync.ts` (generation, budget, `again`, end), K1 case; `packages/server/test/background/totals-sync.test.ts` (worker and drain mode). Proven by `pnpm test packages/server/test/background` | opus, high | opus, high | Q32.29, Q32.32 |
| TS9BS10 | The plan job | build | `packages/server/src/totals/plan-tenant.ts`, `jobs/totals-plan.ts` (event, schedule), K1 case, `totals-plan.test.ts` (a published page with a figure on a large type plans a rollup; a role with an own-records rule adds `ownerId`; unused after 7 days). Proven by `pnpm test packages/server/test/background` | opus, high | opus, high | Q32.30 |
| TS9BS11 | The daily check | build | `checkSlice` in `maintain.ts`, `jobs/totals-check.ts`, K1 case, `totals-check.test.ts` (corruptions found, rebuilt). Proven by `pnpm test packages/server/test/background` | opus, medium | opus, high | Q32.31 |
| TS9BS12 | The server passes it on | build | `context.ts` options; `records.totals` returns `computedAt`, `advice`; tests through the API (preview header with and without `customize`). Proven by `pnpm test packages/server` | sonnet, high | opus, medium | Q32.28 |
| TS9BS13 | The hook gives the time and the advice | build | `hooks.ts` (`computedAt`, `advice`), the runtime provider; tests. Proven by `pnpm test packages/blocks packages/runtime`, `pnpm check` | opus, medium | opus, medium | Q32.35 |
| TS9BS14 | Staff section | build | The four procedures in `packages/api-contract-admin` and `packages/server-admin/src/totals/`, permission `totals.manage`, staff matrix rows, `packages/server-admin/test/totals.test.ts`. Proven by `pnpm test packages/server-admin`, `pnpm kpi:k2 --gate` | opus, medium | opus, high | Q32.36 |
| TS9BS15 | Isolation and permission cases | harden | The K1 cases of design 5.3, `part-32.test.ts` (at least 300 cases, both layouts). Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm test:legacy` | opus, high | opus, high | Q32.37, Q32.38 |
| TS9BS16 | Measurements | build | `tools/kpi/totals.mjs`, script `kpi:totals`, suite entries `kpi:totals` and `test:rollups` in `tools/accept/suites.json`. Proven by `pnpm perf:seed`, `pnpm kpi:totals --gate`, `pnpm kpi:k3 --gate` | opus, high | opus, medium | Q32.32, Q32.40 |
| TS9BS17 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:legacy,test:rollups,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,kpi:totals --strict`, then `pnpm kpi:k5` to `pnpm kpi:k7` compared with the start; `node tools/checks/findings.mjs --closed TS9BS17` | sonnet, medium | none | all |
| TS9BS18 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/HOWTO.md`, `docs/HUMAN_TODO.md`, `docs/BUILD_REPORT.md` (Q32.41) | sonnet, high | none | Q32.41 |

Order and dependencies: TS9BS02 needs TS9BS01; TS9BS03 needs TS9BS01 and TS9BS02; TS9BS04 needs
TS9BS03; TS9BS05 needs TS9BS03; TS9BS06 needs TS9BS02; TS9BS07 needs TS9BS04 and TS9BS06;
TS9BS08 needs TS9BS07; TS9BS09 needs TS9BS04; TS9BS10 needs TS9BS09; TS9BS11 needs TS9BS09;
TS9BS12 needs TS9BS07; TS9BS13 needs TS9BS12; TS9BS14 needs TS9BS10; TS9BS15 needs TS9BS08,
TS9BS11, TS9BS12 and TS9BS14; TS9BS16 needs TS9BS10 and TS9BS13; then TS9BS17 and TS9BS18.

## Note (11 December 2026, chain session)

Stored totals must keep the isolation guarantees of live totals proven in T12D (QT12D-TK3.1, QT12D-TK3.2): same tests over stored totals (another tenant's rows beside, read conditions, hidden fields).

## Changed by the plan (22 December 2026)

The spec and the design were written on 8 December, before much of `main` was built. Where this list and the text above differ, this list
holds; `autobuild/steps/TS9B-common.md` section 2 gives the reasons, `docs/DECISIONS.md` ("Final build, track TS9B") the record.

- **KPI ids** are `TS9B-KT1` to `TS9B-KT4` everywhere: `KT1` and `KT2` are taken by the tax, accounting and settings tracks.
- **Q32.20** three tables, not four: no `tenant.totals_sync`. The rows' primary key ends in `kh`, a generated SHA-256 of the four dimension values
  (function `tenant_fn.totals_key`), since long values do not fit an index entry. Restore kinds: definitions `keep`, rows and members `transient`. No `MOVE_POLICIES`.
- **Q32.22 to Q32.27** the files are in `packages/records/src/store/rollup/` (`src/rollup/` is browser code). A member is replaced when versions differ. Computed fields are refused.
- **Q32.24** a pass also applies the rows it sees at or above the horizon, and claims the time read before its first row.
- **Q32.27** the feed epoch is tested at answer time; one statement builder serves live and stored totals.
- **Q32.28, Q32.35** the preview header is `x-config-preview` with a `config.*` grant; only a request, never a job, answers from stored totals.
- **Q32.29, Q32.30, Q32.36** no generation: `totals.sync` is a schedule of 60 seconds that continues itself inside the minute; the staff output has no `generation`.
- **Q32.31** `totals.check` has the feature `core`: it deletes what is left in a tenant without the key within a day ("off means ignored, not deleted" no longer holds).
- **Q32.40** measured through the record store with a person's compiled policy, as K3 is; `kpi:totals` is run directly and is no suite (no room, like `kpi:feed`); `test:rollups` is one.
- New **Q32.42** copies end with their records (restore, tenant deletion, export, soft delete, erasure, removed field or type, key off); **Q32.43** QT12D-TK3.1 and
  QT12D-TK3.2 over stored totals (the note above); **Q32.44** an independent review of the whole diff before acceptance.
- **Steps:** 16 in place of 18 (`autobuild/plan.json`). The step ids of the outline above no longer name the plan's steps.
