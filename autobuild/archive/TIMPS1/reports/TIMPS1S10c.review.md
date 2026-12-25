# Review of TIMPS1S10c · The whole path, and no value beside staging

One small problem found and corrected, in two texts. No code and no test changed. No frozen contract file is in the step's diff, and no file was copied from elsewhere.

## Found and changed

1. **Low: the two limits were described as the worker's alone.** `.env.example` and `docs/ARCHITECTURE.md` said that `INTAKE_FILE_MAX_CELLS` and `INTAKE_FILE_MAX_ROWS`
   belong to `pnpm worker`. The client API reads them too: its cron route drains the queue `bulk`, where `intake.collect` runs, while no worker is alive
   (`packages/server/src/routes/cron.ts`, `clientDrain`). An owner who set them on the worker alone would have the defaults there. Both texts now name both processes.

## Noted, not changed

- **Two log lines print an error with its text.** `discard` and `removeSourceBytes` in `packages/server/src/intake/uploads.ts` write `scrubError(error)`, which takes out secrets
  but not the message. Their statements and calls to the store hold ids and fixed words only, so I see no way for a name or a cell to get there today. `no-values.test.ts` does not
  provoke a failure at either place. A later step that gives one of them a text of the file must withhold the message.
- **An answer that fails the contract's own output check** is raised outside `answered`, as the builder says. By reading: the reporter sends an error's name, message and frames, never
  its cause, so the answer itself would not leave the process. It was not provoked.
- The outer catch of `proposeWithModel` is reached by no test here, as the builder says. It logs a fixed word.
- The whole path cancels a collect that is still queued, not one that is half way.

## Run

- `pnpm test packages/server/test/intake packages/server-admin/test/restore/intake.test.ts`: 62 files, 2420 tests passed.
- `timps1-gate.mjs cases 1 3 8 9 10 11 15 16`, `mounted`, `added TIMPS1S10c all` (231.8 s) and `verify TIMPS1S10c`: `ok`, exit 0 each.
- `node tools/verify.mjs --only lint`, `--only check`, `--only typecheck`: `ok` each, after the change of the texts; typecheck came from the cache. One paragraph of
  `docs/ARCHITECTURE.md` was wrapped again after that, its words the same.
- The whole `pnpm verify` was not run again, since no code changed. The builder's run and its copy stand.

## Tried by breaking the code, each put back

Each was seen by a failing test of this step:
- `collect.test.ts`: the sum of the rows of a file's tables left out; the row limit one too low.
- `no-values.test.ts`: `TENANT_BUSY` withheld like a failure; the plan in the audit entry of a save; a file's name in the audit entry of an upload; a cell in the run's `cursor`.
- `no-values.test.ts` and `whole-path.test.ts` run together: a file's name in `file_objects`. The listing I kept shows failures of the first only.
- `whole-path.test.ts`: a cancel ignored.
- `restore/intake.test.ts`: the rows of stale tables left by the sweep.

## Only read

- `answered` with all its callers (every handler of `intake.*` goes through it or `changing`), and what the request path does with each error it lets through.
- The parser of the variables, the reader's count of cells (over the whole file) and of rows (of each table), and the check that adds the rows up.
- Case 15, the restore cases and the search itself: its tables, places and spellings of a mark.
