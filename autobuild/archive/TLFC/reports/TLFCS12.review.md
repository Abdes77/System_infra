# TLFCS12 review: the import, with crashes

One problem found and fixed. No way found to a release that is called `ready` with a file missing or wrong at that moment.

1. **Medium: a run that had lost its lock could send another file.** `lockWatch` puts its question and goes on without
   the answer while the last one is less than 15 s old, also when the connection was closed long before and only nobody
   had asked. So after an upload during which the lock was lost, the old run sent one more file, possibly after
   another run had set the release `ready`. `lockWatch` now lets one turn pass after the question, in which a
   closed connection answers. No round trip is added. Changed: `tools/finder/lock.mjs`.
   Tests: `lock.test.ts` "says at the first call that a connection is closed when that is known already" (red without
   the fix), and the two below; the second of them found the fault.

Tests added for the case the builder names (`import.test.ts`, "a file on its way when the lock is lost, which lands after
another run is done"): the old run sends that one file and nothing after it, and not the row; packed alike, the files stay
the same; packed otherwise, the reader refuses the square by its hash.

## The upload that is still on its way: what remains

- It can still land after another run's `ready`, even after the activation. Nothing in this step can prevent that without
  conditional writes. With the same code and the same source the bytes are the same: no harm.
- With other code or another source, a square or a region, postal or city part is refused by the reader
  (`catalogue_missing`), so wrong places are never shown, but that part cannot be read until another release is in use:
  a release in use is not imported anew.
- **The builder's sentence "the reader refuses it by its hash" does not hold for `index.json.gz`.** The reader has no hash for the
  index; it only checks version, release and country. A late old index would be believed: its counts would be shown, and every
  file it names with another hash refused. Low: it needs a lost lock during exactly that upload and different code or source.
  For TLFCS08 or later: the row holds the hash (`countries.<c>.index`), the reader could compare it. Read in the code, not tested.
- For TLFCS13: `cleanReleases` has the same gap, wider: `removeRelease` goes on through all its lots after a lost lock,
  and could remove files of a release that is being imported anew. Low: only for a release already marked as cleaned. Not my file.

## Checked, no change needed

- Crashes: the entry leaves the row before the first file and returns after the index; `ready` comes only after length and hash
  of every file the indexes name, in all open countries. An upload under way is waited for before the lock is given back.
- The row: only on the connection of the lock. In the installed driver (postgres 4.2.0) a reserved connection is never opened
  again, so a run without its lock cannot write it. The silent network: at most 15 s without an answer.
- The release in use: refused by `finder_catalogue_put` before any file is looked at.
- Errors: what goes wrong on the lock's connection names only a code. The driver's error of the first connect can name host or
  user, never the password; `places-import.mjs` prints only its code.
- Tests: a database of their own, made from the test settings, dropped at the end; none was left over. Never `erp_dev`.

## Run after the changes

- `pnpm test` on lock, import, import-crash, clean and command: 5 files, 136 tests passed. Lock and import three times more: 41 passed each time.
- Biome on the seven files: no fixes. `--only typecheck`: exit 0 (does not cover `tools/`). `--only check`: exit 0.
- `--only lint`: **exit 1**, not from this step's files, which pass Biome. `tools/finder/.rv-net.mjs`, an untracked file on no
  list of this step (probably another reviewer's scratch file), is still there and was named by the review of TLFCS11 as the cause.
  Lint must run again before the commit.
- Full verify not run, as instructed. The shared run was before these changes.
- Not proven: a real bucket, a hosted database, real kills (TLFCS17).

No frozen contract file changed. No file was copied from elsewhere.
