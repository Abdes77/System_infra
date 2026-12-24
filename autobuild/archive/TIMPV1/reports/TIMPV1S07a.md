STATUS: DONE

Runner changes: none

No file under packages/server/src changed, so no full verify was run (gate note). Nothing had to be repaired.

## Done when

- **The slow test passes.** `ERP_SLOW_TESTS=1 pnpm exec vitest run packages/server/test/intake/sources/long.slow.test.ts`: 4 passed, 0 failed, 369.9 s. All four are in the describe "a read of 25,000 rows with 100 random stops":
  - gives each of the 25,000 rows once
  - comes to 100 random stops of all three kinds
  - has no slice over 18 s and no page that ends after 15 s
  - keeps the growth of memory under 256 MB
- **The figures** in `.tmp/intake-sources/long.json`, from that run, seed 25100:

| Figure | Target | Real time (top of the file) | Injected clock (`clock` in the file) |
|---|---|---|---|
| `rows` | at least 25,000 | 25,000 | 25,000 |
| `missing` | 0 | 0 | 0 |
| `repeated` | 0 | 0 | 0 |
| `pages` | 250 or more | 250 | 250 |
| `stops` | 100 | 100 (34 throws, 33 dies, 33 budget) | 100 (the same) |
| `slices` | none | 134 | 195 |
| `longestSliceMs` | at most 18,000 | 9,702 | 17,393 |
| `latestPageMs` (added) | at most 15,000 | 9,702 | 14,817 |
| `memoryGrowthBytes` | under 268,435,456 | 33,375,495 | 59,607,156 |

- **The folder passes.** `pnpm test packages/server/test/intake/sources`: 9 files, 626 passed, 0 failed. `long.test.ts` is in it: 1,010 rows, 51 pages, 10 random stops, about 1 s by the injected clock.
- **No target was changed.** No number was missed.
- **Decisions.** Four `- TIMPV1S07a:` lines at the end of `docs/DECISIONS.md`.
- **Phases.** `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exit 0 (40.6 s, 6.1 s, 100.9 s).
- `cases.ts` is identical to the last commit of TIMPV1S03.

## How each number was measured (for S08, row A13)

- **What is read.** The real source `pipedrive`, object `persons`, with the real connector, `callConnector`, database, gate and `readSlice`, against a local HTTPS server. `pipedriveLong` in `fakes/pipedrive.ts` makes each row from its number when a page asks for it: 1,045 bytes a row, measured on one page. The only change to the source is `pace.pageSize`, 100 instead of 500. The pace of 250 ms and the timeout of 10,000 ms are its own.
- **Stops.** Places and kinds come from a seeded generator, at most one stop a page and never on the last page. The seed is in every failure message. The next slice always starts from the state saved as JSON text.
  - `throws`: `onPage` throws before anything is saved.
  - `dies`: the page is saved and `onPage` never returns. The slice is abandoned and its answer never seen.
  - `budget`: the vendor's answer takes over 5,000 ms, so no other page fits.
  - Slices ended by their budget at other places are counted in `slices` only.
- **Rows.** `repeated` comes from an append log of (page, id) for every commit, `missing` from ids 1 to 25,000. At each commit the id cell and the long text cell of every row are compared with what the vendor sent; the other cells are not. When a slice answers, its state must equal the saved one.
- **The count can fail.** A second case in `long.test.ts` saves rows without the state on purpose and gets 10 repeated ids.
- **Real time.** `performance.now()` from before `openSource` until the slice answered or died, with the runner's default clock, real waits and slow answers really waited for. These slow answers are chosen by the test. The longest slice shows one of them (9.7 s), not work of the runner. No real slice came near 15 s; the injected clock covers that range.
- **Injected clock.** A quarter of the ordinary calls take exactly the whole timeout, the rest a random part of it, and saving a page takes up to 3,000 ms. Work of the runner itself costs no time on this clock. The 3,000 ms is the test's choice, so the 18,000 limit holds only while saving a page stays within it. The runner's own part is that no page ends after 15,000.
- **Timeouts and refresh.** A call that takes the whole timeout still answers here; a call that times out is covered by the kit's cases. This connector uses a pasted token, so no slice holds a token refresh.
- **Memory.** `heapUsed + external + arrayBuffers`, sampled at every saved page after the tenth, largest value less the start. The start is taken after a forced garbage collection and the samples without one, so the growth includes garbage. `external` already contains `arrayBuffers`, so the sum the brief names counts those twice. The test's log of ids, the fake server and the kit's request lists are in the same process and are counted in.

## V lines

This step carries none. It measures V4 (time): see `longestSliceMs` and `latestPageMs` above.

## Notes

- The first runs failed on a mistake in my own test: it expected the long text without its last space. The text now has no spaces. All figures above are from after that.
- The container was restarted after all the runs above had finished. The files are unchanged since. `long.test.ts` was run again after the restart and passes. The first of those runs printed "close timed out" when vitest shut down; four later runs did not, and every one passed.
- `long.json` also holds `byKind`, `latestPageMs`, `seed` and `clock` beside the names the brief lists.
- Code search (rule 14): none, this is a test of our own runner.

Deviations: the page is 100 rows instead of the source's 500, so that there are 250 pages as the brief asks.

Skipped: none.
