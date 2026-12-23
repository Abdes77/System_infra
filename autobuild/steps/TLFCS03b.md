# TLFCS03b · Squares and their bytes

## Outcome

Pure functions cut a country into squares and pack each square into a file: same places, same bytes.

## Read

- **A draft of this step is already in the working tree** (its note: `/home/user/tlfc-prep/S03/.tmp/draft-note.md`, written for the whole of TLFCS03, now 03a, 03b and 03c). Its test file may still be long: shorten where two tests prove the same. Check it against this brief, which is newer, complete it, and run everything yourself; nothing in the note counts as proven.
- autobuild/SPEC.md Q39.203; packages/server/src/finder/catalogue/format.ts (TLFCS03a: types, keys, constants, `compareText`)

## Contract

- A square is named `<z>-<x>-<y>`. Start at zoom 8; one that holds more than 5,000 places is cut in four, down to zoom 14; then it is cut by `id` order into parts of 5,000, named `<z>-<x>-<y>-1`, `-2`, …. A square whose file would unpack to more than 4 MiB is cut into such parts too, at any zoom.
- `tools/finder/squares.mjs` (run under `tsx`, imports `format.ts`): `tileOf(lat, lng, zoom)` (Web Mercator; latitudes beyond 85.0511 are clamped); `cutSquares(counts)` where `counts` is an iterable of `{ x, y, places }` at zoom 14 → the list of squares; `squareOf(squares)(lat, lng)`; `packSquare(name, places)` → one or more `{ square, bytes, sha256, places }`; `squareEntry(packed)` → the square's `IndexSquare`.
- What TLFCS03c shares with this file (`pack`, `fitting`, the rounding of coordinates) is exported from here, not copied.
- Same bytes: JSON members in the order of the types; coordinates rounded to 6 decimals; `gzipSync` level 9 with the header's time 0 and its "system" byte (position 9) set to 255; ties always broken by `id` or key; no locale-dependent sorting (compare code points).

## Owns

- tools/finder/squares.mjs, tools/finder/test/squares.test.ts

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

- `squares.mjs` is used by TLFCS03c, TLFCS04, TLFCS10, TLFCS12.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then `pnpm test tools/finder packages/server/test/finder`, `pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS03b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS03b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS03b.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that test.

## Done when

- packing the same 12,000 seeded places twice, and once in shuffled order, gives the same names, bytes and hashes
- property cases (own seeded generator, seed printed): every place is in exactly one square, the square's tile contains it, no square has more than 5,000 places, and no square could have been left uncut
- 12,000 places on one spot give zoom 14 parts `-1`, `-2`, `-3` in `id` order; long names force the cut by size; the poles and longitude 180 work
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Look for an input for which two runs differ (sorting by locale, map order, floating point), and for a place on a tile edge that falls in no square or two.
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS17 (this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- The index of a country (TLFCS03c), DuckDB and the release (TLFCS10), writing to a store (TLFCS11).
