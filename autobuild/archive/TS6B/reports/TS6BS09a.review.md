No changes needed.

# Review of TS6BS09a: the staff server's lists of databases

I changed no code, test or document. The step changed no frozen contract file and copied no file. I did not run the full `pnpm verify` again: the builder's log
(`.tmp/ts6bs09a-verify.log`: `verify: ok in 2173.4 s`, `EXIT 0`) is newer than every code, test and document file of the step.

Run by me, with `NEON_API_KEY` unset: the `ts6b-checks.mjs tests …` command of "Done when", all eleven files: `ts6b tests: ok, 131 test(s) of 11 file(s) passed, none skipped`.
I did not repeat the builder's trials with parts of the change taken out.

## The brief's two questions

**Can one row stop an alert, or keep one open, for a database that serves nobody?** Not through a list of this step.

- `git grep "platform.databases"` in the package leaves one query, `servedDatabaseIds`. The five callers use it, and a list the caller gives is not filtered.
- `partsDatabasesOf` also awaits `datedPartsDatabaseIds()`, which fails as a whole on a credential that does not open. It asks only for databases `active` or `draining`, so a retired
  row cannot cause that. One in use can stop `partitions_short` and `default_rows` for `main`; the brief says to leave that call.
- `isolation_defect` without a restriction resolves the alert of a retired database at its next evaluation, because reconciling closes every key it did not return.
- `archive_refused` can stay open for a retired database, as the builder reports. It reads `platform.archive_runs`, not a list of databases, and the month may still hold rows
  someone has to look at. Leaving it is right for this step.

**Is there a path left on which an export asks a Neon project for the rows of a database that is not there?** Not for a new export, except a `NEON_PROJECT_ID_<ID>` that names the
wrong project (left to TS6E).

- `open` decides through `sourceOf`; the Neon client gets `neonProjectIdFromEnv`, so the fallback is gone from the calls too, not only from the choice.
- An export already waiting for its branch does not decide again. Without a project it fails with a fixed sentence.

## Seen, not changed (low)

- **An export whose branch was already open before this change** keeps the project ids in its cursor, so it can still ask the project the old fallback chose until it ends. This comes
  from reading the code. It matters only for an export that is running during the deploy.
- **`archiveSlice` still takes open runs of a retired database that the environment names.** If that database is gone, its run is tried again each time its lease of 60 s ends, with an
  error each time. Other runs can be claimed while the lease holds. It was so before, and the brief gives this step the list of `archiveRuns` only.
- **The head comment of `lifecycle/export.ts` (line 9) still says `exportSourceFor` decides**; it is `sourceOf` now. A later step that edits the file can correct it.
- **The builder's split into `exportSourceFor` and `sourceOf` is right.** The brief's one deciding function and its unchanged assertions cannot both hold in a synchronous function.
  It is in docs/DECISIONS.md.

## Also checked

- Log lines and errors of the new code carry ids and rule names only.
- The one changed expectation in `branch.test.ts` is the one the brief names; no other assertion was changed or removed.
- The guard in `logged.test.ts` passes unchanged, and `fleet/databases.ts` opens no tenant.
- The slow file uses its own platform database and drops it; none was left after my run. The shared-database cases assert on their own rows and on `main` only.
- `.env.example` and the four DECISIONS lines match the code.
