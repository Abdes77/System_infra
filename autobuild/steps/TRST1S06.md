# TRST1S06 · Engine: stage, swap, outbox set-aside, counters, replay hooks, pointers

## Outcome

A real run replaces tenant A's rows with those of the restore point in one transaction, keeps
the never-rewound rows, merges number counters, makes sure no mail or webhook from the undone
time goes out while earlier waiting work still runs, and leaves every other tenant untouched
(design 2.1, 2.2, 2.6, 2.10, 2.14, 3.2, 4.2, 4.4). KR2: after the swap A's `restore` tables equal
the snapshot's.

In `packages/server-admin/src/restore/`, plugged into the phase table of `engine.ts`:
- `stage.ts`, phase `staging`: first clears stages left by earlier ended runs of the tenant;
  then for each `restore`, `guard` and `counter` table of `TENANT_TABLES` that exists in the
  snapshot, reads the snapshot's rows of the tenant in primary-key order, pages of `pageRows`
  (default 500; `files` 20), as one JSON text per page (`coalesce(jsonb_agg(to_jsonb(t) order by
  <pk>), '[]')::text`) together with the snapshot's column list of that table, and hands the
  text to `restoreStagePut` with the page's `seq`. Rows are never parsed in JavaScript (no
  `JSON.parse`; read the aggregate as text). Position `{ table, after: [pk values], seq }` in
  `phase_cursor`; the lease is renewed per page; a stop between pages resumes at the next.
- `swap.ts`, phase `swapping`: one `commitChange` on `getTenantDb(tenantId, 'admin')`, the
  requesting staff member as actor, action `tenant.restore.applied`, whose `apply` runs
  `RESTORE_SWAP_SQL` with `p_replace` = the `restore` and `guard` tables that exist live and
  `p_merge_max` = each `counter` table with its columns; then sets aside the tenant's
  unprocessed outbox events with `created_at > at` whose topic does not start with
  `job.staff.` (`processed_at = now()`, returning id and topic: report `outbox.setAside`,
  `byTopic`, up to 10,000 `ids`); then runs every registered replay hook `run(tx, ctx)`; the audit
  detail holds per-table counts, the set-aside totals and `undoAt` (the second before the swap
  began), and the event `tenant.restore.applied`. A throw anywhere rolls all of it back and the
  run stays before the swap. `swapped_at`, `report.swap = { ms, tables }`, `report.undoAt`.
- The swap runs under the tenant transaction limit of its process (30 s in the worker, 5 s in
  the cron drain): when the limit ends it, it is rolled back and the run waits in state
  `needs_command` (nothing live changed, the stage kept) for `pnpm tenant:restore resume`.
- `finishing` of a real run: `rebuildPointers({ tenantId, role: 'client' })` and `{ tenantId,
  role: 'admin' }` of `@erp/jobs`, `source.close`, `finished_at`, the staff row
  `tenantRestore.finished`, state `done`. From the swap's commit on, an error never ends the run
  `failed` or goes back: the run stays in its phase and is resumed (both later phases are
  repeatable). A failure or cancel before the swap clears the stage (TRST1S05's path).
- TRST1S07 inserts the `auth` phase between `swapping` and `finishing`; leave that seam.

Tests in `packages/server-admin/test/restore/swap.test.ts` (tenants A and B made by the test,
a capture "two minutes ago", then changes to both):
- KR2: after a real run, for every `restore` table, A's rows equal the snapshot's
  (`md5(row::text)` per primary key); `keep` tables unchanged live; B's rows of every tenant
  table unchanged (primary key, `xmin`, `md5`).
- a counter: live greater kept, snapshot greater taken.
- a test-registered replay hook runs inside the swap (sees the restored rows); a hook that
  throws leaves A exactly as before and the run not swapped.
- a pending mail event of A written after `at` is set aside and never delivered
  (`runJobsUntilIdle({ tenantIds: [A] })` of `@erp/jobs/testing` runs no handler for it); an
  event written before `at` and still pending is delivered.
- the swap over a tiny transaction limit (`setTransactionLimitMs` or `TENANT_TX_LIMIT_MS`) ends
  in `needs_command` with nothing live changed; a resume with the limit off finishes it.
- a stop after a staging page then a resume gives the same result as an uninterrupted run; the
  stage is empty after `done`, `failed` and `cancelled`.
- the `applied` entry and the staff row exist, and none of them holds a record value or a URL.

## Read

- `docs/design/part-38.md` sections 2.1, 2.2, 2.6, 2.10, 2.14, 3.2, 3.3, 4.2, 4.4
- `packages/server-admin/src/restore/engine.ts`, `count.ts`, `replay.ts` (TRST1S05)
- `packages/db/src/restore.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/src/snapshot.ts`
- `packages/jobs/src/rebuild.ts` lines 1-40, `packages/jobs/src/testing.ts` lines 1-60
- `packages/db/src/tenant-db.ts` lines 36-70 (transaction limit)

## Owns

- `packages/server-admin/src/restore/stage.ts`, `swap.ts`, and the wiring in `engine.ts`, `replay.ts`
- `packages/server-admin/test/restore/swap.test.ts` and the helpers of that folder

## Do not change

- `packages/db/test/restore/**`, `packages/db/test/tenant-tables.test.ts`,
  `packages/server-admin/test/restore/outside.test.ts`; frozen files; migrations.

## Interfaces

- Consumes: `restoreStagePut`, `restoreStageClear`, `RESTORE_SWAP_SQL` (TRST1S01),
  `TENANT_TABLES` (TRST1S02), snapshots (TRST1S03), the engine (TRST1S05).
- Provides: the real-run phases; TRST1S07 adds `auth`, TRST1S08's job and TRST1S09's command
  drive them; `needs_command` is what the command resumes.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server-admin/test/restore/swap.test.ts packages/server-admin/test/restore/dry-run.test.ts` passes
- `pnpm test:split packages/server-admin/test/restore/swap.test.ts` passes
- `stage.ts` and `swap.ts` contain no `JSON.parse`
- after the tests no `erp_rstcap_...` or `erp_rstrun_...` database is left

## Review (independent) and the Fable line

The swap changes tenant isolation (`docs/REQUIREMENTS.md` section 12). Its review runs on opus
at high by an agent that did not see the work (Fable is not used, owner 9 December 2026); it
checks the design 5 reviewer list for the swap (no statement touches another tenant, the
never-rewound tables stay, a throw rolls everything back). After the review the orchestrator
adds to `autobuild/FABLE_OWED.md` the line
`| TRST1 | TRST1S06 | second look at the independent isolation review of the stage and the swap (restore_swap call, outbox set-aside, replay hooks, pointers) (done on Opus at high) | git log --oneline --grep '^TRST1S06' |`.
The builder copies that line into its report under `Fable owed:`.

## Out of scope

- Sign-in rows (TRST1S07), the job, procedures and feature (TRST1S08), the command (TRST1S09).
