# RESTORERULE: the rule of the restore functions, ahead of track TS10B

Branch `claude/chain-f-restore-rule`, cut from main `833fdb67bb`. Source: `claude/final-build-ts10b-f` at `a3ed8f29c7`.
Nothing is committed or pushed. No stop was met: no sixth source file, no table a restore stages is refused.

Changed frozen file: `docs/contracts/tenancy.md` (§2.5). Its record names `autobuild/reports/RESTORERULE.review.md`,
which the reviewer writes.

## Taken

| What | From |
|---|---|
| `packages/db/migrations/tenant/3811` to `3815` | byte for byte (`git show <track>:<file> \| cmp - <file>`: five times the same) |
| `packages/db/src/restore.ts`, `tenant-tables.ts` | the track's text; comments only |
| `packages/server-admin/src/restore/errors.ts` | the track's file: `changed_since:<table>` of the swap function is a known code |
| `packages/server-admin/src/restore/replay.ts` | only `guardTableRewound`: `null` for a table the swap did not write |
| `packages/server-admin/src/restore/swap.ts` | only the caller of `guardTableRewound` and the comments about the rule |
| `packages/db/test/restore/{functions,placements}.test.ts`, `packages/db/test/documents/tables.test.ts`, `packages/server-admin/test/restore/{guard-prints,other-tenants}.test.ts` | the track's files, whole |
| `packages/db/test/restore/rule.test.ts` | the track's file but for one line of `NARROWED` (below) |
| `packages/server-admin/test/restore/swap.test.ts` | the track's file without `remainingMs` (another step) |
| `packages/server/test/isolation/tenant-restore.test.ts` | the track's file without `OWN_TABLES` (`pnpm test:moved`) |
| `docs/contracts/tenancy.md` §2.5 | the track's clause, word for word |
| `docs/DECISIONS.md` | 18 lines of the track word for word, 4 of this step, 1 `CONTRACT` record |

Not named in the brief, taken all the same:

- `packages/server-admin/test/restore/api-keys.test.ts`, the track's file. It wrote its record to `tenant.records` of a
  `split` workspace, which 3812 leaves alone.
- `docs/HOWTO.md`, the track's four lines on kind `guard`. The old text would lead the next builder to a table that
  stops every restore.

`docs/ARCHITECTURE.md` has a new paragraph on the rule and half a sentence at `guard`. The track has no text for it.
`NEEDED` is a list of `rule.test.ts` and came with it. `REPLAY_REQUIRED` needed no change.

**One line differs from the track on purpose.** `rule.test.ts` asks for the trigger `records_type_moves_guard` for
`record_type_move_dirty`. That trigger comes with 3302. In a database made from main the case "no table is named in the
rule without need" failed; in `erp_test`, which then held 3302, it passed. The line now names no trigger; every other
line still needs its own. When TS10B merges main, the track's line is right again.

**Replaced assertions of main**, each as on the track, reasons in `docs/DECISIONS.md`:

- `tables.test.ts`: the swap no longer writes damaged invoices back, it refuses them; and the client's attacks are
  tried after a swap of equal rows.
- `swap.test.ts`: KR2 expects zero counts for `storage_state`; the placement case expects the rows left as they are.
- `functions.test.ts`: the round trip names the tables the rule replaces, no longer every table.

## Left out

- Everything of a type that moves: 3302, `moved-types.ts`, `erp.type_move_restore`, the changes in `count.ts`,
  `engine.ts`, `explain.ts`, `intake.ts`, `stage.ts`, `versions.ts`, the placement parts of `replay.ts` and `swap.ts`,
  `packages/records`, and the tests `moved-types.test.ts`, `moved-support.ts`, `type-moves-guard.test.ts`. So the check
  phase still compares every row of the two placement tables.
- `packages/server/test/isolation/definer-temp-types.test.ts` (TS10BS07a): a retry after a lock timeout, not the rule.
- `support.ts` and `procedures.test.ts` of the restore tests: `test:moved` and `remainingMs`.
- `docs/THREAT_MODEL.md` lists the refused tables without the new ones, as on the track.

## The four points

Tests ran with the repository's vitest config without its global setup, because that one migrates and may rebuild the
shared databases. Two scratch databases of this build were made with `migrate` of `packages/db/src/migrate.ts`:

- `none`: main's 292 files, then this worktree, which applied exactly 3811 to 3815;
- `track`: the track's 298 files, then this worktree, which applied nothing.

**1. A restore still passes: yes.** `packages/db/test/restore`, `packages/db/test/documents`, `tenant-tables.test.ts`,
`packages/server-admin/test/restore` and `tenant-restore.test.ts`: 41 files, 477 tests passed on `none`, the same on
`track`. `rule.test.ts` finds no table of today that a restore stages and the rule refuses. On `erp_test` as it then was
(with 3302) the same folders passed in separate runs, before the documents were written. With
`RECORDS_TEST_LAYOUT=legacy` on `none`: `packages/db/test/restore`, `tenant-restore`, `swap`, `other-tenants` and
`api-keys`, 90 passed.

**2. The four website tables are refused: yes.** Main has none of them. The planted tables are in
`tenant-restore.test.ts` (the track moved them there), not in `rule.test.ts`; `functions.test.ts` refuses the names
without a table. Control: with the function of 3813 put back on `none`, the website case failed, and two cases of
`rule.test.ts` failed for the invoice tables.

**3. Both databases end the same: yes.** Text, owner, grants and settings of every function outside the system schemas
were compared, and a `pg_dump -s` of both. `restore_stage_put`, `restore_stage_clear`, `restore_swap` and
`rule_of_restore` are the same, and so are the five checksums in `meta.schema_migrations`. The functions that differ are
the two of 3302: `records_type_moves_guard`, and `record_type_columns_transition`, which 3302 re-creates. Of the 105
differing lines of the dumps I read the first 20, all of these two functions.

**4. Main's servers on the new migrations: refused or right, never wrong.** The five source files were put back to main's
text for the run, then restored (compared with the saved patch). A probe, since deleted, made one dry and one real run
for each kind of workspace:

| Workspace | Main's code | This branch |
|---|---|---|
| with a row in `storage_state` | `failed`, `changed_since:storage_state` | `done` |
| no such row | `done` | `done` |
| no such row, with an invoice | `failed`, `changed_since:document_renders` | `done` |
| no such row, with a placement | `failed`, `changed_since:record_type_columns` | `done` |

- Each failed run removed and changed no row; it added two audit and two outbox rows, and no swap was recorded.
- Cause: main's `guardTableRewound` takes "zero deleted" for a table that was rewound, and the transaction rolls back.
- In the `done` run both codes left the same tables unlike the snapshot: `records` and `record_index` (the unused old
  tables of a `split` workspace), `module_settings`, `tax_entity_settings` and `imports`.
- Main's own restore tests on the new migrations: 103 of 272 fail. I read their codes and messages in summary, not one
  by one; the code named is nearly always `changed_since:storage_state`.
- A run refused in that window has ended. It has to be started again, with a new preview, once the new servers run.

## Checks

`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `node tools/checks/frozen.mjs`: ok.

## Not verified

- The full `pnpm verify`, `pnpm test:split` and the browser suites were not run.
- An independent review is still needed before this ships (tenant isolation; the frozen contract).
- `frozen.mjs --reviewed` cannot pass before `RESTORERULE.review.md` exists.
- The real website tables of TWS1 were not tried here; the review of TS10BS12a did that on the track.
- The merge of main back into TS10B was not tried. Expect doubled lines in `docs/DECISIONS.md`, a new contract record,
  and the one line of `rule.test.ts`.

## What happened on the shared machine

- **My mistake:** I ran all of `tools/db` against a scratch database. Its `global-setup.test.ts` builds this checkout's
  scratch template and drops those of other checkouts. So `erp_tpl_a5ee708e58b3c886`, the template of
  `/home/user/System_infra`, is gone. It is a cache: the next ordinary test run there builds it again. The failures of
  that run came from the scratch database and the missing setup; it is no evidence for this step.
- My runs on `erp_test` helped it grow from 289 to 301 MB, over the 300 MB at which an ordinary test run rebuilds it. It
  was rebuilt at 17:44 UTC, not by this build (none of my runs had the global setup); most likely by a run in
  `/home/user/archive-keep`, whose template is the one there now. **`erp_test` now holds main's migrations only: 3302
  and 3811 to 3815 are missing.** The next ordinary test run in the track's checkout applies them.
- Both scratch databases are dropped and this checkout's template is gone. No process of this build is running.
- No command was refused by the permission control.

## After the review: three red cases of `intake-profiles/leaving.test.ts`

The whole run of the bundle was red in "restoring a workspace leaves the shelf as it is" (3 cases): a row in `tenant.records` was still
there after a restore. The cause is the test, not the restore: its workspaces are in the layout `split`, so their records are in
`tenant.records_v2`, and migration 3812 leaves the old table alone. The track had repaired the file at its fourth merge
(`autobuild/reports/TS10B.merge4.md`); that repair was not taken along here. It is now, word for word.

New: `packages/server-admin/test/restore/layouts.test.ts`, one real restore per layout. Records made, changed and deleted since the moment
are all as they were, with their search values, and a row in the unused table of a `split` workspace stays. It turns red when the rule
leaves `records_v2` alone (tried on a scratch database). It would not have found the old test's mistake; it proves what that test meant to show.

Runs: `leaving.test.ts` 3 failed before, 10 passed after; `server-admin/test/restore`, `intake-profiles` and `db/test/restore`: 41 files,
427 passed, on a scratch database made from this branch. No migration and no product code changed.
