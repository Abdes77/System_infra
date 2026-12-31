# TIMPRS13r: review of the repairs of TIMPRS13a and TIMPRS13b

Reviewed: `git diff 76e3100f 1b0925d79`. All nine findings are repaired or documented. The review found one new fault that the repairs had brought in, one gap (stored workbooks), and took the two decisions of the brief; a fifth change (`\:`) came from the coordinator during the review. All are in the working tree.

Verify: exit 0 in 1551.2 s

(`pnpm verify`, 24 December 2026, 1,600 test files and 63,426 tests passed, 26 files and 48 tests skipped as set up in the repository; no file changed after it began but this report. Its typecheck took 0.5 s because an earlier run on the same sources was in the cache of `turbo`.)

## Problems found and what was changed

| # | How serious | Problem | Change | Test, seen red without it |
|---|---|---|---|---|
| 1 | should: a valid file was refused | With `text` at 52,428,800, the 64 kB sample a vCard's encoding is guessed from was counted a second time. A vCard file of exactly 52,428,800 bytes with one value to guess was read at 76e3100f and was `unpacked_too_large` after TIMPRS13a. In the same way the beginning of a UTF-16 file in a zip was counted twice. | `decodeText(..., isLook)`: what is only looked at takes nothing (`text.ts`, `vcard.ts`, `zip.ts`, `detect.ts`) | `vcard.test.ts` "may be as large as maxBytes ..."; `attack/any.test.ts` "are counted once ..." |
| 2 | decided in the brief | The text files of a zip had 52,428,800 bytes whatever `maxBytes` was | The bound is `maxBytes` itself; code `unpacked_too_large`, `detail` `text`, default unchanged. No frozen case and no line of 14.2 speaks against it | `attack/any.test.ts` "are read up to a lower maxBytes too", at the number and one above |
| 3 | decided in the brief | KOI8-R, Macintosh and the IBM code pages were guessed | Every charset `iconv-lite` knows as one byte a character that keeps ASCII is back, by all its names there; also three lost names of the listed Asian ones. No reason against it was found: of these only ARMSCII-8 gives ASCII for a high byte, and only `( ) , - .`. Out stay UTF-7, UTF-7-IMAP, UTF-32, CESU-8, `hex`, `base64`, `binary`, `ucs2`, and cp864, VISCII, TCVN, ISO646-JP and -CN, which change ASCII | `vcard.test.ts`: 12 rows with bytes from Python's codecs, and one test over the whole table of `iconv-lite` |
| 4 | should | A workbook of stored parts was one stretch: 1.5 s for 499,000 numbers, and 1.0 to 1.2 s for 200 short sheets | `textOf` in `xml.ts` gives way before each piece of 65,536 bytes; now 0.07 and 0.03 s, total time the same. So no `TIMPR-F4` in `FINDINGS.md` | `stretch.test.ts`, two workbooks |
| 5 | should; sent by the coordinator | `URL:http\://www.acme.example` of old Apple exports kept its backslash | `unescaped` in `vcard.ts` takes `\:` too. `apple-icloud-contacts.md` 2.5 and its rule 7 name no other character. `a\\:b` gives `a\:b`; the other escapes are as they were. No frozen case or fixture holds a `\:` | `vcard.test.ts` "reads ... without the backslash of an escape", 2 of 5 red without it; the other 3 hold what must not change |

Changed test: the 15 names "taken for no charset" in `vcard.test.ts` no longer have `cp437` and `macintosh`, which decision 3 puts back; `cp864`, `VISCII` and `ISO646-JP` are there instead. `budget.test.ts`: `text` follows `maxBytes` (6 left of 10, not 52,428,796). Nothing was loosened.

## The nine findings

| Finding | State | What was run to see it |
|---|---|---|
| MUST 1, long integers | repaired | Times below. 19-digit ids read digit by digit: as a cell, in a cell's nested text, as a key, negative, in a zip: the same as before the repairs. Without the look for a mark the file holds: red |
| MUST 2, text in a zip | repaired, bound now by `maxBytes` | Inputs A and B and the zip of 8.5 million rows, below; both new counts and the text bound at the number and one above |
| SHOULD 3, giving way | repaired, now also for stored workbooks | Longest stretch measured below; the pauses of CSV, vCard, zip and XML taken out one by one: each red |
| SHOULD 4, guidance for the caller | documented | Section 6j read against the code; the server's limits measured again for the zips and stored workbooks |
| SHOULD 5, exact rows | repaired | The zip of 39 files below; rows widened at the end by `push` again: red. The exact `new Array` of a kept row was not taken out on its own here |
| SHOULD 6, protections without a test | repaired | `checkText`, both refusals of a DOCTYPE and `maxColumns` taken out one by one: each red, none hangs (`maxColumns` ends after 42 s by its time limit) |
| SHOULD 7, charsets | repaired, list widened (3 above) | The whole table of `iconv-lite` listed and tried |
| SHOULD 8, long comment | documented, `TIMPR-F3` | The line read; its figures were not measured again |
| SHOULD 9, what the caller must do | documented | Read against the code. Added: the bytes given must not change during a read |

## Measured

Node 22.24, 4 CPUs, each read in a process of its own, the range of two runs. "Before" is 76e3100f, "after" the working tree. The builders' figures were 10 to 20 % lower in places; the machine's speed moves by that much.

| Input | Before | After | Longest stretch before, after |
|---|---|---|---|
| A, zip of 39 CSV files | 24.1 to 27.6 s, +55 MB, ok | 8.3 to 8.6 s, +121 MB, `unpacked_too_large` | 1.0, 0.1 s |
| B, zip of 4 vCard files | 14.0 to 14.4 s, +164 MB, ok | 3.7 to 4.0 s, +122 MB, `unpacked_too_large` | 4.4, 0.5 s |
| 4.99 million `{}` and a long integer | 15.0 to 17.2 s, +1,475 MB | 2.2 to 2.3 s, +456 MB | all of it |
| the same in a zip | 13.9 to 16.2 s, +1,503 MB | 2.3 to 2.8 s, +486 MB | nearly all of it |
| 4.99 million `[]` and a long integer | 6.0 to 6.2 s, +644 MB | 1.5 to 1.9 s, +344 MB | all of it |
| the same in a zip | 6.3 to 7.2 s, +635 MB | 1.6 to 2.1 s, +373 MB | nearly all of it |
| zip of 8.5 million rows `,"a"b` | 8.8 to 10.8 s, +53 MB, ok | 5.5 to 6.3 s, +51 MB, `too_many_rows` | 0.4, 0.1 s |
| zip of 39 one-column CSV files | 3.5 to 3.8 s, +1,022 MB | 3.9 to 4.6 s, +390 MB, both `too_many_cells` | 0.25, 0.07 s |
| valid: 125,000 rows with a 19-digit id | 1.8 to 2.0 s, +158 MB | 1.0 to 1.1 s, +82 MB | all of it |

With the server's limits of section 6j the slowest zip of text found (44 CSV files, 25 MB of text) takes 4.1 to 4.6 s, +50 MB, longest stretch 0.06 s. The 5 to 7 s before were for 52 MB of text.

## Whether results changed

- 100,000 generated files (JSON with long integers everywhere, texts and keys like the mark, plain and escaped; CSV; vCard; zips; some with low limits) and 327 cases of the package's own: the old and the new package gave the same whole result, notices and their order included, in every one. In about 49,000 of them the first marks tried were in the file and another was taken. This ran before change 5, which alters results on purpose for `\:`; no generated file held one.
- Two reads at once, with a third of another file: the same as alone, for CSV, vCard, JSON, zips and workbooks, stored and packed.
- Bytes overwritten after a read began: CSV, vCard and JSON give the same result, since they are decoded before the first pause; a zip or a workbook is `corrupt`, as before the repairs. Design 14.2 says nothing of it; the line is in section 6j now.
- An error after a pause (too many columns or rows late in a CSV file, in a zip, in a vCard file) comes out as the same typed result as before.
- Limits at the number and one above: 5,000,000 rows and the text bound (default and 26,214,400) on real files, 10,000,000 fields by the package's own test. Files 14.2 allows that are refused since the repairs: text files of a zip that are more than `maxBytes` together, over 5,000,000 rows without a value kept, over 10,000,000 fields behind the header. All are deviation 8 of `TIMPR-DETAILS.md`. The one that is not, problem 1, is repaired.

## Checks

- `pnpm test packages/intake-files --reporter=default`: exit 0, 1,174 tests in 25 files, 43.5 s; KIMP10 144 of 144, 200 of 200, 2,000 damaged with 0 failures.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Documents corrected: section 6j of `docs/ARCHITECTURE.md`, the TIMPR section of `docs/BUILD_REPORT.md`, five lines at the end of `docs/DECISIONS.md`.
- No frozen contract file and none of the frozen fixtures, cases and makers changed. No file was copied; nothing for `THIRD_PARTY.md`.

## Left as it is

- `autobuild/archive/TIMPR/steps/TIMPR-DETAILS.md` may not be changed here. G13 and deviation 8 still give the text bound as a fixed 52,428,800 (now `maxBytes`), and E2 does not name `\:`. `docs/DECISIONS.md` has both.
- `docs/HOWTO.md` says the package's tests stay near 30 s alone; here they take 43 s.
- JSON does not give way (up to 0.9 s with the server's limits, by the figures of TIMPRS13b). It is documented in section 6j.
