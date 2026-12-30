# TS6DS04 · Bulk copy

Group 1 (before the merge of `main`): this step needs nothing of tracks TS6A or T11F.

## The work exists already: apply it, check it, do not build it anew

This step was built once in a container that was too slow for a green `pnpm verify` and was given up. Its complete work
is `autobuild/failed/TS6DS04.patch` (three files: `packages/db/src/copy/bulk.ts`, `packages/db/test/copy/bulk.test.ts`,
`packages/db/test/copy/kit.ts`); what is known about it is `autobuild/failed/TS6DS04.md`. Your job:

1. `git apply autobuild/failed/TS6DS04.patch` (it applies cleanly). Leave the patch file and its note where they are.
2. Read the three files against "Outcome" and "Done when" below. Change them only where they miss one of these; do not
   rewrite, restyle or rebuild what works.
3. Run `pnpm test packages/db/test/copy`, then the one full `pnpm verify` of the rules at the end.
4. Write a new report. Carry over from `git show 538eb7f1:autobuild/reports/TS6DS04.md` the section "What the reviewer
   should know" and the four lines starting `DECISIONS:`, corrected where you changed something.

Measured in this container before this step (23 December 2026): the full verify on the branch without this work exited 0
in 1,741 s, with no case at its limit. The cleanup hook that ran over 10 s in the old container
(`packages/db/test/dated/scratch.ts`, `afterAll`) drops its databases one after the other, and PostgreSQL 16 forces a
checkpoint and waits for it at every drop. Here a drop takes 0.1 to 0.9 s, also under a write load, and the longest
checkpoint of the whole verify took 0.8 s (fsync on). So the old overrun fits a slow disk and is not expected here. Give
the time of the file's hook in your verify run in the report if the reporter shows it. If the hook does run over 10 s
again, that is a finding with its numbers: no hook limit is raised.

## Outcome

`packages/db/src/copy/bulk.ts` copies every table of one tenant from a source to a target database in small
batches that can stop at any point and go on later, without slowing the source's other tenants (Q30.53, design
2.19). Production does not call it yet (TS6DS07a does).

- `copyTable({ source, target, tenantId, table, after, throttle, onBatch, signal })`: reads by primary-key order
  (keyset, never offset), at most `BATCH_ROWS = 5_000` rows and about 16 MB per batch (`batchRows` of the policy
  where it has one; `tenant.files` holds bytes), each batch one `readTenant`; writes one `writeTenant` per
  batch; then `await onBatch({ table, after, rows })` with the last key as JSON text, which the caller saves.
  Starting again with a saved `after` gives the same result; a batch written twice (killed before `onBatch`)
  changes nothing.
- `copyTenant({ source, target, tenantId, progress, save, … })`: every table that is not `skip`, one after the
  other in name order, with `progress = { done: string[], table?, after?, rows: Record<table, n> }` saved
  through `save(progress)` after every batch. TS6DS07a puts it in `tenant_moves.cursor`.
- `writeRows(tx, table, rows)`: the one writer of target rows, used by the later steps too: insert, `on conflict
  (<primary key>) do update` of every other column.
- **Exact values.** Each column travels as its own text (`<column>::text`, cast back to its type), with explicit
  column names in a fixed order: never `select *`, never `row_to_json` (a jsonb `null` and an SQL null would
  become the same), never by column position (two databases can hold the same columns in another order, because
  migrations of parallel tracks are applied in another order). Generated columns (`knowledge_items.search`) are
  never written. `COPY … FROM` is not possible: the tables have forced row-level security.
- **A second unique index.** The source moves on while it is read, so a batch can bring a value that a stale row
  of the target still holds (a renamed connection key, `is_default` moved to another row, a new holder of a
  unique code). The insert then fails with `23505` on an index that is not the primary key. `writeRows` removes
  the stale rows of the same tenant that hold those values and writes the batch in the same transaction; what it
  removed comes back with a catch-up round. `catalogTables` gives the indexes; partial, expression and `nulls
  not distinct` ones exist (list them from the catalog).
- **Throttle.** `throttle: { rowsPerSecond = 20_000, maxActive = 20 }`: a rate limit over all tables, and a
  pause of 1 s, repeated, while `pg_stat_activity` of the source database shows more than `maxActive` active
  client backends besides the engine's own (`pg_read_all_stats`, granted by TS6DS03a, lets it see them). Clock
  and sleep are parameters, so tests do not wait.
- `signal` stops between batches.

## Read

- `docs/design/part-30.md` 2.19
- `packages/db/src/copy/policies.ts`, `session.ts`; `packages/db/test/copy/kit.ts` (TS6DS02, TS6DS03a)
- `packages/db/src/migrate.ts`: `quoteIdent`
- `packages/db/test/tenant-rows.ts` (top)

## Owns

- `packages/db/src/copy/bulk.ts`, `packages/db/test/copy/bulk.test.ts`, additions to
  `packages/db/test/copy/kit.ts`

## Interfaces

- Provides `copyTable`, `copyTenant`, `CopyProgress`, `writeRows`, `Throttle` to TS6DS05, TS6DS06 and TS6DS07a.
- `kit.ts` gains `sameRows(source, target, tenantId, table)` for tests: both sides' rows as text, compared.

## Done when

- `pnpm test packages/db/test/copy/bulk.test.ts` passes, with a tenant that has rows in every copied table and a
  neighbour in each database:
  - after `copyTenant` every copied table is equal on both sides, `skip` tables are empty on the target, and the
    neighbours' rows are unchanged
  - killed after every single batch boundary, before and after the save, and started again: the same end result
    (a small `batchRows` makes many boundaries)
  - microseconds, numerics beyond 2^53, bytea, jsonb `null` against SQL null, infinity and a table whose columns
    are in another order on the target (altered in the scratch database) all arrive exact
  - each kind of second unique index of the catalog with a stale holder on the target
  - the rate with the injected clock; the pause with a real busy connection of `erp_client` on the scratch
    source (`maxActive = 0`), and none once it ends
- `EXPLAIN` of the keyset read uses the primary key for `tenant.records_v2` and `tenant.audit_log_v2` (a case)
- the file takes at most 30 s of a run; no case over 5 s
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Changes made during the copy (TS6DS05); the proof that both sides are equal (TS6DS06); the parts of the dated
  tables on the target and the move row (TS6DS07a).

Builder rule 14: this is the product's own copy under row-level security with a resumable cursor; no search is
needed.

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s
  (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests
  fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test (owner, 9 December 2026).
- **Files the unmerged tracks change** are not touched, by the builder or the reviewer (the gate compares them):
  `package.json`, `pnpm-lock.yaml`, `.env.example`,
  `packages/db/src/{index,contract,env,migrate,platform-api,tenant-db,testing,dated-parts,logs,storage}.ts`,
  `packages/db/package.json`, `packages/db/migrations/**`, `packages/db/test/write-path/exports.test.ts`,
  `packages/db/test/client-role.extras.json`, `tools/db/lib.mjs`, `tools/db/global-setup.mjs`,
  `tools/contract-frozen.json`, `docs/**`, `packages/i18n/locales/**`. Do not copy or imitate code of those
  tracks. A decision goes into your report as a line starting `DECISIONS:` (not into `docs/DECISIONS.md`,
  whatever the general rules say: TS6DS01a writes them there).
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
