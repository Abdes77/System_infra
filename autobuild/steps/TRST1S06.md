# TRST1S06 · Engine: stage, swap, outbox set-aside, counters, config republish, replay hooks, pointers

## Outcome

A real run replaces tenant A's rows with those of the restore point in one transaction, keeps
the never-rewound rows, merges number counters, never runs twice after a crash, keeps
configuration version numbers moving forward, makes sure no mail or webhook from the undone time
goes out while earlier waiting work still runs, and leaves every other tenant untouched (design
2.1, 2.2, 2.6, 2.10, 2.14, 3.2, 4.2, 4.4). KR2: after the swap A's `restore` tables equal the
snapshot's (the configuration aside, see below).

In `packages/server-admin/src/restore/`, plugged into the engine's phase table:
- `stage.ts`, phase `staging`: first clears stages left by earlier ended runs of the tenant;
  then for each `restore`, `guard` and `counter` table of `TENANT_TABLES` that exists live,
  reads the snapshot's rows of the tenant in primary-key order, pages of `pageRows` (default 500;
  `files` 20), as one JSON text per page (`coalesce(jsonb_agg(to_jsonb(t) order by <pk>),
  '[]')::text`) with the snapshot's column list, and hands the text to `restoreStagePut`. It
  always writes page `seq 0` of every such table, `'[]'` when the snapshot has no rows or no such
  table (`restore_swap` refuses `stage_missing` otherwise). Rows are never parsed in JavaScript (no
  `JSON.parse`). Position `{ table, after: [pk values], seq }` in `phase_cursor`; lease renewed
  per page; a stop between pages resumes at the next.
- `swap.ts`, phase `swapping`: one `commitChange` on `getTenantDb(tenantId, 'admin')`, the
  requesting staff member as actor, action `tenant.restore.applied`, object the run. Its `apply`:
  1. first looks for a `tenant.audit_log` row of action `tenant.restore.applied` for this run id:
     if there is one, the swap committed before a crash and the run goes straight to the next
     phase (nothing runs twice);
  2. reads the greatest live `config_versions.version` of the tenant;
  3. runs `RESTORE_SWAP_SQL` with `p_replace` = the `restore` and `guard` tables that exist live
     and `p_merge_max` = each `counter` table with its columns;
  4. the built-in replay step `config.republish`: version numbers that caches key on never go
     back (the loader caches by version, `packages/config/src/server/loader.ts` around line 92;
     the next version is `published.version + 1`, `convert.ts` around line 755). It publishes the
     snapshot's published configuration as a new version above the greatest live version read in
     step 2, through the configuration store's own write path (`commitVersion` of
     `packages/config/src/server/object-store.ts`, or the pattern of `writePatches` in
     `convert.ts`), inside this transaction;
  5. sets aside the tenant's unprocessed outbox events with `created_at > at` whose topic does
     not start with `job.staff.` (`processed_at = now()`, returning id and topic: report
     `outbox.setAside`, `byTopic`, up to 10,000 `ids`);
  6. runs every registered replay hook `run(tx, ctx)`;
  7. the audit detail holds per-table counts, the set-aside totals and `undoAt` (the second
     before the swap began), with the event `tenant.restore.applied`.
  A throw anywhere rolls all of it back and the run stays before the swap. Then the run row gets
  `swapped_at`, `report.swap = { ms, tables }`, `report.undoAt`.
- The swap runs under the tenant transaction limit of its process (30 s in the worker, 5 s in the
  cron drain): when the limit ends it, it is rolled back and the run waits in `needs_command`
  (nothing live changed, the stage kept) for `pnpm tenant:restore resume`.
- `finishing` of a real run: `rebuildPointers({ tenantId, role: 'client' })` and `{ tenantId,
  role: 'admin' }` of `@erp/jobs`, `source.close`, `finished_at`, the staff row, state `done`. From
  the swap's commit on, an error never ends the run `failed`: it stays in its phase and is resumed
  (the later phases are repeatable). TRST1S07 inserts `auth` between `swapping` and `finishing`.
- Append to `docs/DECISIONS.md` the line `- TRST1S06: ...` recording that configuration version
  numbers (which caches key on) never go back after a restore: the swap republishes the
  restored configuration as a new version above the live one.

Tests in `packages/server-admin/test/restore/swap.test.ts` (helpers of `support.ts` or a new
helper file; at most one capture; within 60 seconds):
- KR2: after a real run, every `restore` table of A equals the snapshot's (`md5(row::text)` per
  primary key; `config_versions` and `config_state` compared after setting the new version
  aside); `keep` tables unchanged; B's rows of every tenant table unchanged (key, `xmin`, `md5`).
- configuration: with the loader warm at version N+1, a restore, then a publish: the new
  document is served (no stale cache hit), and the version numbers only grew.
- a counter: live greater kept, snapshot greater taken.
- a test-registered replay hook runs inside the swap (sees the restored rows); one that throws
  leaves A exactly as before and the run not swapped.
- a pending mail event of A written after `at` is set aside and never delivered
  (`runJobsUntilIdle({ tenantIds: [A] })` runs no handler for it); an event written before `at`
  and still pending is delivered.
- the swap over a tiny transaction limit ends in `needs_command` with nothing live changed; a
  resume with the limit off finishes it.
- resume after a stop: between staging pages; after the swap's commit but before the run row is
  updated; after `auth`; after `finishing`'s pointers: each result equals an uninterrupted run,
  the swap ran once (one `applied` audit row) and A is never emptied.
- the stage is empty after `done`, `failed` and `cancelled`.
- Q38.16: a run whose source fails with an error text containing `postgres://user:secret@host/db`
  and the reason: no captured console or logger line, run row, report or audit detail holds
  `postgres://`, the password or the reason text.

## Read

- `docs/design/part-38.md` sections 2.1, 2.2, 2.6, 2.10, 2.14, 3.2, 3.3, 4.2, 4.4
- `packages/server-admin/src/restore/engine.ts`, `count.ts`, `replay.ts`; `packages/server-admin/test/restore/support.ts`
- `packages/db/src/restore.ts`, `tenant-tables.ts`, `snapshot.ts`; `packages/db/src/tenant-db.ts` lines 36-70
- `packages/config/src/server/object-store.ts` (`commitVersion`, `getPublished`), `convert.ts`
  lines 740-780, `loader.ts` lines 80-110
- `packages/jobs/src/rebuild.ts` lines 1-40, `packages/jobs/src/testing.ts` lines 1-60

## Owns

- `packages/server-admin/src/restore/stage.ts`, `swap.ts`, the wiring in `engine.ts`, `replay.ts`
- `packages/server-admin/test/restore/swap.test.ts` (and a new helper file if needed)
- `docs/DECISIONS.md` (lines appended)

## Do not change

- The test files of TRST1S01 to TRST1S05b; `packages/config/src/**` (use its write path, do not
  change it); frozen files; migrations.

## Done when

- `pnpm verify` exits 0; the report gives its total time
- `pnpm test packages/server-admin/test/restore/swap.test.ts packages/server-admin/test/restore/dry-run.test.ts packages/server-admin/test/restore/guards.test.ts` passes, `swap.test.ts` within 60 seconds
- `pnpm test:split packages/server-admin/test/restore/swap.test.ts` passes
- `stage.ts` and `swap.ts` contain no `JSON.parse`; `config.republish` and the applied-row check exist
- the `- TRST1S06:` line about version numbers is in `docs/DECISIONS.md`
- no `erp_rstcap_...` or `erp_rstrun_...` database is left; the report has the `Fable owed:` line

## Review (independent) and the Fable line

The swap changes tenant isolation (`docs/REQUIREMENTS.md` section 12). Its review runs on opus at
high by an agent that did not see the work (Fable is not used, owner 9 December 2026): no
statement touches another tenant, the never-rewound tables stay, a throw rolls everything back, a
resume never swaps twice. After the review the orchestrator adds to `autobuild/FABLE_OWED.md`
`| TRST1 | TRST1S06 | second look at the independent isolation review of the stage and the swap (restore_swap call, applied-row check, config republish, outbox set-aside, replay hooks, pointers) (done on Opus at high) | git log --oneline --grep '^TRST1S06' |`.
The builder copies that line into its report under `Fable owed:`.

## Out of scope

- Sign-in rows (TRST1S07), the job, procedures and feature (TRST1S08), the command (TRST1S09).
