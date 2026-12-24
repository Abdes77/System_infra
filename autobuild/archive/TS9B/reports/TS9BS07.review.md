# Review of TS9BS07 · Proof: every totals case and generated queries, stored against live

No fault of the product code found. Two small corrections, no test loosened.

## Found and changed

1. **Low, documentation.** The new line in `docs/DECISIONS.md` on the known last-digit difference of an average is right for the sizes it measured, but the limit goes lower for larger averages: from 100,000,000 on it
   starts at 9 decimals (measured in SQL, 50,000 averages each: 0 different with 8 decimals, 3.8 % from 9 on). Added a line at the end of `docs/DECISIONS.md` and made the comment in
   `packages/records/test/rollup/oracle-support.ts` say which sizes it speaks of. The generated comparison stays below the limit (numbers up to 1,000,000 with at most 10 decimals), and records.md §6.7 names no number of decimals.
2. **Trivial, dead code.** `recordAt` in `packages/records/test/rollup/isolation.test.ts` had a parameter nobody passed and a comment that described it wrongly. Removed; the records are the same.

## Checked

- **The comparison is honest.** Stored and live answers are compared exactly; an error other than a refusal is thrown on; only answers with `computedAt` count as comparisons; floors per shape of role and form of question keep the run from going live unseen.
- **More seeds.** A temporary test (removed) ran the same generator over 24 other seeds: 12,033 stored answers, 3,090 live, 2,157 refused, 0 differences (split layout).
- **Faults put in and taken out again** in `packages/records/src/store/rollup/answer.ts`, run against `answer`, `store-rollups`, `oracle` and `isolation`: an amount without a currency put into a money list (the one the builder had not
  tried; `answer-money:` catches it, the generated comparison does not), records without a date let into a range, and the "nothing can match" plan ignored (`oracle:` and tests of `answer.test.ts` catch both).
- **The 25 cases** stand by name in three lists (18, 2, 5) that must equal the frozen table; the live ones must carry the advice `filter`, the refusals equal those of a store without stored totals.
- **Isolation.** Both tenants share type, definition, record ids, values and rollup id. `pollUntil` rejects at once when an assertion throws, so a wrong answer is not retried away. The workers are read from an
  EXPLAIN ANALYZE of the same statement just before the statement that gives the answer, not from the answering run itself. As the builder says, the tenant condition and row-level security are not proven apart.
- **Moved helpers** (`support.ts`, `store-support.ts`) are the old ones; no expectation of `sync.test.ts` or `store-answer.test.ts` changed. No frozen contract file changed, nothing copied from elsewhere.

## Commands after the changes

- `node autobuild/steps/ts9b-checks.mjs cases s07 slow` and `... cases s07 legacy slow`: ok, both.
- `pnpm test:rollups`: exit 0, 632 tests in each layout, 107 s; `TS9B-KT2: 5243 comparisons, 0 differences, 1297 live` in both.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. No full `pnpm verify`, as `autobuild/steps/TS9B-common.md` says for reviewers: no product code changed.
