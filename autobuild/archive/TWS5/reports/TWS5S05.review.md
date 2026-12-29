# TWS5S05: review

One problem found and fixed. No leak found.

1. Minor (merge risk, and a claim in the report that did not hold): the brief puts the new exports of `packages/server/src/knowledge/index.ts`
   behind the file's last line, because TKNW2 adds in the middle. They stood in the middle, between `crawl.ts` and `retrieve.ts`, while the step's
   report says "at the end". Moved to the end, behind the comment line. The comment stands between blank lines, so that the import
   sorting of Biome does not mix the two groups again. The same names are exported; no behaviour changed, so no new test.

Checked, nothing to change:
- Audience: each of the three conditions of `read.ts` taken out in turn, `read.test.ts` run each time, the file put back (compared byte by byte):
  the facts statement 6 cases failed, the count 3, the public digest 4.
- What a public reader can learn of internal facts: the rank, the places in a limit and the order come from allowed rows only. The revision
  holds `public`, the digest of public facts, profile, pictures, website and pages; neither the setting, the withheld number nor the internal
  digest. `withheld` does not depend on the ask.
- Every present writer of `knowledge_items` and `knowledge_profile` raises `version` and sets `updated_at`, so the digests see each change.
- Order of the checks (reader, feature, setting), one `db.read`, the state query first, at most three queries, bound parameters, only the words of
  `searchTerms` in `to_tsquery`, archived facts and hidden pictures never selected, a hidden or missing logo left out.
- The search and core SQL against `retrieve.ts`; the types against the contract of `TWS5-common.md`; the names that must not be exported;
  the `THIRD_PARTY.md` row; the lines in `docs/DECISIONS.md`. No frozen contract file changed.

Run after the fix: `pnpm test packages/server/test/knowledge`: 11 files, 347 tests passed (32 s). `node tools/verify.mjs --only typecheck`,
`--only lint`, `--only check`: exit 0 each. The full `pnpm verify` was not run again (`TWS5-common.md`: a reviewer runs these instead); the
step's own log ends with `exit 0 in 1897 s`, from before this fix.
