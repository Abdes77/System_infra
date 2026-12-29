STATUS: BLOCKED

Both repairs are built and tested, and every "Done when" item holds but one: `pnpm test packages/intake-files` took 37 to 44 s here, not 30 s. The package as it was before this step took 36 to 40 s on the same machine, so the 30 s cannot be reached here without cutting existing tests. The orchestrator has to measure it on the reference machine (29 s before this step, TIMPRS09) or change the number. Nothing else is missing.

## Done when

### 1. The table: held, with three limits of the repair named below it

Node 22.24.0, 4 CPUs, one process and one file at a time. Two or more readings each; a range is given where they differ. "Before" is the code of commit 32944c7ea.

| Input | Size | Before | After | Bound of its test | Red with the repair taken out |
|---|---|---|---|---|---|
| MUST 1: 4.99 million `{}` and one long integer | 15.0 MB | 13.7 to 14.8 s, +1,476 MB | 2.2 to 2.7 s, +455 to 495 MB | 10 s, 800 MB (`whole-files.test.ts`) | yes: "expected 14051 to be less than 10000" |
| the same with `[]` | 15.0 MB | 4.0 to 4.4 s, +650 MB | 1.35 s, +341 MB | none of its own | |
| the same, 1.5 million `{}` | 4.5 MB | 2.2 s, +489 MB | 0.35 s, +142 MB | none of its own | |
| the same 4.99 million without a long integer (the floor) | 15.0 MB | 2.0 to 2.2 s, +449 MB | 2.2 to 2.5 s, +449 MB | none | |
| 4.99 million long integers in a zip | 0.38 MB, 85 MB of text | 7.1 to 7.8 s, +1,040 MB | with MUST 1 alone 4.8 s, +931 MB; with MUST 2 refused at 0.01 s | the count of values (`json-scan.test.ts`) | |
| 3.08 million long integers, as many as fit in a file | 52.4 MB | 3.8 to 4.9 s, +605 MB | 2.1 to 2.9 s, +565 MB | none | |
| 3 million of them and one Chinese character | 51.0 MB | 3.8 to 4.6 s, +648 MB | 2.3 to 2.7 s, +682 MB | none | |
| 2.48 million of them, each a cell | 52.3 MB | 2.8 to 3.4 s, +300 MB | 2.5 to 2.6 s, +346 MB | none | |
| valid: 125,000 rows of 10 keys, a 19-digit id each | 21.9 MB | 1.6 to 1.9 s, +170 MB | 0.9 to 1.3 s, +110 to 135 MB | row 98,765 digit by digit (`long-integers.test.ts`) | yes, with plain `JSON.parse` |
| MUST 2, input A: 39 CSV files | 0.63 MB, 156 MB of text | 18.9 to 24.3 s, +63 MB, `ok` | 6.9 to 7.7 s, +63 MB, `unpacked_too_large` | the count, 52,428,800 (`attack/any.test.ts`) | yes: 147,571,200 left, not 0 |
| MUST 2, input B: 4 vCard files | 0.75 MB, 193 MB of text | 13.8 to 14.4 s, +150 to 163 MB, `ok` | 3.2 to 3.4 s, +120 MB, `unpacked_too_large` | see the next line | |
| a text of 48 MB in one cell, then four files as in B | 240 MB of text | 10.0 s | under 1 s with making the input, `unpacked_too_large` | 5 s, 250 MB (`whole-files.test.ts`) | yes: "expected 9968 to be less than 5000" |
| CSV: 499 empty fields and `"a"b` in each row, behind the header | 52.4 MB | 4.1 to 5.9 s, `ok` | 1.1 to 1.4 s, `too_many_cells` (`fields`) | 5 s, 100 MB, and the count, 10,000,000 (`csv.test.ts`) | yes: `0 x 1`, not `too_many_cells` |

The worst plain files of each kind, about 50 MB:

| Input | Before | After |
|---|---|---|
| CSV, `"a"b` 41 times a row behind the header | 5.3 to 7.9 s | 5.1 to 5.7 s, refused by `fields` |
| CSV, `"a"b` 499 times a row behind the header | 4.9 to 6.2 s | 4.7 to 6.8 s, refused by `fields` |
| CSV, 207 empty fields a row below the header, one of them `""` | 5.1 to 6.3 s, +78 MB | 4.5 to 6.4 s, `ok` |
| CSV, 250,000 rows of 20 quoted cells (45 MB) | 4.0 to 4.3 s, +241 MB | 4.7 to 5.1 s, +242 MB, `ok` |
| vCard, 217,000 cards of 20 phones (40.6 MB) | 4.2 to 4.6 s, +97 MB | 4.6 to 5.0 s, +97 MB, `ok` |
| vCard, one card of `TEL` with 40 types | 3.3 to 3.5 s | 3.3 to 3.6 s, `ok` |
| JSON, 3.08 million long integers | above | above |

The code for the last four rows of CSV and vCard did not change but for one comparison a row; the differences there are noise of the machine.

What the repairs do **not** reach:
- The review expected the worst of a zip to be that of one plain file after MUST 2. It is not: many short rows cost more a byte. Input A still takes 7 s, and a zip of 34 CSV files with 8.5 million rows `,"a"b` (51 MB of text) takes 7.9 to 10.3 s, as before; it passes neither count.
- The counter ends rows of mostly empty fields early (5.9 s to 1.4 s). Of `"a"b` alone only some 10.4 million fit in 50 MB, so there it refuses the file nearly at its end and saves nothing.
- Long integers in text beyond Latin-1, and 2.5 million long integers that are all cells, cost 5 % and 15 % more memory than with the reviver, and less time.

Other tests seen red with one part taken out: the look for a mark the file holds (3 red), the look for its escaped form (1), the refusal of an integer that begins with a zero (2), marks taken off nested text (3), marks at all (4).

Equality (MUST 1): `long-integers.test.ts` holds 2,000 generated files against a reference with the reviver: long, negative and exponent forms, fractions, `-0`, integers in nested lists and objects, texts that look like such numbers, and texts and keys that hold the very marks the read tries first, plainly and escaped. Besides, once and not kept as a test, the whole result (tables, notices, codes) of the old and the new package was the same for 300,000 generated texts, 174,196 of them with tables.

### 2. The package tests: green, but NOT within 30 s here

`pnpm test packages/intake-files --reporter=default`, last run, exit 0:

```
KIMP10 fixed: 144 of 144
KIMP10 hostile: 200 of 200, 0 over their time, 0 over their memory
KIMP10 damaged: 2000 files, 0 exceptions, 0 over 5 s, 0 over 512 MB (slowest 37 ms, peak 118 MB)
 Test Files  24 passed (24)
      Tests  1088 passed (1088)
   Duration  44.00s
```

Durations: with this step 38.4, 37.4, 41.7 and 44.0 s; the package without this step 35.8, 35.7 and, just before the 44.0, 39.7 s. So the step adds 2 to 4 s (three reads of large files, 2,000 generated files, the 125,000 rows). The run uses 126 s of processor time, 32 s on all 4 CPUs at best. My own tests were cut from 17 to 8 s; no existing test was cut.

### 3. The checks: held

- `node tools/verify.mjs --only typecheck`: `verify: ok in 60.0 s`, exit 0
- `node tools/verify.mjs --only lint`: `verify: ok in 5.3 s`, exit 0
- `node tools/verify.mjs --only check`: `verify: ok in 109.4 s`, exit 0

After these only a comment in `src/limits.ts` changed; typecheck and lint were run again and pass, `check` was not.

### 4. No full `pnpm verify` was run, as the brief says.

## What was built

- MUST 1, way (a): `scanJson` gives where each integer of more than 15 digits begins; `src/long-integers.ts` puts them in the text as strings with a mark, plain `JSON.parse` reads it, and the mark is taken off in `json.ts`. The mark is 8 random characters that the text holds nowhere, checked before use. The noted places are at most `maxCells` and the values directly under a top-level key.
- MUST 2: `text` is 52,428,800, and `surplusFields` counts 10,000,000 fields behind the header (`too_many_cells`, `fields`), since plain files took over 5 s.
- `Pieces` moved from `vcard.ts` to `src/pieces.ts`, since both use it; it now joins in one step.
- Three lines at the end of `docs/DECISIONS.md`.

Rule 14: no search was made. This is the package's own scan and its own limits, nothing standard.

## Tests that were changed

- `test/attack/any.test.ts`: the pinned number, and 53 MB in place of 201 MB for the refused zip: both stricter.
- `test/json-scan.test.ts`: `longIntegers` is a list now, so its length is asked.
- `test/kind.test.ts`: the parsed value holds marked strings, so the marks are taken off before it is compared with the same source.
- `test/budget.test.ts`: the new number and the new count. `test/read-peak.ts` also prints the milliseconds.

Deviations:
- Input B itself has no test: a cheaper zip with the same four vCard files behind a cheap text is used, because reading B costs 3 s in each run. B is measured above.
- `docs/ARCHITECTURE.md` still says 200,000,000 (G13, line 1778) and 200 MB (line 1818), and has no line for the 10,000,000 fields. That section belongs to TIMPRS13b.

Skipped: none.
