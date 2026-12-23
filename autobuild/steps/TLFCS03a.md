# TLFCS03a · The file format of the catalogue

## Outcome

The format of the catalogue's files, their keys and the folding of names are fixed in one place that the import writes and the app reads. Every later step builds on these types.

## Read

- **A draft of this step is already in the working tree** (its note: `/home/user/tlfc-prep/S03/.tmp/draft-note.md`, written for the whole of TLFCS03, now 03a, 03b and 03c). The postal parts and `foldPostal` are missing in it. Check it against this brief, which is newer, complete it, and run everything yourself; nothing in the note counts as proven.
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

A file is at most 4 MiB unpacked. What grows with regions, postal codes or cities times squares does not fit beside the squares of a large country (the US keep 16.7 million places, about 10,000 squares). So the index is `index.json.gz`, which grows with the squares alone, plus numbered parts: `regions-1.json.gz`, … , `postal-1.json.gz`, … and `index-1.json.gz`, … for the cities (settled, docs/DECISIONS.md). In the same `format.ts`:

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
  regionParts: IndexPart[]; postalParts: IndexPart[]; cityParts: IndexPart[];
}
/** One numbered file of a list: the folds in it, both ends included; ranges of a list never overlap. Bytes and hash of the packed file. */
export interface IndexPart { from: string; to: string; bytes: number; sha256: string }
export interface RegionPart { v: 1; release: string; country: string; part: number; regions: IndexRegion[] } // by fold; '' = no region
/** The places whose code begins with `fold`: the first 3 characters of `foldPostal`. No entry for places without a code. */
export interface IndexPostal { fold: string; places: number; counts: Counts; squares: number[] }
export interface PostalPart { v: 1; release: string; country: string; part: number; postal: IndexPostal[] } // by fold
export interface IndexCity {
  name: string; fold: string; region: string; // region folded, '' when none; fold '' = places without a city
  lat: number; lng: number;                  // the middle: median of its places
  box: [number, number, number, number];     // min lat, min lng, max lat, max lng
  places: number; counts: Counts; postal: [string, number][]; // first 3 characters of `foldPostal`
  squares: number[];                         // positions in IndexFile.squares
}
export interface CityPart { v: 1; release: string; country: string; part: number; cities: IndexCity[] }
```

Also there: constants `MAX_SQUARE_PLACES` 5,000, `MIN_ZOOM` 8, `MAX_ZOOM` 14, `MAX_FILE_BYTES` 4 MiB; `squareFileKey(release, country, square)`, `indexFileKey(release, country)`,
`regionPartKey`, `postalPartKey` and `cityPartKey(release, country, part)`, which throw unless the release matches `^20\d\d-\d\d-\d\d\.\d{1,3}$`, the country two capitals and the square the form below; `foldText(text)`: NFKC, lower case, marks of letters removed except that `ø æ å ä ö` become `o ae a a o`, runs of space and punctuation one space, trimmed; `foldPostal(code)`: `foldText`, and when only digits and spaces are left, the spaces removed
(`111 22` and `11122` are one code; `E1 6AN` stays `e1 6an`, because without the space it could not be told from `E16 …`); `compareText`, the order of every list.

What the draft still needs: `foldPostal`, `IndexPostal`, `PostalPart`, `postalPartKey` (`partKey(…, 'postal', part)`), and `IndexFile.postalParts` between the other two lists.

## Owns

- packages/server/src/finder/catalogue/format.ts, packages/server/test/finder/catalogue/format.test.ts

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

- `format.ts` is read by TLFCS03b, TLFCS03c, TLFCS04 and TLFCS08 to TLFCS14.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then `pnpm test packages/server/test/finder`, `pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS03a > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS03a.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS03a.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that test.

## Done when

- the exported types equal the contract above member for member; the constants have the values above
- `foldPostal`: `111 22`, `11122`, `E1 6AN`, `E16 4AA`, `M5V 2T6`, `94105-1234`, an empty one
- `foldText` is tested with Swedish, Norwegian, Finnish and French names; `compareText` orders by code point
- the key functions refuse `..`, a slash, lower-case countries, a wrong release, a part that is not a whole number from 1
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Look for a key that escapes `p/finder/places/`, a name that folds differently in Node versions or locales, and a type that differs from design 9.2.
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS17 (this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- Cutting and packing squares (TLFCS03b), the index of a country (TLFCS03c).
