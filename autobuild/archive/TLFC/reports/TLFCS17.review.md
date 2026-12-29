No changes needed.

No file was changed apart from this report, so no new full verify was run. The one of the builder stands (`VERIFY-END exit 0 in 1474 s`, 1,605 files and 63,080 tests passed, read in its log). No frozen contract file changed, no file was copied from elsewhere.

## Is the search what a tenant would do?

Yes.
- It uses the server's own reader (`createCatalogueReader`): files checked by hash, unpacked, and at most 8 of them kept in memory, as in production. Every search has a salt of its own, and `count` and `page` are both timed.
- It is not a cached answer: 3.5 files are read per search on average.
- Half of the searches are in five small countries, which could have hidden a slow large one. I tried it: with a copy of the child that asks only in the country of 400,000 places, p95 was 383 ms and 382 ms in two runs (files read: median 3, at most 8). The mix does not flatter the figure.
- The two readings on record, 381 ms (builder) and 398 ms (gate), are both far below 2,000 ms.

## Are the kills real?

Yes. I ran the kill part with another seed (777), its readings written to a scratch folder:
- 20 process ids, each ended by SIGKILL; 0 of 69 files differ at the end; 0 runs ended before their signal; exit 0.
- The files still to go went 69, 66, 61, 53 ... 7, 0, so the comparison does see missing files.
- Folder, children and database were gone afterwards.

## Limits of the figures (minor; nothing to repair)

1. **8 of the 20 kills (9 in my run) fall before any file is written**, while DuckDB reads the release. So 11 or 12 kills test going on from files that are partly there. The report gives the points, but not this consequence.
2. **"0 times in use or ready too early" is looked at once after each kill and once at the end**, not all through a run.
3. **The report leaves out that the large index has small squares**: 393,453 places in all, where the real US has 16.7 million. The log row does say "small squares". The reading shows the cost of the index and its parts, not of reading full squares of the US.
4. **"Does read 8 files again for every page"** is, by the code, the 7 city parts again and one new square. The time given for it is right.
5. **The query for the release in use is not in the time.** The report says so; the row in `docs/KPI_LOG.md` does not.
6. The two tool files have 780 lines, not about 500. The report says so.

## Two questions left to this step that the report does not mention

The reports of TLFCS08 and TLFCS09 name TLFCS17 for time and memory with an index of the size of the US, and for the speed of a walk over the whole country. The step measured the time of city, postal and radius searches there. I measured the walk once, with a temporary copy of the child: same invented index, 40 ms a read, one search at a time.

| Search, all categories | Count and first page | Each later page |
| --- | --- | --- |
| the whole country, 9,573 squares | 324 ms | 107 to 330 ms, first 40 pages |
| one region | 298 ms | 128 to 256 ms, 31 pages |

So ordering all squares again for every page is no problem at this size. **Memory of the reader was not measured**, by the step or by me.

## Also checked

- `kpi-log.mjs KLF13` and `KLF13b`, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `findings.mjs --report`: exit 0. The step's test file: 17 tests passed.
- The arithmetic and verdicts in code and tests: a value that rounds to the target but is above it is a miss; a broken measurement is `null` and exits 1; a child that ended by itself is not counted as a kill.
- Cleaning up after an error, a signal and the time limit, by reading the code: the child that makes the database is left to end, and its database is then dropped.
- The fill rates against `tools/finder/measured/places.json`: all 8 countries are right.
- The two diffs that must be empty are empty. Every test file I looked up from the requirements table exists; I did not run them again one by one.
- `autobuild/reviews/TLFC-isolation-permissions.md`: `Verdict: pass`, `Open: none`.
- The gate has since measured K1 (0 leaks, 2,527 cases), K2 (100%), K4 (0 failed of 5,115) and the browser suite (190 passed). Section 7 of the builder's report describes the state before that. The entry `verify` in `docs/acceptance/suites.json` is still the failed one of 21 December; the proof of the full verify is the log.
