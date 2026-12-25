STATUS: BLOCKED

Every "Done when" item holds, but the gate also wants `Verify: exit 0`, and no full `pnpm verify` ended so: four runs on the final code, four failures,
each a test of `packages/server` that ran 3 to 9 ms over the limit of 5,000 ms. The brief forbids that package and `docs/HOWTO.md` forbids raising the limit.

Verify: exit 1 (four full runs; no code changed between them)

| Run | Time | Tests passed | Failed |
|---|---|---|---|
| 1 | 1,601.0 s | 50,632 of 50,679 | `request-path/request-path.test.ts`, "a locked tenant answers 402 on every procedure ...": 5,008 ms |
| 2 | 1,670.1 s | 50,631 of 50,679 | `isolation/print.test.ts`, "T10A case 8 ... print.render": 5,009 ms, and the next case, "print.outputs.cleanup" |
| 3 | 1,719.9 s | 50,631 of 50,679 | the same two of `print.test.ts` (`print.render` 5,003 ms) |
| 4 | 1,586.5 s | 50,632 of 50,679 | `print.test.ts`, "print.render" alone: 5,003 ms |

46 tests are skipped in each run, none of this package. Typecheck, lint and check passed in all four, and so did all tests of this package.

**What is missing:** a repair of `print.test.ts` "T10A case 8: tenant job print.render" by whoever may change `packages/server`, or a decision to accept this gate
without it. `request-path.test.ts` is as close to the limit (4,741 ms in the TIMPRS03a run). Then one full run is needed; the code of this step needs no change that I know of.

Why this step is not the cause:
- No package imports `@erp/intake-files` (`surface` checks it). In runs 1 to 3 its tests began more than 430 s after either file had started; run 4 was not looked at.
- Both files together passed three times out of three when run without the rest of the suite; `print.render` took 3,613 ms in a fourth run alone.
- The review of TIMPRS03a records the same print test failing in three full runs out of three, before this step existed; `docs/DECISIONS.md` records it for T10B and T10D.
- Tests that take over 300 ms run 1.3 times slower than in the run of TIMPRS01, and as slow as in that of TIMPRS03a. The cause of that was not found.
- "print.outputs.cleanup" fails only after "print.render" timed out. That the stopped case is still writing is likely, not proven.

`.tmp/timpr-verify-TIMPRS03b.json` was not written, since no run ended with exit 0. The results of runs 1 to 3 are `.tmp/timpr-03b-{first,second,third}-run.json`, that of run 4 is `.tmp/verify/vitest.json`.

## Done when

1. The five checks exit 0.
   - `node autobuild/steps/timpr-checks.mjs tests 3`: `timpr tests: 467 tests pass`
   - `... frozen`: `timpr frozen: ok`; `... surface`: `timpr surface: ok`; `... shared`: `timpr shared: ok`
   - `... bundle`: `timpr bundle: 10 packages load and run bundled`
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
   - `kind.test.ts` and `csv.test.ts` call `describeCases`; all 101 cases of the two groups pass.
2. `node packages/intake-files/test/cases/status.ts heavy`: the four CSV cases pass, and the four JSON and two archive cases that a limit refuses. The other six
   need the readers of TIMPRS04 and TIMPRS06 and fail with `unknown_format`. Each CSV case alone in a process (peak is `maxRSS`; before is after loading the file):

   | Case | Time | Peak (before) | Ends as |
   |---|---|---|---|
   | `commas-50mb` | 255 ms | 180 MB (179) | `too_many_columns` |
   | `separators-30mb` | 160 ms | 141 MB (140) | `too_many_columns` |
   | `padding-default` | 142 ms | 152 MB (82) | `too_many_cells` |
   | `bytes-over` | under 1 ms | 185 MB (185) | `too_large` |
3. Own tests.
   - `text.test.ts`: marks, UTF-8, UTF-16 both ways without a mark, Windows-1252 and 1251, GB18030, first byte beyond ASCII behind 10 MB, a file cut inside a character, NULs, control characters.
   - `json-scan.test.ts`: strings, escapes, depth 1,000 and 1,001 of arrays and objects, each count of G6 at and over its limit, long integers. On 40,000 random texts, whatever `JSON.parse` accepts the scan accepts.
   - `csv.test.ts`: scan and parser agree on 12 quote cases, each in three places, and on 4,000 random texts: same rows, and the widest row is refused exactly when it is over the limit.
     The same comparison on 60,000 texts, run once outside the repository, also agreed. It found one fault while building (a row beginning with an empty field where a piece ends), which is fixed.
4. The 10 MB cell takes 346 ms (peak 142 MB, before 103), the million quotes 52 ms (85 MB, before 82).

Other inputs, each once and alone, none in the repository:

| Input | Time | Peak |
|---|---|---|
| 250,000 rows by 20 columns, valid | 2.3 s | 398 MB |
| 249,000 rows of changing length | 2.5 s | 165 MB |
| 5,000,000 cells, nearly all with a loose quote | 3.8 s | 382 MB |
| one cell of 52 MB | 1.2 s | 396 MB |
| one cell of 52 MB with one Cyrillic letter | 1.2 s | 511 MB |

- **The last one is at the edge of 512 MB**: an earlier version of the code took 647 MB for it. No case covers it; TIMPRS07 may want one.
- About 8,300 randomly damaged fixtures of all groups: at most 13 ms each, no CSV file ended as `corrupt` (what an exception becomes), and every table given had the form of 14.1.

## For the next steps

- `detect` hands on `text` (`text`, `encoding`, `guessed`), `json: { value }` or `archive`. `kind: 'json'` without `json` means `corrupt`. A long integer in the value is a `JSON.rawJSON` object, not a number: test with `JSON.isRawJSON`.
- `detect` returns `empty`, `encrypted` and `unknown_format`, and throws `ReadStop` for a limit and `EntryFault` for an unreadable archive, so TIMPRS06 can tell a skipped entry from a refused file.
- `readCsv` takes the uncut table name and gives `null` when no row has a value; the caller decides what that means.
- `cutText` now returns a copy, so a cut cell does not hold the long text (tested).
- `chardet` guesses badly on a few words of Shift_JIS or Czech; this was left, and the notice names the guess.

Search (rule 14): installed packages only: `csv-parse`, `papaparse`, `chardet`, `iconv-lite`, `file-type`. Our own are the scan of the row length and the scan before
`JSON.parse`, which none of them does. Nothing was copied, no package was added, `THIRD_PARTY.md` has no new row.

Settled details: C1 to the letter makes UTF-16 without a mark and without a letter beyond ASCII UTF-8 with NULs, so `unknown_format`. It is read as UTF-16 instead; TIMPRS02b had left this open.

Deviations (reasons in `docs/DECISIONS.md`):

- `csv-parse` gets the text in pieces of about 1 kB, so that it never holds a whole file or a long row of small fields.
- `papaparse` alone finds no separator in a file of two columns with one short row among the first ten; a small rule of our own then decides.
- The scan of JSON also counts values that lie in no row.
- `test/read.test.ts` asserted `unknown_format` for every input, which was the stub; it now asserts the CSV table, `empty` and `corrupt`.
- `test/random.ts` is a small extra file: repeatable random numbers for two tests.

Skipped: none. The step has no live check.
