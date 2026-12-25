# Review of TAS9S03 "Readers, text and CSV"

Three problems found and fixed; no security problem, no stub, no second implementation of something the repository has.

## Found and changed

1. **Medium: the limits failed on very long lines** (`limits.ts`). The marks were removed from a whole line with one match. A line of 30 million control or tag characters overflowed the stack of the regular expression (`RangeError`, so `damaged`), and one of 30 million lone surrogate halves took 5 s, 100 million took 14 s; `readContent`'s time limit does not cover this part. The readers built here give at most 1 MB, but the limits hold for the readers of TAS12 too. A line is now cleaned in pieces of 65,536 characters, never cut inside a pair, and cleaning stops once more is kept than a content may hold. The same 30 million now take under 0.6 s. Test: "takes a line of any length, whatever it is made of, in little time".
2. **Medium: a cut CSV with wide rows was called damaged** (`table.ts`). The brief allows an open part of at most 10,000 characters; the code measured the whole unfinished row. A file cut inside a short quoted cell of a row wider than that lost its table form and got `table_damaged`. It now counts from the open quote (`MAX_CUT_ROW_CHARS` is renamed `MAX_CUT_QUOTE_CHARS`; nothing else used it). Test: "counts from the open quote, not from the start of a wide row", at 10,000 and 10,001. The deviation "The open part of a quote never closed is measured as the unfinished row" in the builder's report no longer holds.
3. **Low: decisions not recorded.** The report says its deviations are also in `docs/DECISIONS.md`; the step added none. Four lines added at its end: `to` 50,001, how the limits count, the extra types of `kindOf`, garbage collection in the memory test.

## Looked at and left

- The memory test of texts runs with `--expose-gc` and collects after each file. It still sees the peak within one file and what stays, but not the memory of a process that collects late: the builder saw about 300 MB of growth without it. The 128 MB limit is unchanged.
- A reader that blocks past its time and then throws is `damaged`, not `too_slow`. The brief allows both.
- `readCsv` of `packages/ads-wire-tiktok` uses the same `csv-parse`, but it knows only commas and throws on uneven rows or an open quote, so it does not fit here.

## Checked

- Limits at their edges (2,000, 200,000, 50,000 and one more; pieces of split lines; empty lines before a long one), notices whenever something is left out, UTF-16 with lone halves in both orders, Windows-1252 with and without the end of the file, characters cut in two.
- CSV: separators, inch marks, short and long rows, `sep=;`, a leading empty line, cut and open quotes, more than 50,000 rows.
- `readContent`: late rejection after the time limit, a reader that gives no content, no log line. The change of `detect.ts` and `knowledge/model.ts` is only `export` (and the moved comment).
- No frozen contract file changed; no file copied, so no `THIRD_PARTY.md` row is needed; `csv-parse` 7.0.3 is MIT.

## Commands, after the last change of code

- `pnpm test packages/server/test/assistant-files packages/server/test/knowledge/model.test.ts packages/server/test/files/detect.test.ts`: 6 files, 112 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `pnpm check:licences`: `licences ok: 810 packages`; `pnpm install --frozen-lockfile --offline`: already up to date.
- Measured: `KTAS9C text p95 15.53 ms`, text memory 84.4 MB over 144 files.
- The full `pnpm verify` was not run again, as the brief says (TAS9S08 runs it on the final code).
