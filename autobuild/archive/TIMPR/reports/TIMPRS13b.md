STATUS: DONE

SHOULD 3, 5, 6 and 7 and the rest of MUST 2 are repaired; 4, 8 and 9 are written down. Every "red" below was seen: the one protection was taken out of `src`, its test file run, and `src` put back.

## Done when

### 1. One row for each finding

| Finding | State | Where | Test | Red without it |
|---|---|---|---|---|
| MUST 2, the rest | repaired: 5,000,000 data rows of CSV, JSON and vCard in one read, kept or not (`too_many_rows`, `rows`) | `limits.ts` (`textRows`), `csv.ts`, `vcard.ts`, `json.ts` | `costs.test.ts`: a zip of all three at the number and one above; and a file of kept rows still ends with `maxCells` | yes, for each of the three readers ("expected 2 to be +0") and for the order |
| 3 | repaired: a pause every 10,000 lines, or after 1,048,576 characters, and before each entry of a zip | new `stretch.ts`; `csv.ts`, `vcard.ts`, `zip.ts`, `readers.ts` | `stretch.test.ts`: 7 files read while a timer of 1 ms goes on, 8 firings or more (19 to 265 seen) | yes: 0 firings for CSV and vCard, 5 for the zip; the bound on characters alone too |
| 4 | documented | `ARCHITECTURE.md` 6j, "Limits for a server" | none (text); measured below | |
| 5 | repaired, and also for rows made wider at the end | `csv.ts` (`new Array<Cell>(width)`, `padded`) | `whole-files.test.ts`: the zip of 39 one-column files under 650 MB; a zip of 9 files with a late second column under 390 MB | yes: 984 MB; 515 MB |
| 6, size of a text in a zip | test | `zip.ts` | `attack/any.test.ts`: under 200,000 bytes unpacked before the refusal | yes: 53,000,006 |
| 6, DOCTYPE | test; both refusals stay | `xml.ts` | `xlsx.test.ts`: `<!DOCTYPE` in a comment of a sheet, which only the look before the parser stops. The refusal in the parser already had one, `<!doctype` in small letters | yes, each alone |
| 6, `maxColumns` | test | `csv.ts` | `whole-files.test.ts`: 3 million commas in one row, in a process of its own that is stopped after 30 s | yes: "expected 'SIGTERM' to be null" |
| 7 | repaired: a fixed list | `vcard.ts` (`CHARSETS`) | `vcard.test.ts`: all 172 names, against bytes from Node's and Python's codecs; 15 names that are not on it | yes: 11 of the 15 (the other 4 were unknown before too) |
| 8 | documented | `autobuild/FINDINGS.md`, `TIMPR-F3` | none | |
| 9 | documented; each statement was run against the code first | `ARCHITECTURE.md` 6j, "What the caller must do" | none | |

Times and memory, before (commit 1cc7a925a) and after, one read in a process of its own:

| Input | Before | After |
|---|---|---|
| zip of 34 CSV files, 8.5 million rows `,"a"b` | 8.7 to 10.6 s, `ok` | 4.7 to 5.9 s, `too_many_rows` |
| zip of 39 one-column CSV files | 3.3 to 3.7 s, +1,024 MB | 3.7 s, +391 MB |
| zip of 9 CSV files with a late second column | 1.7 s, +459 MB | 2.3 s, +263 MB |

Longest time in which nothing else ran, before and after: CSV of 52 MB, quoted fields behind the header, 5.8 to 8.8 s and 0.5 s; vCard of 48 MB 3.5 s and 0.4 s; 195 stored CSV files in a zip 7.0 s and 0.1 s. What stays is mostly decoding the file, before its first line.

The same trick with vCard or JSON in a zip does not work: at most 2.4 million empty cards fit in the bytes allowed (2.2 to 2.7 s), and the rows of JSON are values, which `maxCells` counts before the parse (4.98 million `{}`: 2.8 s).

### 2. The package tests: held

`pnpm test packages/intake-files --reporter=default`, exit 0:

```
KIMP10 fixed: 144 of 144
KIMP10 hostile: 200 of 200, 0 over their time, 0 over their memory
KIMP10 damaged: 2000 files, 0 exceptions, 0 over 5 s, 0 over 512 MB (slowest 40 ms, peak 119 MB)
 Test Files  25 passed (25)
      Tests  1150 passed (1150)
   Duration  42.16s
```

Slower by 1.6 to 2.1 s, limit 3 s: the package before and after, run in turn, took 39.8 and 41.9 s, then 38.0 and 39.6 s.

### 3. The checks: held

`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0, run last on the final tree (`check` 97.3 s).

### 4. No full `pnpm verify` was run, as the brief says.

## What the documents now say, and what differs from the finding

- The recommended limits do not make the slowest zip fast: its text may be 52 MB whatever `maxBytes` is, so it takes 5 to 7 s (in stretches of 0.4 s at most). A `maxUnpackedBytes` below 52 MB lowers it. This is in section 6j.
- JSON keeps all digits of an integer only; a decimal passes through a double there too. The finding said JSON keeps the digits.
- NUL and half a surrogate pair can also come out of an encoded vCard value; the finding named workbooks and JSON.
- **Not repaired, since the brief names only CSV and vCard:** a workbook whose parts are stored and not compressed does not give way either; 499,000 numbers were one stretch of 1.4 s. It is in section 6j, not in `FINDINGS.md`, for which the brief allows one line.

## Tests that were changed

- `csv.test.ts`, `attack/text.test.ts`: `readCsv` and `readVcard` are async now, so the calls are awaited and `toThrow` is `rejects.toThrow`.
- `attack/text.test.ts`: the names asked of `encodingExists` are `[]`, not `['utf8']`: the fixed list needs no such call. Stricter.
- `budget.test.ts`: the new count is in the list of all counts.
- `whole-files.test.ts`: every process has a limit of 30 s and must not end by a signal.

6,000 generated CSV and vCard texts, some of 40,000 pieces and some with low limits, gave the same whole result in the old and the new package (once, not kept as a test).

Rule 14: no search. This is the package's own readers and limits; decoding stays with `iconv-lite`.

Deviations:
- 3: also a pause by characters and before each entry of a zip. With the 10,000 lines alone, long lines and many short stored files stayed one stretch of seconds.
- 7: the design, `TIMPR-DETAILS.md` and the fixtures name no Japanese, Chinese or Korean charset. Chosen: Shift_JIS, EUC-JP, GB2312, GBK, GB18030, Big5, EUC-KR (`docs/DECISIONS.md`). `KOI8-R`, `macintosh` and the IBM code pages were decoded before and are guessed now, as the brief's list has them not.
- `docs/HOWTO.md` still says the suite "stays near 30 s alone"; it is not among the files this step owns.

Skipped: none.
