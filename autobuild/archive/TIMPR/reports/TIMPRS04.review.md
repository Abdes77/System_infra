# Review of TIMPRS04 (Excel)

Verify: exit 0 in 1587.2 s

One problem found, in four places, and fixed: small workbooks could still take 500 to 1,000 MB. No wrong result was found in the reading of cells, dates or limits.

## Fixed

1. **Serious (memory): what the reader kept of a part held the whole XML around it.** V8 keeps a long text alive for any slice of 13 characters or more, so a few short texts with long comments
   between them kept every piece of the XML; one `€` in a piece doubles it. TIMPRS07 allows 512 MB for a hostile file. Peak raised, measured in a process of its own:

   | Workbook (file size) | Before | After |
   |---|---|---|
   | short shared texts far apart (1.0 MB) | 1,023 MB | 56 MB |
   | text cells far apart (about 1 MB) | 695 MB | 56 MB |
   | short number formats far apart (1.1 MB) | 748 MB | 54 MB |
   | number formats of 1 MB each (0.5 MB) | 500 MB | 68 MB |
   | sheet names of 1 MB each (0.6 MB) | 520 MB | 132 MB |
   | relationship targets of 1 MB each (0.6 MB) | 523 MB | 5 MB |

   Texts, codes, names and ids that outlive their piece are now copies (`ownText` in `src/cells.ts`). Codes over 255 characters are not kept, sheet names are cut when read, and an id or part name over 2,000 characters is `corrupt`.
2. **Serious (memory): a comment after each character of a text** (0.2 MB of file) cost 32 bytes for each: 561 MB, now 61 MB. A text is joined up to 1,048,576 characters, still far over `maxCellChars`, so it is cut and noticed as before.
3. **Serious (memory): open elements with long names, or long comments between them**: 491 and 1,019 MB, now 158 and 286 MB. The XML that open elements keep is counted, and over 134,217,728 characters is `corrupt`.

A valid workbook is not worse: 250,000 rows by 20 columns, mixed, takes 15.0 to 15.6 s (14.8 to 15.0 before) and raises the peak by 373 to 416 MB (431 to 445 before).

Tests added to `test/xlsx.test.ts`: four workbooks under the existing 200 MB bound and one for the long part name. All five fail without the change they prove. Two lines added to `docs/DECISIONS.md`.

## Not changed, for later steps

- **TIMPRS07, memory:** 5,100 different shared texts of 100,001 characters (510 MB of XML in a small file) still raise the peak by 540 MB, though no cell names them. A valid file may give out as many characters
  (`maxUnpackedBytes`, G7), so no limit of the design refuses it; it is over the 512 MB that step measures.
- **TIMPRS07, time:** the slow files the builder names (13 to 17 s for tens of millions of cells or rows without a value) were not measured again. They are over the 5 s of that step and need a limit from the plan.
- A value stored in a covered cell of a merge is given like any other. D4 can also be read as "drop it"; the choice is now in `docs/DECISIONS.md`.

## Checked

- Read: the whole diff, the design 14.1 and 14.2, `TIMPR-DETAILS.md` A, D and G, the cases, and the parser code of `saxen` the scan relies on.
- Row and column numbers, limits before memory, order of the budget calls, DOCTYPE in any encoding, faults and CRC through `pieces`, no text of `<f>` in a result; 35 number format codes tried by hand.
- Rule 14: `numfmt` is MIT without dependencies, pinned and in `test/packages.ts`; nothing was copied, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.
- After the last change: `timpr-checks.mjs tests 4` (664 tests pass), `frozen`, `surface`, `bundle`, `shared`: ok. In the full run 56,248 of 56,296 tests passed, 0 failed, 48 were skipped. `--only lint` and `--only check` ran
  alone before the last edit of one test; the full run covers them after it. The result is copied to `.tmp/timpr-verify-TIMPRS04.json`.
