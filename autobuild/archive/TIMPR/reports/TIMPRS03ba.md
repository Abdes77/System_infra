STATUS: DONE

Verify: exit 0 in 1747.8 s

The run began 2026-12-22T11:18:59Z. No file of the repository changed after that, build output and this report aside. 1,478 test files passed and 26 were skipped;
56,059 of 56,107 tests passed, 0 failed, 48 were skipped, none of them in this package. The result is copied to `.tmp/timpr-verify-TIMPRS03ba.json`.
It was the only full run of this step. It took longer than the 1,150 to 1,370 s the brief names; the cause was not looked into, and no limit was touched.

The code is the saved patch of TIMPRS03b with one repair, in `src/text.ts`, found while checking it against the brief:

- **Fault:** UTF-16 without a byte order mark was refused as `unknown_format` for ordinary Chinese and Japanese text. Such characters often look like two ASCII letters,
  and U+4E00 has its NUL on the other side. Also, one stray NUL in a Cyrillic file of single bytes made it UTF-16, so it was read as nonsense.
- **Repair:** where the count of NULs does not decide, the first 65,536 bytes are read in both byte orders, and the one without unassigned characters or half surrogate pairs is taken.
  One or two NULs count only in a file of a few characters. The rule is in `docs/DECISIONS.md`.
- **Measured** on 20,000 random short texts per version (another random set for each, not in the repository):

  | | Before | After |
  |---|---|---|
  | UTF-16 without a mark, read wrong or refused | 10,374 | 11 |
  | the same texts in single or multiple bytes with 1 to 3 NULs put in, read as text | 6,254 | 554 |

  The 11 are texts of nothing but hiragana. The 554 are files damaged on purpose; they give a table of nonsense, with the notice `encoding_guessed`.
  About 6,000 binary files of this machine (fonts, libraries, pictures, `.gz`): none is taken for UTF-16.

## Done when

1. The five checks exit 0, run again after the full run.
   - `node autobuild/steps/timpr-checks.mjs tests 3`: `timpr tests: 475 tests pass`
   - `... frozen`: `timpr frozen: ok`; `... surface`: `timpr surface: ok`; `... shared`: `timpr shared: ok`
   - `... bundle`: `timpr bundle: 10 packages load and run bundled`
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
   - `kind.test.ts` calls `describeCases('kind')` and `csv.test.ts` calls `describeCases('csv')`.
2. `node packages/intake-files/test/cases/status.ts heavy`: the four CSV cases pass, and so do the four JSON and two archive cases that a limit refuses. The other six
   need the readers of TIMPRS04 and TIMPRS06 and fail with `unknown_format`. Each CSV case alone in a process (peak is `maxRSS`; before is after loading the file):

   | Case | Time | Peak (before) | Ends as |
   |---|---|---|---|
   | `commas-50mb` | 160 ms | 185 MB (184) | `too_many_columns` |
   | `separators-30mb` | 101 ms | 141 MB (140) | `too_many_columns` |
   | `padding-default` | 155 ms | 156 MB (86) | `too_many_cells` |
   | `bytes-over` | under 1 ms | 187 MB (187) | `too_large` |
3. Own tests, all passing.
   - `text.test.ts` (30): marks, UTF-8, UTF-16 both ways without a mark, Windows-1252 and 1251, GB18030, the first byte beyond ASCII behind 10 MB, a file cut inside a character,
     NULs, control characters. New: Chinese addresses, hiragana, many U+4E00, a NUL in Cyrillic, a sample that ends inside a surrogate pair.
   - `json-scan.test.ts` (39): strings, escapes, depth 1,000 and 1,001 of arrays and objects, each count of G6 at and over its limit, long integers. Of 40,000 random
     texts, the scan accepts every one that `JSON.parse` accepts.
   - `csv.test.ts` (72, cases included): scan and parser agree on 12 quote cases, each in three places, and on 4,000 random texts: same rows, and the widest row is refused exactly when it is over the limit.
4. The 10 MB cell takes 326 ms (peak 143 MB, before 104), the million quotes 38 ms (85 MB, before 83).

Other inputs, each once and alone, none in the repository:

| Input | Time | Peak |
|---|---|---|
| 249,000 Chinese rows in UTF-16 without a mark, 15 MB | 1.3 s | 216 MB |
| JSON of 52 MB with about 2 million long integers, `detect` alone | 2.7 to 3.1 s | 574 MB (test text included) |

The report of TIMPRS03b has more such figures (250,000 rows of 20 columns, one cell of 52 MB and others). They were not measured again; the reading of rows has not changed since.

## For the next steps

- The JSON of long integers passes 512 MB in that measurement, and one CSV cell of 52 MB with one Cyrillic letter took 511 MB in TIMPRS03b. No case covers either; TIMPRS05 and TIMPRS07 may want one.
- `detect` hands on `text` (`text`, `encoding`, `guessed`), `json: { value }` or `archive`. `kind: 'json'` without `json` means `corrupt`. A long integer in the value is a `JSON.rawJSON` object, not a number: test with `JSON.isRawJSON`.
- `detect` returns `empty`, `encrypted` and `unknown_format`, and throws `ReadStop` for a limit and `EntryFault` for an unreadable archive, so TIMPRS06 can tell a skipped entry from a refused file.
- `readCsv` takes the uncut table name and gives `null` when no row has a value; the caller decides what that means.
- An unreadable entry named `mimetype` makes a whole zip `corrupt`, since it is looked at for the kind. TIMPRS06 may want to skip it by F3.
- `chardet` guesses badly on a few words of Shift_JIS or Czech; this was left, and the notice names the guess.

Search (rule 14): installed packages only: `csv-parse`, `papaparse`, `chardet`, `iconv-lite`, `file-type`. Our own are the scan of the row length, the scan before
`JSON.parse` and the NUL pattern of UTF-16. Nothing was copied, no package was added, `THIRD_PARTY.md` has no new row.

Settled details: C1 to the letter makes UTF-16 without a mark and without a letter beyond ASCII UTF-8 with NULs, so `unknown_format`. It is read as UTF-16 instead; TIMPRS02b had left this open.

Deviations (reasons in `docs/DECISIONS.md`, the last two aside):

- `csv-parse` gets the text in pieces of about 1 kB, so that it never holds a whole file or a long row of small fields.
- `papaparse` alone finds no separator in a file of two columns with one short row among the first ten; a small rule of our own then decides.
- The scan of JSON also counts values that lie in no row.
- `test/read.test.ts` asserted `unknown_format` for every input, which was the stub; it now asserts the CSV table, `empty` and `corrupt`.
- `test/random.ts` is a small extra file: repeatable random numbers for two tests.

`git apply --3way`, which the brief asks for, put the patch in the index as well; the repair is in the working tree only. Nothing was committed.

Skipped: none. The step has no live check.
