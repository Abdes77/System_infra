STATUS: DONE

# TIMPRS07: Limits and errors

Verify: exit 0 in 1290.2 s

Every member of `ReadLimits` is shown to stop a read before the memory it protects is used, a wrong argument or a damaged file ends in a code, and `pnpm test packages/intake-files` measures and prints KIMP10.
The rules G8, G9 and G11 are built. The damage found no fault in a reader: 0 in the 2,000 copies of the test, and 0 in 300,000 further copies I ran once by hand.

The full verify ran from 09:14:57 to 09:36 UTC (63,261 tests passed, 48 skipped, 0 failed). The session was then cut off by a usage limit and went on at 12:19. No file changed after the run began (all times compared), so it was not repeated.

## Done when

- `node autobuild/steps/timpr-checks.mjs` after the pause, each exit 0:
  - `tests 7`: `1009 tests pass; fixed 144 of 144, hostile 200 of 200, damaged 2000, slowest 26 ms, peak 117 MB`
  - `frozen`: ok. `surface`: ok. `bundle`: `10 packages load and run bundled`. `shared`: ok.
  - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- `pnpm test packages/intake-files --reporter=default`:

      KIMP10 fixed: 144 of 144
      KIMP10 hostile: 200 of 200, 0 over their time, 0 over their memory
      KIMP10 damaged: 2000 files, 0 exceptions, 0 over 5 s, 0 over 512 MB (slowest 28 ms, peak 118 MB)

- An exception becomes a `ReadErrorCode`: `test/read.test.ts`, "arguments of a wrong type" (26 tests: `limits`, its members, `fileName`, `bytes`, getters that throw). A `fileName` that is no text is now taken as no name; before, a number as name made a good CSV `corrupt`.
  Unhandled rejections and late stream errors are caught by the worker, during and after each read, and counted as exceptions: 0.
- The harness: `test/kimp10.test.ts`, "counts each stand-in reader as what it is, and goes on behind it" has 15 stand-ins, among them an endless loop, 600 MB in the heap and outside it, right answers over a case's memory and over its time, a throw, a late throw,
  a rejected promise left behind, and a process that ends. The endless one is killed after 2 s there, not 5 s, to save time.
- Repairs with their own test: G8, G9 and G11 in `test/costs.test.ts`, at the number and one above it.

Package suite alone: 24.6 s (limit 30 s; 11.7 s before). Full `pnpm verify`: 1290.2 s, before 1162.9 s (TIMPRS06 review) and 1059 s (TIMPRS06 build). The three runs were on different days or loads, so I cannot say how much of the difference is this step.

## Limits before memory

`test/limits.test.ts` runs the cases of `limits` and 33 files far over a limit, each read in a process of its own. Rise of the peak, with the limit and at the default limits:

| File | With the limit | Default limits |
|---|---|---|
| 400 MB table in a zip, 10 MB allowed | 0 MB | 1,249 MB |
| 400 MB sheet, 10 MB allowed; the same workbook in a zip | 1 and 3 MB | 77 and 79 MB |
| 400 MB table that declares 9 MB | 9 MB | 9 MB |
| `<row r="3000000">`, one column (`maxCells` 100,000) and three | 2 and 2 MB | 3 and 2 MB |
| padding: 200,000 short rows below 500 columns, `maxCells` 100,000 | 4 MB | 65 MB |
| JSON of 4 million values in one cell, `maxCells` 100,000 | 0 MB | 382 MB |
| 3,000 cells of 100,000 characters, `maxCellChars` 100 | 39 MB | 453 MB |

The other rows and their bounds are in the test. The bounds also held in three runs beside five busy processes. For text formats the text of the file itself is held, which `maxBytes` bounds.

## Costs left open by earlier reviews

| File | Before | After |
|---|---|---|
| G8: 49 million styled empty cells (1.0 MB) | 12.4 s | 1.5 s, `too_many_cells` |
| G8: 80 million `<row/>` (0.7 MB) | 8.6 s | 0.7 s, `too_many_rows` |
| G9: 3.9 million different keys in one cell (51 MB) | 5.9 s, +727 MB | 0.2 s, +18 MB, `too_many_cells` |
| G9: the same keys in one row | 3.7 s, +601 MB | 0.2 s, +17 MB, `too_many_cells` |
| G11: 1,999 workbooks of 2,000 parts (31 MB, with real local headers) | 19.1 s | 0.2 s, `too_many_entries` |
| G11: 50 entries of 4.9 million JSON values (0.5 MB) | 10.6 s, +370 MB | 0.4 s, +139 MB, `too_many_cells` |

The rules are copied to `docs/DECISIONS.md`.

Near-limit reads: (not gated, heap not capped; two runs each, the higher figure)

- xlsx, 250,000 rows of 20 cells with the header among them, 20.3 MB: 12.0 s, peak 699 MB
- xlsx, 5,200 different texts of 100,000 characters (G10), 0.8 MB: 2.3 s, peak 666 MB
- csv, 243,362 rows of 20 columns, 52.4 MB: 2.2 s, peak 470 MB
- json, 250,000 rows of 10 keys, 52.1 MB: 1.1 s, peak 367 MB

Settled details: none is impossible. Two consequences for the chain session and TIMPRS08:

- **G8 counts the header.** A header and 250,000 full rows of 20 cells are 5,000,020 `<c>` elements and are refused, though `maxCells` (header left out) allows them. Built to the letter. It is also refused only after 12 s, since the cells hold values.
- **Left open: other empty elements cost the same as those of G8.** 120 million `<x/>` in a sheet (0.5 MB of file) take 7.0 s within 25 MB and are read. No rule counts them, and refusing them would be a new limit, so none was added. Proposal: one number for all elements of a workbook. No case of KIMP10 holds such a file.

Deviations: (the first two also in `docs/DECISIONS.md`)

- The peak is read from `/proc/self/status` (`VmHWM`), not `process.resourceUsage().maxRSS`: on Linux that one begins at the memory of the program that started the process, here vitest. Other systems still use `maxRSS`.
- The 172 cases in memory with a ceiling below 512 MB share processes. One is read alone only when the shared peak passes its ceiling; a peak never falls, so this can count too much but never too little. Reading each alone passes too (172 of 172, at most 116 MB) but takes 20 s more, over the 30 s of the suite. The `heavy` cases are each read alone.
- Existing tests changed. `text-peak.test.ts`: a row of a million keys is now refused by G9 before it gets to `maxColumns`, so the two tests use 200,000 keys, with the bound lowered from 215 to 62 MB (50 MB now, 71 to 75 MB with the old code put back); a new test keeps the million.
  `budget.test.ts` lists the new counters. `json-scan.test.ts` passes a budget, since the scan now takes one. `read-peak.ts` and `archive-peak.ts` share `damage/peak.ts`.
- `vcf` and `@types/vcf` are out of `pnpm-workspace.yaml` and `tools/checks/pins.mjs`, with their comment and the word `vcf` in a comment of this track. `pnpm install` left the lockfile as it was.
- Nothing is committed: rule 10 leaves git to the orchestrator. `autobuild/state.json` was already changed when the step began and was not touched.

Rule 14: no search; nothing generic was written and nothing copied. No new package.

Skipped: none. The step has no live check.
