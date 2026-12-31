# Review of TIMPRS08

Four holes found in the readers and repaired, one of them of severity high. The slow test the coordinator reported is repaired. No finding of severity high is open.
Severity as in the builder's report. Times are one read in a process of its own on this machine (4 CPUs).

## Problems found in the readers

| # | Severity | File that shows it | Before | Repair | After | Test |
|---|---|---|---|---|---|---|
| 1 | high | zip of 1,990 archives whose `[Content_Types].xml` is 64 kB of bytes beyond ASCII (4.2 MB) | 42.8 s | each got a budget, and so a full guess of the encoding, of its own; the words looked for are ASCII, so nothing is guessed (`detect.ts`, `zip.ts`) | 0.7 s | `attack/any`: "is told from a workbook without guessing an encoding", "is a workbook when that part says so in utf8 / utf16le" |
| 2 | medium to high | zip of 1,990 JSON files of 64 kB, not UTF-8, that give no table (2.8 to 4.7 MB) | 13.0 to 16.5 s | the builder's finding 10 was only half closed: 250 whole samples at 0.5 us a byte are 8 s. Now the bytes that went into guesses are counted: 65,536 of a file for 25 whole samples, 4,096 for 200 files more, then 1,024 (`limits.ts`, `text.ts`) | 3.9 to 4.5 s | `attack/text`: "is guessed from less of a file the more bytes were looked at" |
| 3 | medium | xlsx, 10 million `<numFmt>` of one number (1.8 MB) | 6.7 s | only different numbers were counted; now the first 100,000 are read (`xlsx-formats.ts`) | 2.9 s | `attack/workbook`: "reads 100,000 formats, whatever their numbers" |
| 4 | medium | xlsx, 360 MB of `<` in attribute values (0.4 MB) | 6.7 s | the parser began the tag again at each piece and none of it was counted; 4 characters read again are 1 step (`xml.ts`) | 3.1 s, `too_many_cells` (`steps`) | `attack/workbook`: "counts what the parser reads again" |

Lines for all of these are in the TIMPR section of `docs/DECISIONS.md`. Repair 2 replaces the "250 times" of the builder's line there. It refuses nothing, but in a zip with more than 25 large files that are not UTF-8, the later ones are guessed from 4 kB instead of 64 kB.
12,000 damaged copies read by the code before and after this review gave the same results. 20,000 damaged copies of one more seed (777): 0 bad, slowest 26 ms, peak 140 MB.

## The slow test: `xlsx.test.ts`, "stays within ... MB for ..."

Cause of "short codes of formats far apart": of 1.9 s, 0.9 s went into building the input (the same 64 kB filler packed 4,000 times) and 1.0 s into the child process. The read has no single slow place.

1. **By cause:** the filler is packed once. That gave 1.2 s alone, but still up to 4.3 s under load, with two other cases of the group at 4.0 and 4.5 s. So step 2 was needed.
2. **Smaller input, bound in proportion** (line in `docs/DECISIONS.md`): four cases (shared texts far apart, codes far apart, a comment after each character, 100 million shared texts) read half as much against 100 MB in place of 200 MB. The last of them does so by `maxCells: 2_500_000`, its file is the same.
   "Open elements with long names" keeps its 200 MB; most of each tag is now an attribute value, which the parser passes faster than a name, and there are 300 tags in place of 450.

No time limit was raised, nothing is retried, skipped or dropped. Seconds, lowest to highest of 5 runs; load = 8 endless `node` loops on the 4 CPUs, which gives the coordinator's figures for the code before (4 loops gave 2.9 to 3.4 s):

| Case | Alone before | Alone after | Load before | Load after |
|---|---|---|---|---|
| short codes of formats far apart | 1.73 to 1.86 | 0.66 to 0.80 | 4.62 to 5.69, 3 of 5 red | 1.48 to 2.96 |
| short shared texts far apart | not noted; 1.09 to 1.21 after step 1, which left it as it was | 0.62 to 0.71 | 2.75 to 3.91 | 1.60 to 2.34 |
| a text with a comment after each character | 1.09 to 1.14 | 0.72 to 0.79 | 2.34 to 3.28 | 1.57 to 2.41 |
| open elements with long names | 1.04 to 1.05 | 0.68 to 0.78 | 2.43 to 3.96 | 1.48 to 2.44 |
| 100 million shared texts without a letter | not noted; 0.85 to 0.89 after step 1 | 0.55 to 0.74 | 1.72 to 2.36 | 1.24 to 2.00 |
| a tag with `<` in a value now and then | not noted; 0.76 to 0.78 after step 1 | 0.76 to 0.81 | 1.49 to 1.99 | 1.85 to 2.91 |
| the other four | 0.15 to 0.25 after step 1 | 0.14 to 0.25 | 0.34 to 0.81 | 0.37 to 0.84 |

Inside the package's whole run "short codes" took 2.4 s before and 1.2 s after; with 4 loops beside the whole run it failed at 5.1 s before. The target (under 2 s alone, under 4 s under load) is met by all ten.

**Faults planted, seen and taken out again:**

- The reader holds each part whole: red are shared texts, codes and open elements. The others stay green: their part is too small to pass the bound when held, or is refused first.
- The protection of each case taken out: red are a text of 100 MB (217 MB), 100 million shared texts (833), shared texts (293), codes (293), a comment after each character (177), open elements (317). With the protection these rise by 33, 72, 43, 43, 54 and 158 MB.
- Not shown red by any fault I planted: the two rows far down and the two tags of millions of attributes. I did not change those four, apart from the order of their fields.

## The next slowest tests of the package

| Test | Limit | Before | After |
|---|---|---|---|
| `attack/text`: a charset that is none, asked a million times | 5 s | 1.7 s; 2.9 s with 4 loops | under 0.1 s. It relied on the 5 s; now it asserts that `encodingExists` is not asked for such a name, and is red with the old look-up |
| `csv`: 4,000 texts of quotes and separators | 5 s | 1.2 s; 2.2 s with 4 loops, 3.6 s with 8 | two tests of 2,000 texts with a seed each, both under 0.9 s |
| `costs`: 5,000,000 cells, 5,000,000 rows | 60 s, as before | 4.2 and 2.5 s | not changed |
| `limits`: three with 100 to 300 MB of text | 60 s, as before | 1.5 to 1.9 s | not changed |
| `kimp10`: both | 120 s, as before | 9.0 and 4.9 s | not changed |

In the last whole run every other test took 1.4 s or less.

## Checks, on the final code

- `pnpm verify`: exit 0 in 1188 s, 63,327 tests pass, 48 skipped. One number in a test of mine (`attack/text`) was corrected while it ran; the runs below came after it.
- Package suite alone: 24.4 s, 1,075 tests pass.
- `timpr-checks.mjs tests 7`: exit 0 (fixed 144 of 144, hostile 200 of 200, damaged 2,000, slowest 25 ms, peak 118 MB). `frozen`, `surface`, `bundle`, `shared`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.

## Checked without a finding

- The new code of the step line by line: shortened CSV fields, long texts beside the rows, buffers of an unpacked entry (no unwritten memory can come out), line ends, the number pattern, the order in which limits are taken.
- 60 more hostile files in the scratch folder: texts of a zip that give no table, quotes, folded lines, parameters, escapes, long keys, entities, closing tags, references.
- G12 with its tests at the number and one above; the row in `autobuild/FABLE_OWED.md`; the lines removed from tests since TIMPRS02b: none loosened. Nothing was copied, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.

## Left open

- **low:** 200 MB of `TEL;TYPE=a,a,a...` in a zip takes 5.7 s. It is linear and at the limit for text.
- **low:** a workbook of 249,000 rows of 20 cells with a style, a reference and a different shared text with `&` in every cell is refused by the 80,000,000 steps (it needs some 88 million), though `maxCells` allows it. Without the `&` it needs some 68 million by my count. Raising the number would let hostile files take longer again.
- **low:** `maxUnpackedBytes` now also bounds the cells of a JSON file that is in no zip. A caller who lowers it far below the size of the file gets `unpacked_too_large`. It is in `docs/DECISIONS.md`; TIMPS should know it.
- What the builder's report leaves open stands as it is there.
- `autobuild/state.json` was already changed when the review began and was not touched.
