# Review of TIMPRS05 (vCard and JSON)

Verify: exit 0 in 1048.2 s

Four problems found and fixed. One cost that stays over the ceilings of TIMPRS07 is described under "Left open".

## Fixed

1. **Serious (lost data): the first card was dropped when white space stood before `BEGIN:VCARD` on its line.** `detect` skips such white space (B4), but the reader did not, so
   `  BEGIN:VCARD` was no beginning: the first card was lost without a notice, and a file of one card was `corrupt`. The reader now starts where the first `BEGIN:VCARD` stands.
   Test: `test/vcard.test.ts`, "reads the first card behind white space".
2. **Serious (memory): every escape of a vCard value was replaced, though the cell is cut.** Only as much is now read as fills the cell and shows that it is cut.
   A 50 MB note of `\n` took 8.4 s and raised the peak by 2,828 MB; now 0.5 s and 54 MB. Test: `test/text-peak.test.ts` (5 million escapes: 625 MB before, 20 MB now, bound 200 MB).
3. **Medium (time and memory): a JSON row, or an object in it, with millions of keys had all its entries listed before `maxColumns` stopped it.** The keys are now counted first.
   The 4.5 million keys of a deeper value are also listed once less, since an empty object is told by its JSON text. Tests: `test/text-peak.test.ts` (1 million keys: 284 MB before, 147 MB now, bound 215 MB).

   | File of about 48 MB | Before | After |
   |---|---|---|
   | one row of 4.5 million keys | 12.0 s, 1,339 MB | 4.1 s, 647 MB |
   | an object in a row, 4.5 million keys | 15.8 s, 1,339 MB | 5.4 s, 647 MB |
   | a deeper value of 4.5 million keys | 10.9 s, 716 MB | 7.0 s, 773 MB |

4. **Minor (missing notice): phone types cut without `cell_cut`** when the types kept so far were exactly `maxCellChars` long. Test: `test/vcard.test.ts`, "notices types and escaped values that are cut".

## Left open

- The three files of the table are still over 512 MB, and two of them over 5 s. `JSON.parse` alone takes 2 s and 620 MB of that, for one object with millions of different keys, which G6 allows
  (under `maxCells`). Only a new rule in the scan, a limit on the keys of one object, would stop them before the parse. The settled details have no such rule, so none was added; TIMPRS07, which measures the
  ceilings, has to know. The JSON cases of the group `heavy` do not hold such a file and pass.
- The step report says five lines were added to `docs/DECISIONS.md`; there are four. Nothing is missing in them.

## Checked

- After the last change: `timpr-checks.mjs tests 5` (814 tests), `frozen`, `surface`, `bundle`, `shared` exit 0; `verify.mjs --only typecheck`, `lint`, `check` exit 0; the full `pnpm verify` exit 0
  (56,398 tests passed, 48 skipped, 0 failed). A first full run was cut off by a usage-limit pause and does not count. The result is copied to `.tmp/timpr-verify-TIMPRS05.json`.
- `status.ts heavy`: the JSON cases pass; `archive-declares-10` and `sheet-400mb-in-archive` fail as before, since zip files have no reader until TIMPRS06.
- vCard: soft breaks, folds, quotes, groups, escapes, charsets (also Shift_JIS with a backslash byte), `AGENT`, cards without an end, limits, notices. Seven hostile or large files of about 45 to 50 MB, the one of item 2 among them;
  the others ended within 2.7 s and 175 MB.
- JSON: the scan always runs before `JSON.parse`; keys only in `Map`s and lists; order of keys that are numbers; long integers; repeated and empty keys; limits before rows are built. 250,000 ordinary rows (38 MB): 2.8 s, 358 MB.
- Tests: the two rows removed from `test/read.test.ts` described the state before this step and are replaced by the cases. No test was weakened. Leaving `vcf` out is allowed by the brief and recorded.
- No frozen file and no frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row. No secret, screen or account is involved.
