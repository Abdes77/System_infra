# TLFCS10 · Reading a release with DuckDB

## Outcome

A release, in a folder or in Overture's bucket, comes out one country and one square at a time as catalogue places in a fixed order, with a report of what was left out and why.

## Read

- The format is `format.ts` (TLFCS03a), squares are `tools/finder/squares.mjs` (TLFCS03b), `indexBuilder` and `packCountry` are in `tools/finder/country-index.mjs` (TLFCS03c); where this brief says only TLFCS03, it means these three
- autobuild/SPEC.md Q39.202; docs/research/finder-places.md "Schema as found" and "Source"
- tools/finder/{measure,place,squares,categories}.mjs, tools/finder/datasets.json, tools/finder/invented/rows.mjs, the report autobuild/reports/TLFCS01.md

## Facts

- `@duckdb/node-api` 2.0.1-r.1 has `parquet` and `json` built in. `httpfs` is fetched from `extensions.duckdb.org` at run time, only for a source on the network; the tests use folders and must pass without any network (`set autoinstall_known_extensions = false`).
- Use `https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/…` addresses, never `s3://`: DuckDB would sign with the machine's placeholder AWS keys. The list of files comes from the bucket's own list request (XML, at most 1,000 keys).
- A tool may use the global `fetch`; the check `egress-only` reads server code only.

## What to build

`tools/finder/release.mjs`, run under `tsx`:

- `openRelease({ release, source?, countries, workDir, memoryLimit = '2GB' })`: `release` is the name that goes into the keys, `source` a folder of Parquet files; without `source` the release is read from the bucket. **It reads one file after another**, for all wanted countries in one pass, each file in a statement of its own: one query over all 16 files gave no answer in 500 s, while a file took 11 to 20 s (TLFCS01's review). A file that has not answered after 10 minutes is
  interrupted and tried again, three times in all; then the run ends with an error that names the file. It copies the needed columns of rows with a wanted country and a confidence of at
  least 0.6 into a table in a database file in `workDir`.
- `tiles(country)` → counts for `cutSquares`, over rows that **`toPlace` keeps**: the rule lives in `place.mjs` alone. So the rows go through `toPlace` once, and the kept places are stored, before anything is counted.
  The tile of a kept place is worked out by `tileOf` **in the program** and stored with it, never by a formula in SQL: another sine can put a place on a tile's edge into the next square, and `packSquare` then throws.
- The position comes from the column `geometry`, not from `bbox`, which is rounded to about the fifth decimal: `geometry::VARCHAR` gives `POINT (lng lat)` without the extension `spatial`, which is not loaded.
- `squares(country, cut)` → an async iterable of `{ square, places }` by square name and `id`, one square in memory at a time. An `id` that comes twice in a release is taken once (the higher confidence, then the smaller JSON text) and counted.
- `files(country)` → an async iterable of `{ key, bytes, sha256 }`: cuts, packs and indexes the country as squares.mjs describes at its top, keeping only `squareEntry(part)` of each part; squares first, then region, postal and city parts, `index.json.gz` last. The import (TLFCS12) stores what comes; so the memory of an import is proven here.
- `report(country)` → `{ rows, kept, dropped: { country, closed, confidence, dataset, name, position, twice }, unknownDatasets: { name: count }, unmapped: { value: count } (the 50 most frequent), withSite, withPhone }`. Rows that SQL drops are counted by SQL **in the order of `toPlace`**: closed
  before confidence, so that a row with both faults is `closed` in both; the sums are of all rows of that country.
- `latestRelease()` → the newest release name in the bucket (list with a delimiter), and `parseReleaseList(xml)`, tested with a stored answer in `tools/finder/fixtures/`.
- A column that is missing in the release: `operating_status`, `emails` are optional; any other is an error that names it, before a file is written. The old field `categories` is not read.
- `close()` removes the database file, also after an error.

**The bound is of the whole process, DuckDB included.** The US keep 16.7 million places in about 10,000 squares, and the index builder alone came to 1.59 GB of a heap of 2 GB. The import runs with `--max-old-space-size=3072` and `memoryLimit` 2 GB: together at most **6 GB resident with the US, and 12 GB in `workDir`** for a whole
release of eight countries (a GitHub runner has 14 GB of disk for certain). So nothing is sorted or grouped over the whole country in the program, and in DuckDB only what it can put on disk; if a sort of all places is too slow or too large, read them by groups of zoom 8 tiles.

`tools/finder/probe.mjs --release <r> [--countries US]` proves it on the real, public release, which this machine reaches: it reads, packs and **throws the files away** (no store, no database of ours; it is not an import). It prints and writes with `--out`: squares, files, parts of each list, the largest file unpacked, bytes packed,
peak resident memory, largest size of `workDir`, seconds. Run it once in the background for all eight countries, at most 150 minutes; if time runs out, at least US and SE. The figures go to docs/research/finder-places.md under a new heading `## Packed`, with release, day and command, beside the estimate of `## Per country`; what was not run is said.
A bound that is missed is repaired here, not written down.

## Owns

- docs/research/finder-places.md: the heading `## Packed` only
- tools/finder/release.mjs, tools/finder/probe.mjs, tools/finder/fixtures/release-list.xml, tools/finder/test/release.test.ts, tools/finder/test/parquet.ts (writes the invented rows as Parquet into a temporary folder, at most 2 files, by DuckDB's `copy`)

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

- Consumes `toPlace` (TLFCS04), `cutSquares`, `tileOf` (TLFCS03), `datasets.json` (TLFCS01). Consumes `indexBuilder`, `packSquare`, `squareEntry` (TLFCS03). Provides the functions above to TLFCS12 and `latestRelease` to TLFCS13.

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
nohup setsid bash .tmp/tlfc/verify.sh TLFCS10 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS10.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS10.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- the invented release written as Parquet comes out as exactly the places `inventedRows` marks as kept, in order, and packs to the same bytes as `writeInventedCatalogue`
- `report` equals the invented `expected`, for every reason, and the reasons and kept sum up to the rows
- a new dataset name is dropped, counted and named; a missing `confidence` column is an error, a missing `operating_status` is not
- positions: a row whose `geometry` and `bbox` differ in the sixth decimal is kept at `geometry`; a place on a tile edge packs; a file that hangs is given up after its time (an injected clock) and tried again
- a test runs with the network functions replaced by ones that fail, and with the files given in another order: same result
- **memory:** 300,000 generated rows of one country (made by SQL in DuckDB) go through `files(country)` to the end in a child process started with `--max-old-space-size=128`; the same rows held in one list would not fit, and the test shows that once. This case alone may set its own limit (60 s) and takes under 30 s alone; `memoryLimit` is 256 MB there
- the probe ran on the real release: at most 6 GB resident and 12 GB in `workDir`, every file at most 4 MiB unpacked, and `## Packed` holds the figures
- the database file is gone after success and after an error; the other tests of this step use at most 2,000 rows
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Look for SQL built from text of the release or the command line without quoting, for a country that would be held whole in memory (US: about ten million rows), for a row that is dropped and not counted, and for an order that depends on DuckDB's threads.
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS17
(this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- Writing files to a store, the database row, the command line (TLFCS11 to TLFCS13).
