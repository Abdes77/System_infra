# Spec of track T01B: launch items, record index and K3

Part 1 of `docs/plan/BUILD_ORDER.md`, second of three tracks. It does `docs/HUMAN_TODO.md` item
1.3. The design is `docs/design/part-01.md` (sections 2.3, 3.2, 3.3 and 4.7 hold the exact
names) and this spec points at them. Step ids are `T01BS01` to `T01BS10`. Migration of this
track: tenant `0111_launch_record_index.sql`; online step `0101_launch_record_index_fill.ts`.

The track is kept short on purpose: the records table split (T02B) waits for it.

## Where the track starts

The MVP is built. Track T00 is merged, and this track uses what it added: `--gate` on each
`pnpm kpi:k<n>`; `pnpm accept:run --only <ids> --strict` with the result `missed`; the
frozen-contract guard (`pnpm contract:record`, `- CONTRACT` lines in `docs/DECISIONS.md`,
`node tools/checks/frozen.mjs --reviewed`). `pnpm verify` and `pnpm test:e2e` exit 0.

Readings of 7 December 2026 (`autobuild/audit/health-run.md`): K3 list p95 597 to 627 ms
(target 300), grouped total 850 to 935 ms (target 1,000), at 2,000,000 records in one tenant
among 1,000. The K3 query filters `status` equal to one of eight values and `amount` in a
range, has the read condition `category` not equal to `unused`, sorts by `day` descending, and
reads page 1 and page 21 of 50. Today `FieldDef.indexed` has no effect
(`docs/contracts/records.md`, Deviation under §2.4). K1: 9 tenant tables, 35 procedures.

**This track does not depend on T01A or T01C, and must not assume either is merged.**

- T01A adds `tenant.staff_access`, the procedure `staffAccess.list`, the field `effect` on
  procedure meta and the function-backed sign-in adapter. This track adds no procedure and
  touches no sign-in code. K1 counts 11 tenant tables on this branch, 12 once both are merged.
- T01C changes the plan's features, Checkout and the health routes; nothing here uses them.
- T01A also adds lines to `packages/server/src/cron.ts`,
  `packages/db/test/client-role.extras.json` and `packages/db/test/tenant-rows.ts`. A conflict
  when `main` is merged is resolved by keeping both sides.

## Requirements

- **Q1.3 A filtered, sorted list answers within 300 ms at p95 at 2,000,000 records.**
  - *Tables.* `tenant.record_index` and `tenant.record_index_fields` with the columns, primary
    keys and five partial indexes of design 3.2, protected with `tenant_fn.protect`; grants in
    `packages/db/test/client-role.extras.json`; row factories in
    `packages/db/test/tenant-rows.ts`.
  - *Fields.* A field flagged `indexed` of type number, date, date-time, choice, relation or
    user is indexed. For every other type the flag has no effect.
  - *Writes.* Create, update, remove, restore and CSV import keep the entries of the record in
    their own transaction, for every supported field that is flagged or has a state row. A
    field without a value and a soft-deleted record have no entry. A flagged field without a
    state row gets one (`ready` false).
  - *Fill.* `fillRecordIndex` fills fields that are not ready, in pages of 1,000 records
    locked `FOR SHARE`, one `commitChange` per page, no sooner than 60 seconds after the state
    row was created, and sets `ready` when no record is left. It is called by the scheduled
    job `record-index-fill` and by the online step `0101_launch_record_index_fill`; both can be
    stopped and continue at the saved cursor.
  - *Reads.* `list` uses the lookup plan or the walk plan of design 2.3 (fork 5) only for
    fields that are flagged in the current configuration and ready, and falls back to today's
    plan otherwise. `RECORD_INDEX=off` forces today's plan. Index entries only supply
    candidate ids; rows, filter, read conditions and sort come from `tenant.records`.
  - *Same results.* `list` with the index returns exactly what it returns with
    `RECORD_INDEX=off`, for generated filters, sorts, cursors and page sizes, with ties, empty
    values, deleted records, a field not ready, and a field un-flagged and flagged again.
    `pnpm test:contract:indexed` passes.
  - *Measured.* `tools/perf/model.ts` flags `status`, `amount` and `day`; `MARKER_ID` becomes
    `k3-volume-v2`; the seed writes entries and ready state rows with the same value
    expression the store uses. `pnpm kpi:k3 --gate` exits 0.
- **Q1.4 `pnpm kpi:k3` records something on every run.** A reading with the step tag
  (`K3_STEP`, else the current step id in `autobuild/state.json`, else `manual`), or a row
  "no reading: <reason>" in `docs/KPI_LOG.md` with exit 1. No default tag `S025`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K3 list page, filtered and sorted | p95 at most 300 ms; grouped total at most 1,000 ms | `pnpm kpi:k3 --gate` |
| KD index agrees with the scan | 0 differing pages | `pnpm test packages/records/test/index-plan.test.ts` |
| K1 isolation leaks | 0; every tenant table (11 on this branch) covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % (the record store changed) | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K5 to K7 | not worse than on `main` | `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |

## What changes for people using the app

Large lists sorted by an indexed number or date field answer faster. A save on a type with
indexed fields writes one more small row per indexed field. Nothing else is visible; the index
is used only when ready, and `RECORD_INDEX=off` switches it off without a release.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/records.md` | §2.4, the Deviation on `indexed`: it now has effect for number, date, date-time, choice, relation and user fields, and never changes a result; §7.2, an appended Deviation: with `SAMPLE_FORCE_INDEXED=1` and no `opts.schema`, `insertRawRecord` also writes the row's index entries and ready state rows in the same `commitChange` | T01BS04 |

With a `- CONTRACT` line and the step's review report. No frozen test changes.

## Out of scope

- Index use for ranges, text, email, phone, URL, boolean, money, multi-choice and long text;
  combining indexes; totals from the index; a guard on unindexed filters; the records table
  split (all S1, T02B). The grouped total is not made faster.
- Removing entries of fields that lost their flag.
- The job worker (S2): the fill runs in the every-minute route within its 20-second budget.
- Every other launch item (T01A, T01C).

## Decisions taken by default

- One row per record and indexed field, typed value columns, one partial index per column
  (design 2.3, fork 1).
- A state row per field gates use; writes keep entries for every field that has a state row.
- The index is filled by the scheduled job and the online step, never inside a user's save.
- The walk plan takes whole groups of equal values, 2,000 entries, then 20,000, then today's
  plan; the lookup plan takes at most 20,000 candidates.
- The index tables are left out of a tenant's export (they are derived).
- K3 is measured without a gate in T01BS06 (which records the plan PostgreSQL chose when it
  misses) and tuned in T01BS07 in at most three rounds; it is enforced once, in the acceptance
  T01BS09. If it still misses there, the track stops as CHAIN step 7 says. The target is not
  changed and no test is weakened.

## Step outline

Ten steps (the plan review split the planner from its test, the export from the write path,
and added a tuning step so a K3 miss cannot block the rest). No step builds on Fable: the forks
are decided in the design, and the track changes no sign-in or permission rule. Every step that
changes the record store is reviewed by a fresh opus agent, because a wrong index changes what
users see; the review of T01BS04 is the independent review of the frozen records.md change.

| Step | Title | Kind | Produces | Build | Review | Depends on |
| --- | --- | --- | --- | --- | --- | --- |
| T01BS01 | Tables and the write path | build | Migration `0111`; `packages/records/src/store/index-entries.ts` (`maintainIndex`, `indexValueSql`) called by create, update and remove (CSV import goes through them; the store has no restore); grants, row factories; `pnpm kpi:k1 --gate` | opus, high | opus, high | none |
| T01BS02 | The export leaves out the index tables | build | `packages/server-admin/src/procedures/export.ts`, its test, `tools/rehearse/restore.mjs` | sonnet, medium | none | T01BS01 |
| T01BS03 | The fill | build | `ensureRecordIndexFields`, `fillRecordIndex`; job `record-index-fill` (daily pass 1, capped fill); online step `0101` with `tools/records/index-fill.ts`; tests with a fake clock, concurrent saves, resume in each pass | opus, high | opus, high | T01BS01 |
| T01BS04 | The agreement test (tests only) and the records.md change | test | `packages/records/test/index-plan.test.ts` (KD), the hooks of `index-plan.ts`, `insertRawRecord` writing ready entries under `SAMPLE_FORCE_INDEXED=1`; the `- CONTRACT` line | opus, high | opus, high | T01BS01 |
| T01BS05 | `list` uses the index | build | `planList` (lookup, walk, scan; one statement per attempt), `list.ts`, `RECORD_INDEX=off`; KD passes unchanged; `pnpm test:contract:indexed`, `pnpm kpi:k2 --gate` | opus, xhigh | opus, high | T01BS04 |
| T01BS06 | K3 measured | build | `tools/perf/model.ts`, `tools/perf/seed.ts`, `tools/kpi/k3.mjs` (Q1.4); `pnpm kpi:k3` records a reading tagged `T01BS06` | sonnet, high | none | T01BS01, T01BS05 |
| T01BS07 | Optimize K3 | optimize | At most three rounds inside `index-plan.ts`, `list.ts` and the seed's statistics; KD unchanged | opus, high | opus, high | T01BS06 |
| T01BS08 | Integrate, and the upgrade rehearsal | integrate | End-to-end test of flag, fill and list; `pnpm test:e2e`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`, `pnpm kpi:k5` to `k7`, `pnpm rehearse:restore`, `pnpm test:contract:indexed`; review of T01BS02 and T01BS06; repairs | opus, high | none | T01BS02, T01BS03, T01BS05 |
| T01BS09 | Acceptance | accept | Suite `records:index-plan` (KD) in `tools/accept/suites.json`; the gate runs `pnpm accept:run --only verify,test:e2e,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,rehearse:restore,records:index-plan --strict` and enforces K3 | haiku, medium | none | T01BS08 |
| T01BS10 | Documents | accept | Added lines only (the K3 rows of `docs/BUILD_REPORT.md` aside): `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/RUNBOOK.md`, `docs/HOWTO.md`, a line under item 1.3 of `docs/HUMAN_TODO.md` | sonnet, high | none | T01BS02, T01BS03, T01BS05 |

T01BS02, T01BS03 and T01BS04 need only T01BS01. The documents do not wait for the acceptance,
so they are written also when K3 misses.
