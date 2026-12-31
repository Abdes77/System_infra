# Review of TIMPS1S10b · What a restore does with imports

No changes needed. No frozen contract file is in the step's diff, and no file was copied from elsewhere.

## What was checked

Read, not run, unless said otherwise.

- **The hook against the brief.** Each of the four statements names the tenant and only rows it changes. `batch_import_id` and the ledger stay;
  `finished_at` is set, which the sweep needs. It runs after the rows are loaded and after `records.imports.stop`, so the import of a stopped
  load has ended too and `settleRun` may settle its rows.
- **A collect or load at work during the swap.** Every writer of the intake takes the project's row first. One that comes after the swap finds
  that row gone (`NotFoundError`, tried again) or its run ended (`run_ended`), and `runAtWork` then finds nothing. Nothing can be staged as
  `ready` after the hook for a run of the undone time.
- **Every way in.** The job, the command and the rehearsal reach the restore through `engine.ts`; only the engine runs `swappingPhase`.
  `packages/server-admin/package.json` has no `sideEffects: false`, so a bundler keeps the bare import. `intake.ts` imports only `replay.ts`: no cycle.
- **What the hook leaves.** Rows of `stale` tables and of projects that no longer exist are deleted by parts 4 of `intake.sweep`; a project the
  point holds as `removing` is picked up by the daily sweep; `intake_source_info` stays, as with `markStagingStale`.
- **The tests.** The restore goes through the real job and through the command's `main`; whole rows are compared with the restore point, for the
  other tenant with its rows before the restores. The changed expectations in `guards.test.ts`, `imports.test.ts` and `swap.test.ts` are those the
  brief names, none loosened; the row factories are untouched.
- **The deviations.** Clearing `asked_at` is what `moveRun` does at every end of a run and what the report of TIMPS1S10a asked for. The own
  statements instead of `markStagingStale` follow from the closed paths. Both are in `docs/DECISIONS.md`.

## Noted, not changed

1. **Low: raw files may go soon after a restore to an old point.** `touched_at` goes back with the project, and the sweep counts its 30 days from
   it. A project last touched 25 days before now, as of the restore point, loses its files and staging five days after the restore, although
   the person was just told to collect again. Collecting or uploading moves `touched_at`. The brief does not name the column, so it is left; if
   the owner of the track wants the full 30 days, the hook is the place.
2. **Not measured: the time of the swap with very many staged tables.** The hook updates one row a table of the source, never the staged rows.

## What was run

- `pnpm test packages/server-admin/test/restore tools/tenant-restore/test`: 14 files, 149 tests passed.
- `pnpm test packages/server/test/isolation/tenant-restore.test.ts packages/db/test/tenant-tables.test.ts`: 2 files, 18 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S10b` and `fences TIMPS1S10b`: ok. No code was changed, so the whole `pnpm verify` was not run
  again; the builder's copy says `success: true`.
- `timps1-gate added TIMPS1S10b` now answers 0.0 s, because it counts only test files not yet committed. The builder's copy holds 9.4 s for
  `intake.test.ts`, the number in the report.
