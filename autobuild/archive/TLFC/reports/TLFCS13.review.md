# TLFCS13 review: the command: import, only when new, and clean

Two problems and one small one found and fixed. No way found by which `--clean` or `--if-new` harms the release in use or
the one before it, once database and bucket belong together (problem 2).

1. **Medium: a clean-up that had lost its lock went on removing.** `removeRelease` ran through all its lots (1,000 files
   each, with new tries), although another run could already be importing the same, cleaned release anew; its new files
   were removed, also after `ready`. Now the database must answer on the connection of the lock before **every** request that
   removes files, also before one that is tried again. In the folder it is asked once, before the removal.
   Changed: `tools/finder/clean.mjs`, and **`tools/finder/store.mjs`, which is of TLFCS11**: `removeRelease(release, before)`,
   with `before` optional, so other callers see no difference. `lock.mjs` is unchanged.
   Tests: `clean.test.ts` "removes no file of an import of that release that began meanwhile" (red without the fix: 3 lots
   instead of 1); `store.test.ts` "waits for `before` ahead of every delete ...", and one more check in the folder's case.
2. **Medium: the real bucket could be joined to a local database.** Only `--target` and "no address given" were refused. With
   `MIGRATOR_PLATFORM_DATABASE_URL` naming this machine (an `.env` of a developer) and `FINDER_S3_BUCKET` set, `--clean` went by
   the rows of the local database and could remove the files in use. Now refused with exit 1, for `--dry-run` too; a
   client that a test hands in is let through. The host is read as the driver reads it (`?host=` wins), in both directions.
   Changed: `places-import.mjs`. Test: `command.test.ts` "never join the real bucket and an address of this machine" (red without the fix).
   Consequence: a hosted database through a tunnel on this machine is refused as well. The workflow has none.
3. **Low:** an address that is not a valid one now ends with a line that names the variable. Case added to `command.test.ts`.

## What remains

- One lot already on its way when the lock is lost still lands: at most 1,000 files. A file it takes before the new import's last
  look makes that import end with 1; one that it takes after that look is not caught. That needs a request slower than a whole import.
- `--if-new` looks before it takes the lock, as the brief wants. If another run makes the release `ready` in between, it
  is imported once more; if it is activated in between, the import is refused.

## Checked, no change needed

- The mark is stored before the first file goes, under the table lock that activating takes too, and a marked release cannot be
  activated. An import and a clean-up cannot run at once. `releasesToClean` has the rule of `finder_catalogue_clean`.
- `--if-new` goes by the state of that one release, so the order of the releases does not matter; `latest` sorts by day, then by number.
- Exit codes, refused arguments, `--dry-run`, the report's sums. Output: only codes of errors that carry one, addresses cut out of the rest.
- The one line in `package.json` is the brief's. No frozen contract file changed. No file was copied from elsewhere.

## Run after the changes

- `pnpm test tools/finder`: 15 files, 330 tests passed. Clean, command and store once more at the end: 90 passed.
- `release.test.ts`, "are of the folder that was named ...", was red in two runs in between. `release.mjs` and that test were
  changed by somebody else in those minutes (01:54 and 01:55); green in every run since. Not touched.
- Biome on the seven files: no fixes. `--only typecheck` (does not cover `tools/`), `--only lint`, `--only check`: exit 0. Lint had been red
  earlier; the scratch file `tools/finder/.rv-net.mjs`, named by the review of TLFCS12, is gone since, not by me.
- Full verify not run, as instructed: the shared run was before these changes.
- Not proven: a real bucket, a hosted database.

For the orchestrator: a line for docs/DECISIONS.md, which is not on my list: "TLFCS13: the import also refuses the bucket when
the database's address is of this machine, a tunnel included; rejected: trusting that the address is the hosted one."
