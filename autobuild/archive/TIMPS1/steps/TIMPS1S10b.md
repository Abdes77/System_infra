# TIMPS1S10b · What a restore does with imports

## Outcome

When staff restore a workspace to an earlier moment, no half-finished import goes on by itself, and nobody previews
staged rows that no longer fit the records. A restore from any entry point does this, or is refused. (Needs neither
package.)

## Read

- autobuild/SPEC.md Q40.111; docs/design/part-40-core.md section 3 from "Restore manifest" to its end
- packages/server-admin/src/restore/{replay,engine,swap}.ts; packages/server-admin/test/restore/{support,swap-support}.ts,
  packages/server-admin/test/restore/{imports,guards,swap}.test.ts
- packages/server-admin/src/jobs/tenant-restore.ts, tools/tenant-restore/cli.ts, tools/tenant-restore/test/cli.test.ts

## Owns

- packages/server-admin/src/restore/intake.ts (new), `replay.ts` (the entry of `REPLAY_REQUIRED`), `engine.ts` (one import)
- packages/server-admin/test/restore/intake.test.ts (new); in guards.test.ts, imports.test.ts, swap.test.ts and
  tools/tenant-restore/test/ only the expectations named below; docs/ARCHITECTURE.md, the sentence on `REPLAY_REQUIRED`

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- `packages/server/src/**`; every other test of the restore.

## Interfaces

`registerRestoreReplay({ name: 'intake.stop', run })`, and `intake_runs: 'intake.stop'` in `REPLAY_REQUIRED`. Inside the swap's
transaction, for this tenant only, the hook:

- sets `queued`, `running` and `paused` runs to `failed`, `error_code` `restored`, `finished_at` now, `batch_import_id` kept
  (settling needs the ledger only); their ledger rows stay: the sweep settles them from the restored history;
- clears every `preview_run_id` and empties `plan_to_ask`;
- sets every object to `stale`, and every source in state `staged` back to `uploaded`. A file whose bytes went after the
  snapshot is found out by the next collect (`file_gone`, S06a).

Each statement's `where` names only rows it changes: a finished run, a source not `staged` and a project without preview or open question keep every
column. The row factories of S02 are such rows (run `done`, source `uploaded`, `preview_run_id` null, `plan_to_ask` `[]`), because
`swap.test.ts` and `other-tenants.test.ts` fill every `restore` table from them and want the live rows equal to the snapshot. If one of the two
fails, repair the hook or that factory row, never the comparison.

**Where it is imported: a choice against the design's text.** The design imports the hook from
`jobs/tenant-restore.ts`. The command-line tool, the rehearsal and most tests go through `restore/engine.ts` without that
file, and with the new entry each would then be refused with `replay_missing:intake.stop`. The requirement is that no
restore runs without the hook, so `engine.ts` imports `./intake.ts`, which every way in passes. Write the choice into
docs/DECISIONS.md as `- TIMPS1S10b:`.

**Expectations that change because a hook now exists** (corrected, none loosened): `REPLAY_REQUIRED` in guards.test.ts gains
the entry; `restoreReplays()` in imports.test.ts is no longer empty but holds exactly `intake.stop` (and the title says
so); the `replays` lists in imports.test.ts and swap.test.ts end with `'intake.stop'`. Anything else that fails is a
defect of yours.

Its tables may hold much: one statement a table, no loop over rows, so that the swap's time does not grow with staging
more than an update of its objects does. `transient` tables are neither copied nor emptied by the restore itself.

**The test is a restore through the real job**, not a call of the hook: `restoreKit`, `requestRun` and the job's run, as
imports.test.ts does. The point lies inside a running collect and after rows were written through the store with ledger
rows; afterwards: the run `failed` `restored`; objects `stale`; sources `uploaded`; `settleRun` finds the rows written before
the point and refuses those after it, whose records are gone; the other tenant untouched; and once more through the
command-line tool's path. A run whose hook is taken out is refused with `replay_missing:intake.stop`.

**Rule 14.** The extension point exists; nothing new beside it.

## Done when

- `pnpm test packages/server-admin/test/restore tools/tenant-restore/test` passes
- `pnpm test packages/server/test/isolation/tenant-restore.test.ts packages/db/test/tenant-tables.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- Collecting again after a restore with real files (S10c); undo after a restore (TIMPS2, TIMPS).

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S10b.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S10b` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S10b` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
