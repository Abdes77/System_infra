# TLFCS12 · The import, with crashes

## Outcome

`runImport` turns a release into files in the store and a row in state `ready`. Killed at any point and started again it finishes with the same files; two of them never work at once; a release is `ready` only when every open country is complete, and the release in use is never touched.

## Read

- The format is `format.ts` (TLFCS03a), squares are `tools/finder/squares.mjs` (TLFCS03b), `indexBuilder` and `packCountry` are in `tools/finder/country-index.mjs` (TLFCS03c); where this brief says only TLFCS03, it means these three
- autobuild/SPEC.md Q39.202, Q39.205, KPIs; docs/design/part-39.md section 4.4, "Catalogue"
- tools/finder/{release,squares,store}.mjs, tools/finder/invented/README.md; packages/db/migrations/platform/3900_finder_catalogues.sql (its comments say what `put` answers)
- packages/db/src/migrate.ts lines 85 to 115 (`connect`, `withAdvisoryLock`: it waits, here one must not wait); tools/perf/test/resplit.test.ts lines 1 to 60 (a database of the test's own)

## Contract

`tools/finder/lock.mjs`: `withFinderLock(sql, fn)`: `pg_try_advisory_lock` of one fixed name on a connection of its own from `connect` (one session, a direct address). Taken by somebody: `FinderBusyError`, nothing done. It hands `fn` that same connection. When the connection is lost, every later statement
on it fails, and the import stops.

`tools/finder/import.mjs`: `runImport({ release, source, countries, openCountries, store, sql, workDir, onPoint? })` → `{ state, report }`. `openCountries` is a parameter (default the eight of the spec, exported as `OPEN_COUNTRIES`), so that tests can use the five invented ones; `countries` must be among them. The whole run holds the lock:

1. The row to `importing` (`put`). A release that is `active`, or `old` with its files, is refused here with `CATALOGUE_LOCKED`, before anything is written.
2. Per country: first its entry is taken out of the row's `countries`; then what `files(country)` of TLFCS10 gives, in its order: squares, region parts, postal parts, city parts, `index.json.gz` last. Before each `put` a `head`: right length and hash → skipped and counted. Then the entry goes into the row:
   `{ places, withSite, withPhone, files, packedBytes, index: <sha256 of index.json.gz> }`, keyed by country, with the release's report of that country in `measured`.
3. **`ready` only when all open countries are complete:** each has its entry, its `index.json.gz` in the store has the entry's hash, and every file the index names (squares, region, postal and city parts) passes `head` with length and hash. The last `put` runs on the connection that holds the lock, so a run that lost its lock cannot set it.
   If a country is missing, the row stays `importing` and the answer says which. So runs for some countries add up, and half a release can never be activated.
4. It never activates. An index that would pass 4 MiB, a country with no place kept (`finish` gives an index with 0 places without complaint: refuse it here), a missing column: an error, the row stays `importing`.

5. **Memory:** one file is held at a time; nothing is collected over a country but keys, lengths and hashes. So the bound of TLFCS10 holds for the import too: 6 GB resident for the US, DuckDB included, with `--max-old-space-size=3072` and a `memoryLimit` of 2 GB, which `runImport` passes on. Before `ready` the `head` calls for some 25,000 files run at most 16 at once.

**Crash points:** `onPoint(name)` is called at 20 named points or more (`IMPORT_POINTS`, exported): after the row, in the middle of a file, before and after a put, between countries, before and after the index, before and after an entry, before `ready`. In the test a point "kills": from then on every call of the store and the database fails and the lock's
connection is closed, so that no clean-up code can help, and a file half written stays half written.

**The tests' database is their own** (`tools/finder/test/database.ts`, `ownDatabase()`: `createFromScratchTemplate`, else migrated, dropped at the end; one per test file, made in `beforeAll` with 180 s). No test of this step takes a lock or leaves a row in `erp_test`. Rows come as JSON rows of about 600 invented places, through the interface of `openRelease`, not through DuckDB, except in one case.

## Owns

- tools/finder/{lock,import}.mjs, tools/finder/test/{import,import-crash,lock}.test.ts, tools/finder/test/database.ts

## Rules of this track

- What wins: design section 9 (quoted here), then `autobuild/SPEC.md`, then this brief. If the code differs from what this
  brief says about it, do the closest correct thing and write it under `Deviations:`.
- Tests use stand-ins only. Never run: the import against a real bucket or a hosted database, a hosted migration, a call to
  Norway's register. Such a command goes to docs/HUMAN_TODO.md. No key is printed or committed.
- `pnpm check` refuses the words company, companies, contact and deal in code and strings of `packages/*/src` (JSON files
  are not read): write `business`, `legal_person`, `approach`.
- The database `erp_test` is shared by every test file. A test that commits a row in `platform.finder_catalogues` or
  `platform.finder_changes` there holds the lock of `packages/db/test/finder-catalogue.ts` (made in TLFCS05) for that one case,
  at most 1 second; better is a transaction that is rolled back. Tests of the import use a database of their own.
- Test limits are vitest's own: 5 s a case, 10 s a hook. Everything runs two to three times slower in a full verify, so plan for
  at most 2 s; only the creation of a database may set its hook's timeout (180 s, as `tools/perf/test/resplit.test.ts` does).
- Decisions: lines `- <step id>: ...` at the end of the section `## Final build, track TLFC` of docs/DECISIONS.md. The section is
  there and holds what was settled while planning: read it, do not repeat it. No other line of that file changes.
- No screen, no browser test, no new package beyond what this brief names, no limit raised, no test loosened. Use code of
  the repository before writing your own (builder rules 14 and 15); the report says what was reused.

## Interfaces

- Consumes TLFCS05 (`put`), TLFCS10 (`openRelease`), TLFCS11 (`openFinderStore`), TLFCS08 (`createCatalogueReader`, in one test). Provides `withFinderLock`, `runImport`, `IMPORT_POINTS`, `OPEN_COUNTRIES`, `ownDatabase` to TLFCS13 and TLFCS17.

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
nohup setsid bash .tmp/tlfc/verify.sh TLFCS12 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS12.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS12.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- after a crash at each point and a second run, all files and hashes equal those of a run without a crash; in between the release is `importing` or absent, and activating it answers `CATALOGUE_NOT_READY`; each case takes at most 2 s alone
- the second run uploads nothing that was there with the right hash, and replaces a file that was cut short
- import beside import: the second ends with `FinderBusyError` and has written nothing; a run whose lock connection is cut in the middle stops and never sets `ready`, also when another run has begun since
- memory: an import of 300,000 generated places from an iterable, not from a list, ends in a child with `--max-old-space-size=128` and a store that forgets the bytes; the case has its own limit (60 s) and takes under 30 s alone
- two of five countries: `importing`, not activatable; then the other three: `ready`, with all five entries; a file of each kind (square, region, postal, city part) removed by hand before the end: not `ready`, and named
- the release in use, its files and its row are the same before and after every case
- the files are read back through `createCatalogueReader` on the same folder: counts equal the report
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Look for a moment at which a crash, a lost connection or a second run leaves a release `ready` with a file missing or old, or changes the release in use.
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS17
(this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- The command, `--if-new`, `--clean` (TLFCS13); real kills (TLFCS17); a run against a real bucket (never here).
