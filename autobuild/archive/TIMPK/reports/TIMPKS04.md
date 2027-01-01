STATUS: DONE

# TIMPKS04 · The dictionaries, English and Swedish

Headers: en 759 (73 concepts), sv 598 (73 concepts)
Verify: exit 0
Verify time: 1553 s

No fixture was opened: nothing under `packages/intake/test/fixtures/` was read, `targets.ts` included. The headers are written
from general knowledge. One caution for KIMP2b: earlier lines of `docs/DECISIONS.md` (TIMPKS02B), read for conventions, quote
a few fixture headers (`Contact date`, `Phone date`, `Stage date`, `Valid until`, `Handled by`), and TIMPKS05's brief names
`Contact date` and `Handled by` too. None of them is listed in a dictionary.

## Done when

1. **`pnpm verify` exits 0**: run in full in the background after the last change to code and documents. End of
   `.tmp/timpk-verify.log`: `verify: ok in 1553.4 s`, `exit 0`.
2. **`dictionary.test.ts` passes**: the step's label check prints `20 tests passed, every label counted`
   (`D1:`, `D2:`, `D3:`, `D4:`, `D5:`, `load:`); `pnpm test packages/intake/`: 9 files, 506 tests passed.
   - at least 60 concepts and none without a header per file: `D1: en …`, `D1: sv …`
   - refusals, on the real files and on made-up bad ones: a header under two concepts (`D2:`), a header with different
     concepts in the two languages without a reason (`D4:`), and also a repeated header, a positional name, an empty concept
   - every concept of the brief's list is in a file: `D1: every fixed concept is in a file`
   - merge, `sv-SE`, unknown (`constructor`, `__proto__` too) and empty languages, frozen result without prototype: `load:`
3. **`Headers:`** and the statement on the fixtures: above.

The other checks (typecheck, lint, check, the 60-concept count, the browser bundle with esbuild, the file list) exit 0. The two
checks that read this report could not be run before it was written.

## Notes for later steps

- `test/language-differences.json` is `{}`: no listed header differs between the languages. The test also refuses a reason that
  is not needed, so TIMPKS09 adds a line only together with the header.
- `headerKey` in `src/dictionary.ts` (internal, not exported from `index.ts`) is D1's equality; it gives the same as
  TIMPKS05's `normalizeHeader` with the spaces removed.
- `%` disappears in D1's equality: `Discount %` is the header `Discount`. `VAT`, `Moms` and `Tax` are left out for that reason,
  `Discount` and `Rabatt` are listed because the concept has no other usual header.

Deviations: none. One concept beyond the list, `record.end_at` (`End date`, `Slutdatum`), as the brief allows; reason in
`docs/DECISIONS.md`.

Existing code (rule 14): not searched; the word lists are specific to this package's concepts and the loader is small glue.

Skipped: none
