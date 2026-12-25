# TLFCS08 · Reading the catalogue: the index, places by name, and counting

## Outcome

The app can say how many businesses a search has, from the index of the country and its parts, without reading a square, and finds a city by its name however it is spelled.
A missing file or release is an error with a name, never a wrong answer.

## Read

- The format is `format.ts` (TLFCS03a), squares are `tools/finder/squares.mjs` (TLFCS03b), `indexBuilder` and `packCountry` are in `tools/finder/country-index.mjs` (TLFCS03c); where this brief says only TLFCS03, it means these three
- packages/server/src/finder/catalogue/format.ts (types of design 9.2 and the files), categories.ts; tools/finder/invented/README.md
- autobuild/SPEC.md Q39.206, Q39.207; packages/server/src/adapters/object-store.ts, `readShared`; packages/server/src/design.ts (a platform value read through `platformApi()`)

## Contract

`packages/server/src/finder/catalogue/`: `files.ts`, `area.ts`, `reader.ts`, `index.ts` (what others import). The interface, word for word from 9.2, stands in `format.ts`:

```ts
export interface CatalogueReader {
  release(): Promise<string | null>;
  /** Without reading the files: from the index of the country. */
  count(search: { categories: string[]; places: FinderPlace[] }): Promise<number>;
  /** At most 500 places a page, always in the same order for one release and salt. */
  page(search: { categories: string[]; places: FinderPlace[] }, salt: string, cursor: string | null):
    Promise<{ places: CataloguePlace[]; next: string | null }>;
}
```

- `createCatalogueReader({ store?, activeRelease? })` and `catalogueReader()` (one per process; store `objectStore()`, release `platformApi().finder_catalogue_active()`, asked anew by every call, so that a swap counts at once).
  `page` comes in TLFCS09: here the module offers `CatalogueCounter = Omit<CatalogueReader, 'page'>` and the pieces `page` needs; nothing pretends to be finished.
- `class CatalogueError extends Error { code: 'catalogue_missing' | 'search_invalid' | 'cursor_invalid' }`. `catalogue_missing`: no active release, no store, a file that is not there, whose hash or length differs from the index, that does not unpack or is not version 1
  of that release and country. A failure of the store itself passes through as it is. A country
  whose index is not there is `catalogue_missing` too: the plan check refuses countries that are not open, so nobody asks for one in earnest.
- `files.ts`: `gunzip` with `maxOutputLength` 4 MiB; the last 8 files stay in memory per process, least used first out, together at most 32 MiB unpacked; two callers of one file share one read; a failed read is not kept.
  The key begins with the release, so a swap never mixes two releases. What is kept holds public data of no tenant, and no search, salt or tenant id.
- `area.ts`, for one `FinderPlace`: country alone; region; city; `postalPrefix`; `radiusKm` 1 to 100 around the middle of the city, only with a city. Names are compared folded (`foldText`). **Two cities of one name: the one with more places**, or the one in the
  region when it is given. Unknown region or city: nothing, not an error. More than 100 places or 400 categories, a radius without a city or outside 1 to 100, a country not two capitals: `search_invalid`.
- Categories: with everything beneath them (`withChildren`); an empty list means every category; a place counts by its category and its other categories.
- **Which files an area needs.** A list's part is found by its range with `compareText`; beside the index only the parts named here are read:
  country: `index.json.gz`; region: and its region part; city: and its city part (`IndexCity.region` is in it, so a named region needs no other); **postal prefix without a city, which design 9.1 allows** (each member may be null alone; only the radius needs a city): and the postal parts whose range holds the
  prefix, usually one, with a region its region part too; city with a postal prefix: the city part alone (`IndexCity.postal`); radius: the city part of its middle, and **the squares by their keys in `index.json.gz`**: a key gives the tile, and the squares are those whose tile touches the circle (nearest point of the tile, great circle; the outermost
  rows of tiles reach the poles). City parts are never all read for a radius in a country with more than 4 of them (the US have about 16, and only 8 files stay in memory).
- Codes are compared by `foldPostal`: a place matches when its folded code begins with the folded prefix. For the index the prefix is cut to 3 characters; a shorter one takes every entry that begins with it. The squares of an area with region and prefix are those that both entries name.
- `count` is never lower than the number of places `page` will give. **Exact only for a country, region or city with an empty category list, or
  with one category that has no children**; otherwise an upper limit, because a place counts once for each of its categories. A postal prefix of at most 3 characters without a region is as exact as a region; a longer one
  counts its first 3; with a region or city the smaller of the two sums. A radius: the places of the squares that touch the circle, and never more than the country has of these categories; in a country with at most 4 city parts also the sum over the entries whose box touches the circle, `fold ''` (places without a city) included, and the smaller of the two counts.
  So for the US a radius with a category is only a rough upper limit; the doc comment says so. Never above the total of the area, nor of the country. Areas that overlap are counted once where the index allows it (a city in a chosen region, the same city twice). Write this into the doc comment.
- `describePlace(place)` → `{ known: boolean; sameName: number; places: number }` beside the interface: the plan check of TLFP warns when `sameName` is over 1.

## Owns

- packages/server/src/finder/catalogue/{files,area,reader,index}.ts, packages/server/test/finder/catalogue/{files,area,count}.test.ts, packages/server/test/finder/catalogue/support.ts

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

- Consumes `readShared` (TLFCS07), `finder_catalogue_active` (TLFCS05), `writeInventedCatalogue` (TLFCS04). Tests hand in the release; one case reads it from the database under `holdFinderCatalogue`.
- Provides to TLFCS09: `readFile`, `areaOf(place)` with the squares, the files it read and an exact test for one place, `CatalogueError`.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then
`pnpm test packages/server/test/finder`,
`pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing
edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS08 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS08.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS08.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- on the invented catalogue, `count` equals a plain loop over all places wherever it is said to be exact, and is never lower elsewhere (300 seeded searches on 2,000 places, seed printed: among them parents with children, a place with two children of one parent, radius and postal searches that meet places without a city)
- codes: `111 22` and `11122`, `E1` finds `E1 6AN` and `E16 4AA`, `E1 6` only the first; a prefix of 1 and of 5 characters; with a region
- names: `Malmö`, `MALMO`, `malmö ` are one city; the two US cities of one name give the larger, with the region the other; `describePlace` says 2
- `count` reads no square, and exactly the files named above for each kind of area (the store in the test records the keys): on the invented catalogue, and on an index made by hand with 16 city parts, 2 postal parts and 1 region part, where a postal prefix and a radius read at most 3 files
- the circle: tiles inside, cut, touched at a corner and just missed; the squares found hold every place a plain loop finds within the radius (200 seeded middles, radii 1 to 100 km)
- each cause of `catalogue_missing` has a case; none answers 0; a file that unpacks to 5 MiB is refused without being held
- memory: a ninth file drops the least used, the sum stays under 32 MiB, 20 callers at once cause one read, a failure is asked again
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Look for a search whose count is lower than the truth, for a wrong or empty answer where an error belongs, and for anything about a tenant that stays in memory.
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS17
(this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- `page` (TLFCS09); the checks of a plan (TLFK, TLFP).
