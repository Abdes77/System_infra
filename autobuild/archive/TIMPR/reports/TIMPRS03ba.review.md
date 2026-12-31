# Review of TIMPRS03ba: the kind of a file, and CSV

Three problems found and fixed. No frozen contract file was changed.

## Found and fixed

1. **Serious (a small file can hold a server for minutes): CSV rows that no limit counted.** `src/csv.ts`.
   A row whose values all lie behind the last column is left out, and it was left out before `maxRows` counted it. When such rows also change length, each is a piece and a call
   of `csv-parse` of its own. 2 MB of `,x\n,,x\n` under the header `a` took 5.7 s; 50 MB would take over two minutes by that rate (not run). Such a row now counts against `maxRows`:
   50 MB end as `too_many_rows` after 2.7 s. The row is still left out and counted in `ragged_rows`.
   Test: "counts such a row against the limit, since it is parsed like any other" in `test/csv.test.ts`.

2. **Medium (memory): rows of JSON that no limit counted.** `src/json-scan.ts`.
   An empty list or a scalar directly in a list under a top-level key counted only against `maxRows`, which is for each list alone. With many keys that bounds nothing.
   Each figure is `detect` alone in a process, about 50 MB of input; the peak includes the input.

   | Input | Before | After |
   |---|---|---|
   | empty lists | 2.7 s, 857 MB | 0.3 s, 226 MB, `too_many_cells` |
   | 6.7 million short texts | 3.9 s, 644 MB | 0.4 s, 178 MB, `too_many_cells` |

   Such a row now counts as one value against `maxCells`, as an empty object already did.
   Tests: "empty lists as rows" and "scalars as rows" in `test/json-scan.test.ts`.

3. **Medium (a test that fails now and then): "a cut text does not keep the long one in memory"** in `test/csv.test.ts`.
   It failed once in the check `tests 3` and once in 15 runs of its file. The cause is in the test, not in `cutText`: it made its long texts from buffers of 5 MB, which are freed on another
   thread, so up to 65 MB of them were still counted after the collection. The texts are now made without buffers. The limit of 30 MB is unchanged.
   The test still fails (89 MB) when `cutText` gives a plain slice, and it passed 30 of 30 runs with six busy processes beside it.

The rule of 1 and 2 is one new line at the end of `docs/DECISIONS.md`.

## Checked, nothing to change

- `detect`, `kindOf`, `readSource`, `text.ts` and `csv.ts` against sections A to C, E5 and G of `TIMPR-DETAILS.md`, by reading.
- UTF-16 without a mark in 11 further samples (Arabic, Hebrew, Thai, Hindi, Korean, Greek, katakana, Amharic, Georgian, Polish, plain ASCII), both byte orders, short and long: all read right.
- 125 repeating CSV texts of 5 MB (quotes, text behind quotes, separators, row ends, under five beginnings): the slowest took 0.7 s.
- No code was copied, and no package was added.

## Left for later steps

- JSON of 3 million integers of 16 digits peaks at 510 MB in `detect` alone (3.0 s), just under the 512 MB the heavy cases allow. TIMPRS05 adds its tables on top of that.
- In `status.ts heavy` six cases still fail with `unknown_format`: they need the readers of TIMPRS04 and TIMPRS06, as the builder's report says.

## Checks

- `pnpm verify`: exit 0 in 1669.9 s, run after the last change to code and tests. The result is copied to `.tmp/timpr-verify-TIMPRS03ba.json`.
  An earlier full run, before the repair of problem 3, also ended with exit 0 (1687.4 s).
- `timpr-checks.mjs` `tests 3` (478 tests), `frozen`, `surface`, `bundle` and `shared`: exit 0, run again after the full run.
- `status.ts heavy`: the four CSV cases pass, and so do the four JSON and two archive cases a limit refuses.
