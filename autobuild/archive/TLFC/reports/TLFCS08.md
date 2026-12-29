STATUS: DONE

# TLFCS08: reading the catalogue: the index, places by name, and counting

Verify: exit 0
1434 s, one full verify shared by TLFCS07 to TLFCS16 (board order 159) on git tree 577158519ce55ea74f7d519ea7aa32663a6814be, which holds the code of all ten; this step's files are unchanged since.

## Built

- `packages/server/src/finder/catalogue/files.ts` (reading, checking and keeping files, `CatalogueError`), `area.ts` (`areaOf`, the circle, the exact test of a place), `reader.ts` (`count`, `describePlace`, `release`), `index.ts`.
- Tests in `packages/server/test/finder/catalogue/`: `files.test.ts`, `area.test.ts`, `count.test.ts`, `support.ts`.
- `reader.ts` and `index.ts` also hold the lines of TLFCS09 (`page`). `page.ts` is not mine and was not changed.
- Eight lines for `docs/DECISIONS.md` are in `.tmp/decisions/TLFCS08.md`.

## Done when

`pnpm test packages/server/test/finder`: exit 0, `Test Files 7 passed (7)`, `Tests 222 passed (222)`. The cases named below are in it.

- **`count` against a plain loop.** `count.test.ts`, "300 searches (seed 39080)": on 2,000 places equal wherever it is said to be exact, never lower elsewhere. The case itself checks that parents with children, places with two children of one parent, and radius and postal searches that meet places without a city each came up at least 5 times.
- **Codes.** `area.test.ts`, "postal codes": `111 22` and `11122`; `E1` finds `E1 6AN` and `E16 4AA`, `E1 6` only the first; prefixes of 1 and 5 characters; with a region.
- **Names.** `area.test.ts`, "names": `Malmö`, `MALMO`, `malmö ` are one city; of the two Springfields the larger, with the region the other. `count.test.ts`, "describePlace": it says 2, and 1 with the region.
- **What is read.** `count.test.ts`, "what count reads", and `area.test.ts`, "what is read": the store records exactly the files the brief names for each kind of area, never a square. On the index made by hand (16 city parts, 2 postal, 1 region) a radius reads 2 files, a postal prefix 2, with a region 3.
- **The circle.** `area.test.ts`, "the circle": tiles inside, cut, touched at a corner, just missed; near a pole and over longitude 180. "200 middles, 1 to 100 km (seed 3908)": every place a plain loop finds lies in a tile that is found. Here the places and middles are random points on the globe, not those of the invented catalogue; the invented catalogue is covered by "names every square of its places".
- **`catalogue_missing`.** `files.test.ts`: 15 damaged or missing files, each with its case, for `count` and `describePlace`; besides, no release, no store, a country without an index, a part that is another file. None answers 0. A file that unpacks to 5 MiB is stopped by `maxOutputLength` (`ERR_BUFFER_TOO_LARGE`) and not held.
- **Memory.** `files.test.ts`, "memory": a ninth file drops the least used; nine files of 4 MiB stay at 32 MiB, which is the limit and not under it (8 files of the largest size); 20 callers cause one read; a failure is asked again.
- **The release from the database.** "is the active one of the database when none is given" passes, under `holdFinderCatalogue`, 58 ms.
- **Phases and full verify**: not run by me, as instructed; they run once for all steps. Biome on my 8 files: `No fixes applied`. `tsc` by hand on `files`, `area`, `count` and `page.test.ts` and what they import: no error in `finder/catalogue`.

## Places that name a city but no region

The orchestrator's rule was to take their entry when its middle lies within 25 km of the box of the chosen city. I took a changed form of it:

- The entry is taken when its **box** comes within 25 km of the city's box, and `holds`, so also `page`, tests **each place** by its own position. The index has one such entry per name for the whole country. With two cities of one name its middle can lie near neither, and then both would lose their places.
- Its squares are taken only where they come near the city. The cost: `count` adds the whole entry, so with two such cities it can be too high, never too low.
- Such places are a city of their own only when no city of the name with a region is near.
- Cases (`area.test.ts`, "places that name a city and no region"): beside the city with and without the region given; two cities of one name far apart; the size that decides which is meant; alone; 24.9 and 25.1 km, and over longitude 180; with a postal prefix; 300 searches (seed 3911) with one to three cities of one name, where the limit is never below the places held and every square is named. `count.test.ts`: such places are counted once when both cities are asked for.
- Six lines of this code were broken on purpose, one at a time, in my own draft tree: each was caught. That was before the change for speed below.

Known limit: a city whose box is far too wide, by one misplaced place or because it lies on both sides of longitude 180, also takes such places from farther away.

## The slow case

"300 searches (seed 39080)" had reached 5,018 ms on a busy machine; I measured 2,099 ms within a run of the folder. The cause was the plain loop of the test: it folded every name again for each search and copied a list for each place it added.

- Each name is now folded once. The searches, the seed and the comparisons are the same, and no limit was raised.
- The case alone (`-t "300 searches"`), three times: 327, 320 and 362 ms, with other agents working (load 7 to 8 on 4 cores). I had no idle machine to measure on.
- `area.ts` also folds each name of an area only once now, which `page` gains from. The slowest of my cases in the last run took 347 ms.

## Reused

No search under rule 14: this is the platform's own format. Used: `foldText`, `foldPostal`, `compareText` and the keys of `format.ts`, `withChildren`, `objectStore`/`readShared`, `platformApi`, `node:zlib`; in tests `writeInventedCatalogue`, `packCountry`, `pack`, `tileOf`, `holdFinderCatalogue`. The memory of 8 files is a small `Map`, because the brief allows no new package.

Deviations:

1. The rule for places without a region, as above. So the count of a city is exact only when no such places of its name lie elsewhere; the brief calls it exact always. The doc comment says so.
2. A region and a city in it count as the region plus the city's places that name no region, because those are not in the region by their own fields.
3. `count` is also capped by the places in the squares of all areas together, so a region with a postal prefix can be below "the smaller of the two sums", never below the truth.
4. `CatalogueCounter` is gone: TLFCS09 replaced it by the full `CatalogueReader`, as its brief says.

Skipped: none. No real S3 and no real release was read; the tests use a store in memory. Time and memory with a real index of the US were not measured (TLFCS17).

## Shared files with TLFCS09

- `reader.ts` and `index.ts` stand here in the form that also has `page` (TLFCS09), with `page.ts`, because that is the state the full verify saw. `page` and its tests are TLFCS09's and are reviewed there.
