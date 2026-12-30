# T15I merge 10: main 287ac68c8 into the track

Merge commit 37ba2e2da, pushed. Parents 01980b64c (the branch with T15IS16) and 287ac68c8; merge base 13d894911, the main of merge 9.
Main brings pull requests 234 (TIMPVG with TIMPVM: Google Sheets, Google and Outlook contacts), 292 (keeper repairs 16) and 295 (TUI05).

## Conflicts (11 files) and how they were joined
- **FINDINGS, KPI_LOG, DECISIONS:** main's block, then ours; the T15I section stays last in DECISIONS. **FABLE_OWED:** our two rows first (they belong to the list above them), then main's two new sections.
- **contract.test.ts:** main's title with `invoicing.core` after `finance.periods`; the key list was joined by git.
- **en.json, ar-XB.json, init.ts, i18n.test.ts:** `invoicing`, then main's `views`; no JSON key twice.
- **cache.ts:** main moved the reads after a write out of `rereadType` into `readAfterWrite`. Main's form is kept and our line (the figures of an invoice are read again) stands in `readAfterWrite`.
- **tools/seed/index.mjs:** a comment only: our text on document tables, then main's paragraph on `nordic`.
- `autobuild/{plan,state}.json`, SPEC, PLAN_REVIEW and steps are ours; other tracks' new files under steps and failed are left out, as in every merge. kpi.json and suites.json are main's, byte for byte.
- Proof by script: for the 19 paths both sides changed, ours + main's - base was counted per line; the only differences are the title, `cache.ts` and one new line in DECISIONS. Every path one side changed is that side's blob.

## Silent repairs
- None in code. One effect of the join in `cache.ts`: a write sent from the offline queue (`offline-app/binding.ts` calls `readAfterWrite`) now has the figures read again too; before, only a direct write did.
- A line `T15I merge 10:` in DECISIONS.

## Looked for, nothing needed
- **Frozen contracts:** main changed none; `contract:record` had nothing to record, so there is no merge line. `frozen --reviewed` ok, 54 files.
- **Migrations:** main brings none; 1520 and 1521 are ours alone, 1519 and 1522 are in no fetched history. Both local databases had nothing to apply.
- **New import rule `blocks-formula-server`:** our code in `packages/blocks` does not break it (`pnpm check`).
- **`createRecord` takes `ValuesPatch`, `errors.ts` keeps `ruleId`, optional `orgUnits` and `useRecordHistory` of the runtime:** ours compiles unchanged.
- **History of a record:** its key is under the record type, so the reads after a posting or a payment reach it.
- **pnpm-lock.yaml:** by install.

## Ran here, on 37ba2e2da
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0.
- vitest, one run: 463 files, 16,191 passed, 1 skipped, 0 failed: api-contract, i18n, server/test/{invoicing,assistant,connectors,intake}, runtime, db tenant-tables, config, blocks standard and contract, tools/{seed,ai,bundle}, tools/test/vitest-projects.
- `t15i-checks balance` ok; `retention` red as expected until T15IS17b (payments; the T12I line of T15IS17).
- For about 12 minutes a second test run went beside it: I started `t15i-checks beside`, which runs tests, by mistake, and stopped it. Its result was not read; it may have left test tenants in the test database.
- NOT run: full verify, K1 to K7, browser suites, server/test/isolation, server-admin, packages/records, the rest of packages/blocks and packages/builder, `beside` of NEEDS.md.

## For the independent reviewer, and doubts
1. `cache.ts`: no test of ours asks for the figures after a write from the offline queue; I judged that by reading.
2. Drafts in `autobuild/side`, by `git apply --check`: T15IS17b fails only in DECISIONS. T15IS16b fails also in the two locales (the place moved). T15IS17 was tried without 16b under it, so its failures in `calculate.ts` and THREAT_MODEL say little.
3. The findings on the briefs in `T15Imerge9.review.md` were not worked through again. NEEDS.md still names an older main; I did not touch it.
