# Review of TIMPRS01

Three problems found and fixed. None is in what the step does today; the first two would have hurt TIMPRS04.

1. **Medium, trap for the guard scan (`src/saxen.d.ts`).** `saxen` gives attribute values undecoded and names with their
   prefix; `read-excel-file` decodes the values and drops the prefix. Run on workbooks: `<row r="&#51;0">` and
   `<x:row x:r="30">` both give 30 rows. A scan that reads `r` as given would miss `<row r="&#51;000000">`, the attack it is for.
   Changed: the declaration says so, `test/packages.ts` asserts the undecoded value, one line in `docs/DECISIONS.md` for TIMPRS04.
   The prefix is documented only, not asserted.
2. **Low, wrong comment (`src/saxen.d.ts`).** `stop()` was said to end the parse. In a document given in pieces it does not:
   a later `write` still calls listeners and `end` throws "unexpected end of file". Comment corrected, same `docs/DECISIONS.md` line. No test.
3. **Low, hole in a test (`test/imports.test.ts`).** ``import(`@erp/db`)`` with backticks passed the import rule, and the check
   `no-eval` allows it too. The two patterns now accept backticks; one case added to the refused list.

## Commands

- `pnpm verify`: the last run, on the final code, exit 0 in 1162.3 s (50,193 passed, 46 skipped, 0 failed).
- Two runs before it failed:
  - The first at `pnpm check` (`no-eval`), through my own first version of fix 3, which I replaced.
  - The second, on the same code as the last run, by one test: `packages/server/test/isolation/print.test.ts`, case 8 `print.render`,
    timed out at 5,007 ms (limit 5,000). It took 3.1 to 3.2 s in three runs alone and 3.5 s in the builder's full run.
    This step does not touch that code. I changed neither the test nor its limit; it can fail again on a slow machine.
- `timpr-checks.mjs surface`, `bundle`, `shared`, `tests 1` (27 tests): exit 0 on the final code.

## Checked without a finding

- Types, signature, default limits and exports against design 14.1 and 14.2; the dependency fence; the added lines in the shared lists.
- Licence and release date of each new package, of the packages they bring that are new to the lockfile, and of `vcard4`, on the npm
  registry: as `docs/DECISIONS.md` says. The `graceful-fs` override is needed as described (4.2.12 is BlueOak-1.0.0).
- Tried again on small samples: `papaparse` and `csv-parse` on mixed row ends, `chardet` on UTF-16 without a mark and Windows-1251,
  `fflate` and `yauzl` on an entry that declares 10 bytes, the slow `normalize` of `vcf`. All behave as recorded.
- Not repeated: the 400 MB archive, the 3,000,000-row workbook, the encrypted archive, the LibreOffice files, the other vCard packages.
- The stubs `readSource` and `kindOf` are what the brief asks for. No copied code, no secret, no frozen contract file changed.
