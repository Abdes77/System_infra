# Review of TIMPRS06 (zip bundles)

Verify: exit 0 in 1162.9 s

Four problems found and fixed. Two costs that stay over the 5 s of TIMPRS07 need a settled number and are described under "Left open".

## Fixed

1. **Serious (time, and a valid file refused): an archive inside that is no workbook was listed whole.** `zip.ts` opened every inner archive whose bytes hold the text `[Content_Types].xml`.
   A zip of stored Office documents holds that text too, so an `attachments.zip` with over 2,000 documents could refuse the whole export as `too_many_entries`; so could a document with an overlap.
   It also cost time: a 971 kB file of 1,999 such archives with 2,000 entries each took 24.0 s; now 0.9 s.
   Now `lookAt` in `archive.ts` finds that one part by its name in the directory and reads its first 1,000,000 bytes with the unpacking that was there. Nothing else is listed, and only a workbook is opened, once instead of twice.
   This replaces the deviation the step report names. Test: `zip.test.ts`, "counts no entry of an archive inside that is no workbook, and looks for no overlap".
2. **Medium (limit): what was looked at in an archive inside was not taken from the budget**, up to 1 MB for each of 1,999 entries. It is now, when the archive is no workbook; a workbook takes those bytes when it is opened, once.
   Tests: "takes what it looked at in an archive inside from the budget", "takes the bytes of a workbook inside once packed and once unpacked" (exact at the limit, refused one byte below).
3. **Medium (memory): the path of an entry was put before the names of all sheets of a workbook at once.** A 156 kB file (a path of 65,000 characters, 1,900 sheets) raised the peak by 155 MB; now 13 MB.
   Test: `text-peak.test.ts`, "holds a long path in a zip once, however many sheets the workbook has" (bound 80 MB).
4. **Minor: in `<name>: <code>` a path of nearly 200 characters or more cut the code off.** The path is now cut and the code stays (A6 and F3 both hold). Test: "keeps the reason behind a path longer than a notice".

One line in `docs/DECISIONS.md` records the change of items 1, 2 and 4.

## Left open (for TIMPRS07; the settled details have no rule, so none was added)

- **Entries of workbooks inside are counted for each archive only (G1).** 1,999 entries that are each a workbook of 2,000 parts and then fail are 4 million entries: a 1.1 MB file takes 23.4 s, one with real local headers (11 MB) 17.9 s, both 'ok' with one table.
  Proposal: a fixed number for the entries of a whole read, beside `maxEntries` for each archive.
- **JSON values are counted for each entry only (G6).** 50 entries of 4.9 million values each, none of them a table (`unknown_format`), take 7.7 s and a peak of 443 MB from a 1.9 MB file.
  Proposal: count the values of the scan over the whole read, as G8 does for the elements of workbooks.

## Checked

- After the last change: `timpr-checks.mjs tests 6` (884 tests), `frozen`, `surface`, `bundle`, `shared` exit 0; `verify.mjs --only typecheck`, `lint`, `check` exit 0; the full `pnpm verify` exit 0 at the first run
  (63,136 passed, 48 skipped, 0 failed). The result is copied to `.tmp/timpr-verify-TIMPRS06.json`.
- `status.ts heavy`: all 16 cases give their code, the two zip cases included (their time and memory are measured by TIMPRS07).
- 4,800 randomly damaged copies of the committed zip files: no exception, no unhandled rejection, slowest 9 ms.
- Read: which faults refuse the whole file and which one entry; the end code without a table; the budget shared with workbooks; a look at the beginning (stored, packed, lying and empty entries, compound files, UTF-16);
  empty and odd names; notices kept apart and added up; the `mimetype` change in `detect.ts`; `prefix` in the JSON, Excel and vCard readers.
- `imports.test.ts` refuses all six modules of the brief, and `node:fs/promises`. No trace of the stub is left in `src`.
- The duplicates of `csv-parse` taken out of `pnpm-workspace.yaml` and `tools/checks/pins.mjs` were this track's own; one of each stays. The brief says lines are only added there, but pnpm could not run otherwise.
- No test was weakened. No frozen file and no frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row. No new package, secret, screen or account.
