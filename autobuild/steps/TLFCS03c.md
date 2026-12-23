# TLFCS03c · The index of a country

## Outcome

A builder adds up one country, place by place, and writes its index files: `index.json.gz` and the numbered parts for regions, postal codes and cities. The country is never held whole.

## Read

- **A draft of this step is already in the working tree** (its note: `/home/user/tlfc-prep/S03/.tmp/draft-note.md`, written for the whole of TLFCS03, now 03a, 03b and 03c). The postal parts are missing in it. Check it against this brief, which is newer, complete it, and run everything yourself; nothing in the note counts as proven.
- packages/server/src/finder/catalogue/format.ts (TLFCS03a: types, keys, constants), tools/finder/squares.mjs (TLFCS03b); autobuild/SPEC.md Q39.203, Q39.207

## Contract

- `tools/finder/country-index.mjs` (run under `tsx`): `indexBuilder({ release, country })` with `add(place, squareName)` and `finish(packedSquares)` → the index files (region, postal and city parts, `index.json.gz` last), a part closed before 4 MiB; **`finish` throws when `index.json.gz` itself would unpack to more than `MAX_FILE_BYTES`** (the reader would refuse it, so such a country must never become `ready`); `packCountry({ release, country, places })` → every file of a small country, index last.
- The country is never held whole: places come square by square, and the builder keeps only sums and coordinates (20 million places fit in a heap of 2 GB, measured by the draft without DuckDB; the bound of the whole process is TLFCS10's).
- **What the draft still needs:** in `indexBuilder` a third map of `group(fold)` by the first 3 characters of `foldPostal(place.postalCode)`, filled in `add` like a region's (places, counts, squares, no spelling) and skipped without a code; `city.postal` takes its prefix from the same value; `finish` packs it with the existing `packParts(of, 'postal', postalPartKey, …)`, writes the ranges into the index and returns the files after the region parts. The bound test of the index adds its few bytes.
- Same bytes: JSON members in the order of the types; coordinates rounded to 6 decimals; `gzipSync` level 9 with the header's time 0 and its "system" byte (position 9) set to 255; ties always broken by `id` or key; no locale-dependent sorting (compare code points).

## Owns

- tools/finder/country-index.mjs, tools/finder/test/country-index.test.ts

## Rules of this track

- What wins: design section 9 (quoted here), then `autobuild/SPEC.md`, then this brief. If the code differs from what this brief says about it, do the closest correct thing and write it under `Deviations:`.
- Tests use stand-ins only. Never run: the import against a real bucket or a hosted database, a hosted migration, a call to Norway's register. Such a command goes to docs/HUMAN_TODO.md. No key is printed or committed.
- `pnpm check` refuses the words company, companies, contact and deal in code and strings of `packages/*/src` (JSON files are not read): write `business`, `legal_person`, `approach`.
- The database `erp_test` is shared by every test file. A test that commits a row in `platform.finder_catalogues` or `platform.finder_changes` there holds the lock of `packages/db/test/finder-catalogue.ts` (made in TLFCS05) for that one case,
  at most 1 second; better is a transaction that is rolled back. Tests of the import use a database of their own.
- Test limits are vitest's own: 5 s a case, 10 s a hook. Everything runs two to three times slower in a full verify, so plan for at most 2 s; only the creation of a database may set its hook's timeout (180 s, as `tools/perf/test/resplit.test.ts` does).
- Decisions: lines `- <step id>: ...` at the end of the section `## Final build, track TLFC` of docs/DECISIONS.md. The section is there and holds what was settled while planning: read it, do not repeat it. No other line of that file changes.
- No screen, no browser test, no new package beyond what this brief names, no limit raised, no test loosened. Use code of the repository before writing your own (builder rules 14 and 15); the report says what was reused.

## Interfaces

- Used by TLFCS04 (`packCountry`), TLFCS10 and TLFCS12 (`indexBuilder`); its files are read by TLFCS08.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then `pnpm test tools/finder packages/server/test/finder`, `pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS03c > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS03c.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS03c.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that test.

## Done when

- the index equals sums made by hand on 30 places: counts per category, region and city, middle, box, postal prefixes of a city and of the country, squares
- a country with many invented city names gives two or more city parts, each under 4 MiB, whose ranges do not overlap; region and postal lists that pass 4 MiB make a second part
- an index that would pass 4 MiB (made with long category names) throws; a country of 20 million places keeps its index under half of the limit (generated sums, under 2 s)
- the same 12,000 places in shuffled order give the same files
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Look for an input for which two runs differ (map order, spelling chosen by first seen, floating point), a sum that differs from a plain loop, and memory that grows with the number of places beyond its coordinates.
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS17 (this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- DuckDB and the release (TLFCS10), writing to a store (TLFCS11), reading (TLFCS08).
