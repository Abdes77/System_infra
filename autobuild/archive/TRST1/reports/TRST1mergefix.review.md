# TRST1 merge-fix review: independent review (Opus, did not see the work)

Scope: commit `cbb05d80` ("TRST1 merge review: record layout guard, per-type counts of a split
tenant, §1.7 grant pinned"), which changed tenant-isolation-relevant restore code
(`packages/server-admin/src/restore/replay.ts`, `swap.ts`, `count.ts`) and tests, with its author's
reasoning in `TRST1merge.review.md`; and the merge `f3be5105` of main (TFX3). Read with
`git show cbb05d80`, `packages/db/src/tenant-db.ts` (the prologue and the shared records lock),
`packages/db/src/records-split.ts` (the copy engine's begin, flip and revert),
`packages/db/src/storage.ts`, `engine.ts` (the failure path) and design part-38 2.12 and part-02
2.15. This is the independent review docs/REQUIREMENTS.md section 12 asks for.

## Problems found and fixed

1. **Minor, report correctness: the per-type counts could mix two record tables (fixed).**
   `count.ts` took the per-type table from the live layout alone, read again on every step. The
   check phase compared live and snapshot only once, before counting. A flip of the copy engine
   (`legacy` to `split`) between two pages therefore changed the per-type table in the middle of a
   run. The first pages of `records` were counted per type; the rest of `records` was not; and
   `records_v2` was counted per type, against a snapshot still in `legacy`. A dry run then ended
   `done` with a mixed preview. A real run was later refused by the swap, but a dry run has no
   swap. Every other table also paid one extra read transaction per page for a layout it does not
   use.
   - `replay.ts`: the guard's logic is now `layoutRefusals(now, then)` and `recordLayoutOf(db)`,
     shared by the check phase (`recordLayoutRefusals`, unchanged in behaviour) and the count.
   - `count.ts`: only on a page of `records` or `records_v2`, the layout is read live and in the
     snapshot. When they no longer agree, the run is refused with the check phase's code
     (`changed_since:storage_state`, or `records_copying`); otherwise the table of that common
     layout is the per-type table. As the snapshot never changes, every per-type page of a run
     uses the same table.
   - Test: `dry-run.test.ts` W, a `legacy` tenant with two records, counted one key per page. It
     is flipped to `split` after the first page of `records`. The run ends `failed`
     `changed_since:storage_state`, with the tenant's `tenant.restore.failed` entry
     `{ runId, code }`. Without the change it ends `done` (checked by stashing the fix).
2. **Test gap: the swap's check after `restore_swap` was tested by nothing (fixed).** The only
   swap case set the tenant `copying`, which the check before the rows refuses; the check after the
   rows (`changed_since:storage_state` when the layout the snapshot's rows give differs from the
   one the transaction started under) could be removed with every test still green.
   - `swap.test.ts` U: after the check phase, U's layout is set to the other settled layout
     (`split` and `legacy` swapped, never `copying`). The run ends `failed`
     `changed_since:storage_state` with `swappedAt` null. Every row of U keeps its key, xmin and
     hash, except the run's stage pages (cleared) and the end entries in `audit_log` and `outbox`.
     The live layout stays the one set, there is no applied entry, the stage is empty, the tenant's
     entries are exactly `requested` and `failed` (`{ runId, code }`), and there is one staff row
     `tenantRestore.finished` with `state: failed` and the code.
   - Without the check, the run ends `done` and silently gives U the snapshot's layout back
     (checked by disabling the check for one run).
   - The `records_copying` swap case (Q) now checks the same tenant entries and staff row.

The three docs (`ARCHITECTURE.md`, `RUNBOOK.md`, `DECISIONS.md`) note the recheck of the counting
phase.

## Checked, no change needed

- **The swap holds the right lock.**
  - `swappingPhase` writes through `commitChange(getTenantDb(tenantId, 'admin'))`.
  - A `read write` transaction of a non-migrator role takes
    `pg_advisory_xact_lock_shared('erp.records:' || tenant)` in its second statement. It reads
    `storage_state` and `storage.defaults` in a third, so `tx.storage` is read under the lock.
  - The copy engine's begin, flip and revert take the same key exclusively (`records-split.ts`
    `lockExclusively`, with a `lock_timeout`). None of them can commit between the swap's
    prologue and its commit.
  - The run lock (`tenant_restore:<run>`) is a different key, and the engine takes only the
    records key, so no lock-order deadlock is possible.
  - Only the test helpers `setRecordStorage` (migrator, no lock) and `setRecordStorageDefault`
    write without the lock. A default change after the prologue is still seen by the check after
    `restore_swap`, which reads `storage.defaults` again (read committed).
- **The checks are limited to this tenant.**
  - The check before the rows uses `tx.storage`, the tenant's own prologue state.
  - The check after the rows reads `tenant.storage_state where s.tenant_id = $1` (`tx.tenantId`,
    with the forced policy of `app.tenant_id`) and `storage.defaults`, which names no tenant.
  - They write nothing.
  - The check phase's `recordLayoutRefusals(ctx.live, ctx.snapshot)` reads
    `getTenantDb(run.tenantId, 'admin')` and `snapshotTenantDb(run.tenantId, …)`, both through
    `db.read`, so read-only.
  - No other tenant's row can be read or changed.
- **A refusal rolls everything back and ends the run correctly.**
  - `RestoreRefusal` thrown inside `apply` rolls back the transaction: the rows, the
    configuration republish, the set-aside outbox and the replay hooks. `commitChange` writes the
    audit row and the event after `apply`, so neither is written either.
  - `swappingPhase` then finds no applied entry. The failure is not a limit or 57014, so it is
    re-thrown.
  - The engine ends the run `failed` with `failureCode` (the refusal's own code, which matches
    `REFUSAL_CODE`), closes the snapshot, clears the stage, and writes `tenant.restore.failed`
    and the staff row.
  - Now asserted for both codes (problem 2).
- **The per-type count report holds no record values.**
  - The keys are primary key text and `type_id`, a configuration id.
  - The report holds counts per type id, the same shape as before the change.
  - `keyPage` filters `t.tenant_id = $1::uuid` on both sides.
- **`migrate.test.ts` §1.7 privilege test.**
  - The query explodes the ACLs, with `acldefault` when null, of the schema, every relation,
    every column (`attacl`) and every function of the schema, for `erp_admin` and PUBLIC.
  - It expects exactly `schema USAGE`, `online_steps SELECT` and `schema_migrations SELECT`.
  - A function in `meta` would show PUBLIC `EXECUTE` by default and fail it, which is intended.
  - This matches `ensureMetaTables` and §1.7.
  - `erp_client`'s "nothing in meta" (§1.5) is already pinned by
    `packages/db/test/contract/client-role.test.ts`.
- **Merge `f3be5105` (main `a2e35ac9`, TFX3).**
  - Main changed two files since the merge base `9a883512`: `docs/DECISIONS.md` and
    `packages/db/test/platform/fx-rates.test.ts`.
  - The merge's `fx-rates.test.ts` is byte-identical to main's (`git diff f3be5105^2 f3be5105`
    is empty for it). It drops TRST1's own `w[5]` workaround in favour of main's own-currency
    filter, and no assertion was weakened.
  - `DECISIONS.md` keeps main's TFX3 line and removes no line of main. The diff against `^2`
    has only additions, TRST1's lines.
  - Against the TRST1 parent, the merge changes only those two files, so nothing of either side
    was lost.
- **Tests of `cbb05d80`.**
  - `guards.test.ts` P: `copying` at the capture and live gives refusals exactly
    `['records_copying']`.
  - `dry-run.test.ts` pins A and S to `legacy` and adds V (`split`).
  - `swap.test.ts` Q: `copying` after the check.
  - All are correct and none weakens a check.
  - Minor, not changed: they set the layout back by value, so a tenant that followed the default
    keeps a row afterwards. These are per-run tenants removed by `kit.cleanUp`.
- **Out of scope, noted.** Guard tables in general (design 2.12) are checked at the check phase
  only. `storage_state` is today's only `guard` table, and the swap's layout check covers it.
  Parts 15 to 18 will add guard tables. If their rows can change between the check and the
  swap, they will need a recheck in the swap as well.

## Command results (HEAD after the fixes, `67a4ca9f`)

| Command | Exit | Key number |
| --- | --- | --- |
| `pnpm test packages/server-admin/test/restore` (after the fixes) | 0 | 11 files, 118 tests passed |
| `pnpm verify` | 0 | `verify: ok`; 837 test files passed, 17 skipped; 31613 tests passed, 28 skipped |
| `pnpm test:e2e` | 0 | 184 passed (32.6 min) |
| `pnpm kpi:k1 --gate` | 0 | 0 leaks, 1398 cases; tenant tables 56 of 56, procedures 118 of 118, jobs 26 of 26 |
| `pnpm kpi:k2 --gate` | 0 | 100%, 12134 of 12134 matrix cases |
| `pnpm kpi:k4 --gate` | 0 | 0 failed of 5114 requests; 1534 job events, 0 lost, 0 run twice |
| `pnpm test` other-tenants, tenant-tables, outside | 0 | 3 files, 18 tests passed |
| `pnpm rehearse:tenant-restore --gate` | 0 | KR1 4240 rows, 0 violations; KR2 34 tables, 0 differ; KR4 real run 4.4 s, swap 424 ms (20000 records) |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 52 frozen files match and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | 0 recorded exceptions |

No `erp_rst*` or `erp_trst1*` database is left. No server is left running. The first `pnpm verify`
was cut short by a container restart, not by a failure; the rerun above is the full run.
