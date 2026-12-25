# TADPS11a review · [free] Useless search words; the port for a fresh text

`refresh-port.ts` is right as built and unchanged. `policies/terms.ts` had two ways to shut out the tenant's own searches; both are mended. TADPS11b needs two additions to its brief (`TADP-F5`).

Reviewed on: Opus

Changed after the full run: packages/server/src/advertising/policies/terms.ts, packages/server/test/advertising/policies/terms.test.ts

## Problems found

1. **High, mended: a blocked word could shut out the campaign's own keywords, the tenant's name and searches that bring leads.** Google and Microsoft take a blocked word as a phrase (Q41.617, Q41.813), so every search that holds it is shut out. The code only asked whether the word equals a keyword. "shoes" was blocked beside the keyword "buy red shoes", "river" beside the brand "Blue River", and "free shoes" beside "free shoes near me" with a lead. A word is now blocked only when it stands, as whole words side by side, in no keyword of the campaign, no brand and no word of the campaign with a lead. This is narrower than the brief's list and agrees with every frozen case; it is in `docs/DECISIONS.md`.
2. **Medium, mended: a brand or keyword was missed when it was written a little differently.** These were blocked although they are the tenant's own:
   - a brand with a space of no width or a soft hyphen in it, on either side
   - "annas shoes" for the brand "Anna's"
   - "ipek" for the Turkish "İpek"
   - "strasse" for the keyword "Straße" (brands already had this)
3. **Low, mended: a sign that turns the direction of text could go into a blocked word**, and so reach the platform or a screen. Words with a character nobody sees, and words of signs alone, are never blocked. The cost: Persian words with a joiner are left alone.
4. **Low, tests: four faults put into the code passed all tests.** They were: the lead check left to the tenant's condition, a line break in only the first of two rows, the rule's `minAgeDays` ignored, and `full` missing once the day's places are used. Each has a test now and fails. A type error in the test file (not covered by `typecheck`) is mended too.
5. **Medium, for TADPS11b, not mendable here (`TADP-F5` in `autobuild/FINDINGS.md`). Its brief needs both points:**
   - A blocked word keeps its spending in the 28 days read on the next three Mondays, and `DayInput` holds only a count. `planTerms` would block it again and the same five words would fill the five places. The reader must leave out words already blocked.
   - The second reading keeps the candidates only, so `planTerms` cannot see a longer word with a lead. The reader must hand those over or drop the candidate.

## Checked, nothing to change

- **The port**: the names and signatures are those of Q41.1319 and stand word for word in TADA's spec; the test compares both.
- **Adding up**: per campaign and word, a lead of 0.2 in any row, broken figures, sums of one id in parts.
- **Privacy**: no text of a word that is not blocked is in a row, a figure or an error; a `bad_input` row has only the id.
- **`results_not_measured`**: `planTerms` gives its own row in DW-08 and DH-10, where the whole day has one, under `stop_waste`. TADPS08b's brief already asks for at most one.
- **Scope, secrets, licences**: no new package, nothing copied, no stub, no frozen contract file and no case changed.

## Commands, after the last code change

- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/terms.test.ts packages/server/test/advertising/refresh-port.test.ts`: 64 passed, ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- `node autobuild/steps/tadp-checks.mjs scope`, `free`, `frozen`, `attacks --step TADPS11a`: exit 0.
- `tsc` over the two test files with a temporary config (removed): no error.
- All tests of `packages/server/test/advertising/policies`: 800 passed, run before the last edit, which changed one type in the test file.
- The full `pnpm verify` was not run (contract section 1). `TADPS11a.verify.json` records the builder's run, which is older than these changes.
