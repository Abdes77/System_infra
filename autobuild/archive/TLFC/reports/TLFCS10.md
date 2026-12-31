STATUS: DONE

# TLFCS10: reading a release with DuckDB

Verify: exit 0
1434 s, one full verify shared by TLFCS07 to TLFCS16 (board order 159) on git tree 577158519ce55ea74f7d519ea7aa32663a6814be, which holds the code of all ten; this step's files are unchanged since.

## Built

- `tools/finder/release.mjs`: `openRelease` (`tiles`, `squares`, `files`, `report`, `close`), `latestRelease`, `parseReleaseList`.
- `tools/finder/probe.mjs`: reads and packs a release, throws the files away, prints the figures, exits 1 when a bound is missed.
- `tools/finder/fixtures/release-list.xml`: the bucket's real answer of 24 December 2026. Tests: `test/release.test.ts` (17 cases), `test/parquet.ts`.
- `docs/research/finder-places.md`, heading `## Packed`. Decision lines: `.tmp/decisions/TLFCS10.md`.
- Outside "Owns": `tools/finder/measure.mjs`, only `export` and a comment on `text` and `folderFiles`, so that they are not written twice.

## Done when

`pnpm test tools/finder`: `Test Files 15 passed (15)`, `Tests 321 passed (321)` (other steps' files of this tree among them). `pnpm exec biome check --write <my files>`: `No fixes applied`. The cases below are in `release.test.ts`.

- **The places `inventedRows` marks as kept, in order, and the bytes of `writeInventedCatalogue`:** "comes out as the places the rule keeps, by square and id, and packs to the same files".
- **`report` equals `expected` for every reason, the sums are the rows:** "is reported as expected, for every reason, and the sums are the rows"; "counts a row with several faults for the first the rule asks for". `place.mjs` was read again after its review: reasons and order are the same, so SQL still counts alike.
- **New dataset; missing columns:** "names and counts a dataset that is new, also beside one that is left out"; "is an error when a column is missing, but not for the two that may be".
- **Positions, tile edges, a hanging file:** "takes the position from geometry, not from bbox"; "packs places on the edges of tiles, of the map and of the world"; "gives up a file that hangs after ten minutes, and tries it again"; "ends after three times with an error that names the file, and leaves nothing".
- **No network, another order of files:** "is the same without a network and with the rows and files in another order".
- **Memory:** "is that of a square: 300,000 places go through a heap that cannot hold them": the probe in a child with `--max-old-space-size=128` and `memoryLimit` 256 MB ends with 0; a second child that holds the same rows in one list ends with `heap out of memory`. 13.8 s while the probe on the real release ran beside it (19 to 20 s before): the two children now run at the same time and the generated rows have fewer fields. Still 300,000 rows and the same heap.
- **The probe on the real release:** see below. All bounds held, exit 0, `## Packed` is written.
- **The database file is gone after success and after an error:** every case that opens a release looks at `workDir`. The other cases use at most 1,995 rows.
- **The three phases and the full verify:** not run in this tree, by order; they are the shared run. The three phases had exit 0 on the draft of these files in another tree; the probe, its test and the memory test changed after that.

## The real release

`node --max-old-space-size=3072 --import tsx tools/finder/probe.mjs --release 2026-12-16.0 --out .tmp/tlfc/packed.json --work .tmp/tlfc`: `PROBE-END 0`, one run, 16 of 16 files, none tried twice.

- Peak memory 3,236.8 MiB (bound 6 GB), `workDir` 3,941.8 MiB (bound 12 GB, looked at twice a second), largest file 4,194,294 bytes unpacked (bound 4,194,304), read in 780 s, all in 1,422 s on a machine others used too.
- 25,184,788 places, 16,143 files, 1,985.1 MB packed. US: 9,573 square files, `index.json.gz` 1.2 MiB unpacked, 7 city parts.
- Compared with `tools/finder/measured/places.json` (TLFCS01, counted by other code): the rows are equal in all eight countries, and so is kept plus the 67 places without a name. No row for `position`, `id` or `twice`, no new dataset.
- No raw row is left: the work folder was removed; `.tmp/tlfc/packed.json` holds counts.

## For TLFCS08: kept places that name a city and no region

| Country | Kept | City, no region | Share |
| --- | ---: | ---: | ---: |
| SE | 440,638 | 296,748 | 67.3% |
| FI | 214,747 | 173,733 | 80.9% |
| NO | 235,666 | 73,433 | 31.2% |
| FR | 2,462,644 | 1,136,861 | 46.2% |
| IE | 120,935 | 78,733 | 65.1% |
| GB | 3,353,171 | 835,215 | 24.9% |
| US | 16,733,769 | 68,883 | 0.4% |
| CA | 1,623,218 | 33,731 | 2.1% |

**This is large.** In FI, SE and IE most places with a city have no region. A search in a region misses them, while a city searched with or without its region does find them, since TLFCS08 adds the places without a region within 25 km of the city's box (its report). The figures are from the packed city parts, with names folded as the index folds them.

Deviations:

- `dropped` has one more reason, `id` (a row without an id), because `toPlace` has it; without it the sums would not hold.
- `dropped.country` is 0 in `report(country)`, since a row of another country is no row of this one. `report()` without a country is added: the whole release, with those rows in `dropped.country`.
- An id that comes twice is taken once within the whole country, not over the countries of a run, so that a country's files do not depend on `--countries`.
- `unknownDatasets` counts each name that is not in `datasets.json`, also when `toPlace` stopped at AllThePlaces first; a source without a name is `(none)`. Its sum can therefore differ from `dropped.dataset`.
- `openRelease` also takes `log`, and `seams` (clock, statement, list request) for the tests. The database lies in `<workDir>/finder-release.tmp`, which is also removed at the start (what a killed run left): one open release per `workDir`.
- The probe has the extra options `--source`, `--work` and `--memory`, and the column of cities without a region.
- The line "The real size of the packed files ..." under `## Not measured` of the page is answered by `## Packed`; it was left, because only that heading belongs to this step.

Not proven: that DuckDB lets go of an https read that hangs. The interrupt is repeated each second and was tested on a statement that would take hours, not on a dead connection; none occurred in the run.

Skipped: none. No entry in `docs/HUMAN_TODO.md` is needed.

Rule 14: nothing was searched on the registry, since the brief names the package, and nothing was copied. Used: `@duckdb/node-api` (MIT). Reused: `releaseFiles`, `folderFiles`, `readDatasets`, `text`, `BUCKET` of `measure.mjs`, `isMain`, `squares.mjs`, `country-index.mjs`, `place.mjs`.
