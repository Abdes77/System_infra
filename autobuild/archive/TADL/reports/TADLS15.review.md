# TADLS15 · Licences, acceptance, documents: review

Three minor gaps in the step's documents, all repaired. No code, test or fixture changed. No frozen contract file
changed in the step, no file was copied from elsewhere, and `THIRD_PARTY.md` needs no row.

## Found and repaired

1. **Minor, would mislead a later track** (`docs/ARCHITECTURE.md`, "LinkedIn ads wire"). The section said that
   `build` throws only for an input that breaks the contract. It also throws for inputs the contract allows and
   LinkedIn cannot do (a campaign kind other than `feed`, a place by radius, a video, a landing page over 500
   characters and others). The section now says so and lists them. It also says what is left out of a request
   without an error (negative keywords, `requestId`, all but the first image and texts of an ad, the advertiser data
   of a new account) and that `listIdentities` gives no page names.
2. **Minor, wrong or incomplete statements** (same section). `listIdentities` was missing from the operations that
   can give an empty page with a cursor: it leaves out other roles and brand pages in `parse`. Added, with the known
   limit from the TADLS14 review that page tokens going round over two pages are not noticed. "The others
   `conflict`" holds only when LinkedIn names the bad entry; `setEndDay` sends a batch only for more than one ad group.
3. **Minor, the live check would miss points** (`docs/HUMAN_TODO.md`, line `41-TADL-1`). The "Not confirmed" list of
   the research document has points without a fixture of their own that the line left out. The weightiest: a
   `QUALIFIED_LEAD` rule may accept results and not count them for our LinkedIn campaigns. Added, with the lead-form
   ad's landing page, the age range without a blank, `removed` on a draft, a second `requestIdentity`, the end of the
   lead time range and `retry-after`.

## Checked, without a finding

- The whole diff, and the statements of the new sections against `src`: the operations for which `accountOf` is null
  (run over every build fixture), 23 and 5 operations, 29 notes of which 11 and 151 fixtures of which 36 are
  unconfirmed, the statuses, errors, hashing and `maxResults`.
- "Shared conversion rules are left out": LinkedIn's Conversions API page (`?view=li-lms-2026-11`) says that only
  owned rules come without `conversionOwnershipTypes`, which the wire does not send.
- The build report's numbers against `TADLS15.verify.json` and its log (57,222 passed, 48 skipped), the K6 readings
  against `kpi.json` of the plan commit and of `origin/main`, the version strings named in `docs/HOWTO.md`, the
  decision lines and the gaps in the builder's report.

## Commands run after the changes

- `node autobuild/steps/tadl-checks.mjs` with `tests results-generated.test.ts parse-never-throws.test.ts`
  (1638 tests; `KAD14 28 of 28`, `Plain personal data in a request: 0 of 2400`, `Exceptions of parse: 0 of 5000`),
  `kad14`, `limit`, `contract`, `scope`, `k6`, `docs`, `clean`, `verified TADLS15`, `report`: each ok
- `pnpm check:licences`: ok, 809 packages; the repository is not shallow
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- Not run, as the rules of this track say: the full `pnpm verify` and `pnpm kpi:k6`
