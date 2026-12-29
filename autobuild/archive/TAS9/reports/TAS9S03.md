STATUS: DONE

TAS9S03 "Readers, text and CSV": `readers.ts`, `limits.ts`, `text.ts` and `table.ts` in `packages/server/src/assistant/files/`, with tests in `packages/server/test/assistant-files/`.

Verify: exit 0 in 1938 s

Rule 14: `csv-parse` 7.0.3 (MIT, already in the catalog) added to `@erp/server` as `catalog:`; no other package searched or added, no file copied. UNSAFE_CHARS (`files/detect.ts`), `normalizeContentType`, `cutPicture` reused; `parseCsv` of `csv-import.ts` knows only commas and was not used; `packages/intake-files` does not exist.

Done when:

1. `pnpm test packages/server/test/assistant-files packages/server/test/knowledge/model.test.ts packages/server/test/files/detect.test.ts`: `Test Files 6 passed (6)`, `Tests 110 passed (110)`.
2. `pnpm check:licences`: `licences ok: 810 packages`. `pnpm install --frozen-lockfile --offline`: `Already up to date`, exit 0.
3. `git diff` of `knowledge/model.ts` and `files/detect.ts`: only `export`. In `detect.ts` the formatter wraps the now longer line, so the existing biome-ignore comment moved down to stay directly above the regular expression; the pattern is unchanged.
4. Full `pnpm verify` on the final files: `Test Files 1580 passed | 26 skipped (1606)`, `Tests 62346 passed | 48 skipped (62394)`, `VERIFY-END exit 0 in 1938 s`. Log: `.tmp/tas9/verify-TAS9S03.log`.

Measured: `KTAS9C text p95 15.03 ms` (1 MB), `KTAS9C text memory 101.3 MB over 144 files`, `KTAS9C picture memory 52.6 MB over 434 pictures`.

Deviations (also in `docs/DECISIONS.md`):

- The CSV parser stops at 50,001 rows (`to`), not 50,000: with 50,000 the rows over would be dropped without `text_cut`.
- The memory test of texts runs its child process with `--expose-gc` and collects after each file. Without it the growth was about 300 MB, although under 20 MB stayed live (V8 collects late on this machine). The 128 MB limit is unchanged; the picture test is untouched.
- The character and line limits count the lines given out (after splitting), each with its line end. A line is cut inside when only empty lines, or none, would remain.
- The "open part" of a quote never closed is measured as the unfinished row, not from the quote itself.
- `kindOf` also answers `table` for the old Excel type and `document` for the old Word, PowerPoint and ODP types.
- CSV line ends are made `\n` on the UTF-8 bytes rather than on the string (same result, less memory). `on_record` builds each line at once instead of keeping the cells.

Skipped: none.
