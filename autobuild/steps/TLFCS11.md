# TLFCS11 · The import, with crashes

## Outcome

`tools/finder/places-import.mjs --release <r>` turns a release into files in the store and a row in state `ready`. Killed at any point and started again, it finishes with the same files; it never touches the release in use, and half a release can never be made active.

## Read

- autobuild/SPEC.md Q39.202, Q39.205, KPIs; docs/design/part-39.md section 4.4, "Catalogue"
- tools/finder/{release,squares}.mjs; packages/db/migrations/platform/3900_finder_catalogues.sql (its comments say what `put` and `clean` answer)
- tools/fx/load.ts (arguments, environment, `connect` as migrator, exit codes); tools/backup/s3.mjs (an S3 driver of a tool: errors without key, host or credential); packages/server/src/adapters/object-store.ts lines 218 to 245 (which variables name the bucket) and `stat`
- tools/fx/test/load.test.ts first 70 lines; packages/db/test/finder-catalogue.ts

## What to build

1. `tools/finder/store.mjs`: `openFinderStore(env)` → `{ kind, head(key), put(key, bytes, sha256), removeRelease(release) }`. With `FILES_S3_BUCKET`: S3, region and keys as the app reads them, checksum SHA-256 on every put. Else the folder `FILES_DIR` or `.tmp/objects` (temporary
   file, then rename; no `.json` beside it), refused when `NODE_ENV` or `APP_ENV` is `production`. Only keys the functions of `format.ts` build are taken; `removeRelease` lists and deletes under `p/finder/places/<release>/` alone, after the release name was checked.
2. `tools/finder/places-import.mjs`: `runImport(options)` and the command
   `pnpm finder:import --release <r | latest> [--countries SE,…] [--source <folder>] [--dry-run] [--report <file>] [--target <local set>]` and `pnpm finder:import --clean [--dry-run]`. Countries: the eight open ones by default; another one is refused.
   - Order: database row to `importing`; per country the squares, then the city parts, then `index.json.gz`; after all countries the row to `ready` with `places`, `countries` (`[{ country, places, withSite, withPhone, files, packedBytes }]` keyed by country) and `measured` (the reports of what was dropped).
   - Before each `put`, `head`: right length and hash → skipped and counted. A release that is `active`, or `old` with its files, is refused before anything is written (`CATALOGUE_LOCKED`). It never activates.
   - `--clean`: for each release that `finder_catalogue_clean` answers true for, in this order: mark, then remove the files. A crash between the two is finished by the next run.
   - The report, printed and optionally written: per country rows, kept, dropped by reason, unknown datasets by name, categories not mapped. An unknown dataset or a country with none kept is a line that begins `ATTENTION:`; the first does not stop the import, the second does (exit 1).
   - Exit 0 done, 1 refused or failed, 2 usage. A source or bucket on the network, and a database that is not a local one, are used only when the variables name them; nothing asks a question.
3. Crash points: `runImport` takes `onPoint(name)`, called at each of at least 20 named points (after the row, in the middle of a file, before and after a put, between countries, before and after the index, before `ready`, in `--clean` between mark and removal). In the test a point "kills": from then on every call of the store and the database fails, so that no clean-up code can help, and a file half written stays half written.
4. `package.json`: `"finder:import": "tsx tools/finder/places-import.mjs"`.

## Owns

- tools/finder/{store,places-import}.mjs, tools/finder/test/{store,import,import-crash}.test.ts
- Shared: package.json, the one script line (TLFCS01 is finished with this file by then)

## Rules of this track

- What wins: design section 9 (quoted here), then `autobuild/SPEC.md`, then this brief. If the code differs from what this
  brief says about it, do the closest correct thing and write it under `Deviations:`.
- Tests use stand-ins only. Never run: the import against a real bucket or a hosted database, a hosted migration, a call to
  Norway's register. Such a command goes to docs/HUMAN_TODO.md. No key is printed or committed.
- `pnpm check` refuses the words company, companies, contact and deal in code and strings of `packages/*/src` (JSON files
  are not read): write `business`, `legal_person`, `approach`.
- The database `erp_test` is shared by every test file. A test that leaves a row in `platform.finder_catalogues` or
  `platform.finder_changes` holds the lock of `packages/db/test/finder-catalogue.ts` (made in TLFCS05) while it runs, or
  works in a transaction that is rolled back.
- Decisions: lines `- <step id>: ...` at the end of docs/DECISIONS.md under the heading `## Final build, track TLFC` (add the
  heading at the end of the file if it is missing). No other line of that file changes.
- No screen, no browser test, no new package beyond what this brief names, no limit raised, no test loosened. Use code of
  the repository before writing your own (builder rules 14 and 15); the report says what was reused.

## Interfaces

- Consumes TLFCS05 (`put`, `clean`, `holdFinderCatalogue`), TLFCS10 (`openRelease`, `latestRelease`). TLFCS14 calls the command in the workflow; TLFCS15 kills it with real signals.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then
`pnpm test tools/finder`,
`pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing
edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS11 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS11.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS11.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- after a crash at each point and a second run, all files and hashes equal those of a run without a crash; at every moment in between the release is `importing` or absent, and activating it answers `CATALOGUE_NOT_READY`
- a second run after a crash uploads nothing that was there with the right hash, and replaces a file that was cut short
- the release in use, its files and its row are byte for byte the same before and after every case, `--clean` included; `--clean` keeps the one before it
- the files the import writes are read back through `createCatalogueReader` on the same folder: counts equal the report
- the S3 side is tested with a recording client: keys, checksum, paging of the removal, an error that shows no bucket, key or credential
- `--dry-run` writes nothing anywhere; usage errors exit 2; the crash file runs under 40 seconds, each case under 5
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Look for a moment at which a crash leaves a release `ready` with a file missing or old, for a way `--clean` or a repeated import removes or changes the release in use or the one before it, and for a credential or address in an error.
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS15
(this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- The workflow and the owner's lines (TLFCS14), activating (TLFCS13), a run against a real bucket (never here).
