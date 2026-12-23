STATUS: DONE

# TIMPS1S10b · What a restore does with imports

Verify: exit 0 in 1658 s
Added to verify: 9.4 s

## Done when

1. `pnpm test packages/server-admin/test/restore tools/tenant-restore/test`: `Test Files 14 passed (14)`, `Tests 149 passed (149)`. Among them
   `swap.test.ts` and `other-tenants.test.ts`, whose comparisons and row factories are untouched.
2. `pnpm test packages/server/test/isolation/tenant-restore.test.ts packages/db/test/tenant-tables.test.ts`: `Test Files 2 passed (2)`,
   `Tests 18 passed (18)`.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok`, exit 0 each.
4. The whole `pnpm verify`, once, after the last change of code: exit 0, `Test Files 1613 passed | 26 skipped (1639)`,
   `Tests 64677 passed | 48 skipped (64725)`. `timps1-gate added`, `verify` and `fences`: ok.

## Built

- `packages/server-admin/src/restore/intake.ts`: the hook `intake.stop`, four statements, one a table, each naming only the rows it changes.
- `replay.ts`: `intake_runs: 'intake.stop'` in `REPLAY_REQUIRED`. `engine.ts`: `import './intake.ts'`.
- `docs/ARCHITECTURE.md`: the sentence on `REPLAY_REQUIRED`. `docs/DECISIONS.md`: three lines `- TIMPS1S10b:`.

## The test, `test/restore/intake.test.ts`

One capture, taken inside a running collect and a load that had written one of its three rows through the record store; then both went on.
- **Hook taken out**: the run ends `failed` `replay_missing:intake.stop`, the tenant's rows unchanged.
- **Staff job** (`requestRun` with the job's event, the job run by the harness) and **`pnpm tenant:restore`** (`main`), a tenant each: whole rows are
  compared with the restore point. Active runs `failed` `restored` with `batch_import_id` kept, `preview_run_id` null, `plan_to_ask` empty, the
  staged file `uploaded`, all objects `stale`, also those staged after the point or of a project made after it. The finished run, the other files,
  the idle project and the ledger keep every column. `runAtWork` finds no run for a job of that time.
- **`settleRun`** then writes 1 and refuses 2: the row written after the point is refused and its record is gone, though `command_log` still has its id.
- **The third tenant**, with the same import at work and staged, keeps every row.

Five parts of the hook were broken one at a time (no `paused`, no `plan_to_ask`, finished runs too, sources left, objects left). Each time the job's
and the command's test failed. The hook was put back before the full run.

Expectations changed, only those the brief names: `REPLAY_REQUIRED` in `guards.test.ts`; `restoreReplays()`, its title and `replays` in
`imports.test.ts`; `replays` in `swap.test.ts`. There the title and a comment also said "no hook registered" and now name `intake.stop`. Nothing in
`tools/tenant-restore/test/` had to change.

Rule 14: platform-specific, so nothing was searched or copied. Rule 16: no screen was left out.

## For the reviewer

- `intake.ts` exports `intakeStop` and `removeIntakeStop` so that the test can take the hook out and put it back. No code of the product uses the latter.
- The hook does not move `touched_at`, since the brief does not name it. After a restore to an old point the 30 days of the raw files count from the
  restored time, so the sweep may remove them sooner than 30 days after the restore.
- Not measured: how long the swap takes with a very large number of staged tables.
- `autobuild/FABLE_OWED.md` has no line for TIMPS1S10b yet; `timps1-gate owed` asks for one. Builders may not write there.

Deviations:
- Imported from `engine.ts` instead of `jobs/tenant-restore.ts`, as the brief says against the design's text (DECISIONS).
- The hook also clears `asked_at` of the runs it ends, as `moveRun` does; the report of TIMPS1S10a asked for it (DECISIONS).
- It does not call `markStagingStale`: `@erp/server` does not export it and `packages/server/src/**` is closed to this step (DECISIONS).

Skipped: none.
