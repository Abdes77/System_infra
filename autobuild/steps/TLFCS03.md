# TLFCS03 · Squares, the file format, and packing

## Outcome

The format of the catalogue's files is fixed in one place that the import writes and the app reads, and a pure packer turns places into those files: same places, same bytes. Every later step builds on these types.

## Read

- docs/design/part-39.md section 9.2; autobuild/SPEC.md Q39.203, Q39.206, Q39.207
- packages/server/package.json (dependencies), `.dependency-cruiser.cjs` lines 163 to 185

## Contract

Design 9.2, word for word, into `packages/server/src/finder/catalogue/format.ts` (`FinderPlace` is 9.1's; TLFK writes its own copy later):

```ts
export interface CataloguePlace {
  /** Stable over releases. */
  id: string;
  name: string; category: string; otherCategories: string[];
  country: string; region: string | null; city: string | null; postalCode: string | null; street: string | null;
  lat: number; lng: number;
  site: string | null; phone: string | null;
  /** Thousandths. */
  confidence: number;
  source: 'overture';
}
export interface CatalogueReader {
  release(): Promise<string | null>;
  /** Without reading the files: from the index of the country. */
  count(search: { categories: string[]; places: FinderPlace[] }): Promise<number>;
  /** At most 500 places a page, always in the same order for one release and salt. */
  page(search: { categories: string[]; places: FinderPlace[] }, salt: string, cursor: string | null):
    Promise<{ places: CataloguePlace[]; next: string | null }>;
}
```
```ts
export interface FinderPlace {
  country: string; region: string | null; city: string | null; postalPrefix: string | null;
  /** Around the middle of the city. 1 to 100, only with a city. */
  radiusKm: number | null;
}
```
Design: "Files: `p/finder/places/<release>/<country>/<square>.json.gz` and `…/<country>/index.json.gz` (squares, counts per category, cities with their middle). A square is a web-map tile, zoom 8 to 14, cut until it holds at most 5,000 places."

A file is at most 4 MiB unpacked, and the cities of a large country do not fit in one such file. So the index is `index.json.gz` plus parts `index-1.json.gz`, `index-2.json.gz`, … for the cities (settled, docs/DECISIONS.md). In the same `format.ts`:

```ts
export interface SquareFile { v: 1; square: string; places: CataloguePlace[] }          // ordered by id
/** Flat pairs: position in IndexFile.categories, number of places. */
export type Counts = number[];
export interface IndexSquare { key: string; places: number; bytes: number; sha256: string } // of the packed file
export interface IndexRegion { name: string; fold: string; places: number; counts: Counts; squares: number[] }
export interface IndexFile {
  v: 1; release: string; country: string; places: number;
  categories: string[];                      // sorted; own and other categories of the places
  counts: Counts;                            // whole country
  squares: IndexSquare[];                    // sorted by key
  regions: IndexRegion[];                    // sorted by fold; fold '' = no region
  cityParts: { from: string; to: string; bytes: number; sha256: string }[]; // folded city names, inclusive
}
export interface IndexCity {
  name: string; fold: string; region: string; // region folded, '' when none; fold '' = places without a city
  lat: number; lng: number;                  // the middle: median of its places
  box: [number, number, number, number];     // min lat, min lng, max lat, max lng
  places: number; counts: Counts; postal: [string, number][]; // first 3 characters of the folded postal code
  squares: number[];                         // positions in IndexFile.squares
}
export interface CityPart { v: 1; release: string; country: string; part: number; cities: IndexCity[] }
```

Also there: constants `MAX_SQUARE_PLACES` 5,000, `MIN_ZOOM` 8, `MAX_ZOOM` 14, `MAX_FILE_BYTES` 4 MiB; `squareFileKey(release, country, square)`, `indexFileKey(release, country)`,
`cityPartKey(release, country, part)`, which throw unless the release matches `^20\d\d-\d\d-\d\d\.\d{1,3}$`, the country two capitals and the square the form below; `foldText(text)`: NFKC, lower case, marks of letters removed except that `ø æ å ä ö` become `o ae a a o`, runs of space and punctuation one space, trimmed.

## Squares and bytes

- A square is named `<z>-<x>-<y>`. Start at zoom 8; one that holds more than 5,000 places is cut in four, down to zoom 14; then it is cut by `id` order into parts of 5,000, named `<z>-<x>-<y>-1`, `-2`, …. A square whose file would unpack to more than 4 MiB is cut into such parts too, at any zoom.
- `tools/finder/squares.mjs` (run under `tsx`, imports `format.ts`): `tileOf(lat, lng, zoom)` (Web Mercator; latitudes beyond 85.0511 are clamped); `cutSquares(counts)` where `counts` is an iterable of `{ x, y, places }` at zoom 14 → the list of squares; `squareOf(squares)(lat, lng)`; `packSquare(name, places)` → one or
  more `{ square, bytes, sha256, places }`; `indexBuilder({ release, country })` with `add(place, squareName)` and `finish(packedSquares)` → the index files, a city part closed before
  4 MiB; **`finish` throws when `index.json.gz` itself would unpack to more than `MAX_FILE_BYTES`** (the reader would refuse it, so such a country must never become `ready`); `packCountry({ release, country, places })` → every file of a small country, index last.
- The country is never held whole: places come square by square, and the builder keeps only sums and coordinates (ten million places must fit in 2 GB).
- Same bytes: JSON members in the order of the types; coordinates rounded to 6 decimals; `gzipSync` level 9 with the header's time 0 and its "system" byte (position 9) set to 255; ties always broken by `id` or key; no locale-dependent sorting (compare code points).

## Owns

- packages/server/src/finder/catalogue/format.ts, packages/server/test/finder/catalogue/format.test.ts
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

- `format.ts` is read by TLFCS04 and TLFCS08 to TLFCS14; the functions of `squares.mjs` by TLFCS04, TLFCS10, TLFCS12.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then `pnpm test tools/finder packages/server/test/finder`, `pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS03 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS03.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS03.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that test.

## Done when

- packing the same 12,000 seeded places twice, and once in shuffled order, gives the same names, bytes and hashes
- property cases (own seeded generator, seed printed): every place is in exactly one square, the square's tile contains it, no square has more than 5,000 places, and no square could have been left uncut
- 12,000 places on one spot give zoom 14 parts `-1`, `-2`, `-3` in `id` order; long names force the cut by size; the poles and longitude 180 work
- the index equals sums made by hand on 30 places: counts per category, region and city, middle, box, postal prefixes, squares; a country with many invented city names gives two or more city parts, each under 4 MiB, whose ranges do not overlap; an index that would pass 4 MiB (made with long invented region names) throws
- `foldText` is tested with Swedish, Norwegian, Finnish and French names; the key functions refuse `..`, a slash, lower-case countries
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Look for an input for which two runs differ (sorting by locale, map order, floating point), for a place on a tile edge that falls in no square or two, and for memory that grows with the number of places.
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS17 (this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- DuckDB and the release (TLFCS10), writing to a store (TLFCS11), reading (TLFCS08).
