STATUS: DONE

TWS5S06, the old names read through `readKnowledge`.

`coreFacts` and `retrieveKnowledge` are thin callers of `readKnowledge` with `replyReader`; `knowledge.search` calls it with `searchReader`.
New cases: `packages/server/test/knowledge/old-names-readers.test.ts` (`knowledge.core` off, every value of `ai.sends`, internal fact,
other tenant).

## Done when

1. `Verify: exit 0`: the line at the end of this report (1583 test files passed, 26 skipped; 62655 tests passed, 48 skipped).
2. `pnpm test packages/server/test/knowledge packages/server/test/procedures/knowledge.test.ts packages/server/test/isolation/knowledge.test.ts`:
   `Test Files 14 passed (14)`, `Tests 382 passed (382)`. `old-names.test.ts`, `old-names.recorded.json`, `retrieve.test.ts` and
   `procedures/knowledge.test.ts` are unchanged.
3. `grep -nE "tenant\.knowledge_|to_tsquery|rankFacts" packages/server/src/knowledge/retrieve.ts`: prints nothing (exit 1).
4. `KNOWLEDGE_KPI=1 pnpm test packages/server/test/knowledge/retrieve.test.ts --silent=false --disableConsoleIntercept` (the two flags only
   show the printed reading): `Tests 10 passed (10)`;
   `KK3 retrieval timing over 500 facts: p95 14.4 ms, median 8.9 ms, max 18.5 ms over 50 questions (target 30 ms)`;
   `expected fact in the first 5 for 36 of 36 questions (100.0 %)`.

Reused: `readKnowledge`, `replyReader`, `searchReader` and the limits of `read.ts`.

Deviations:
- The search handler needs the category's narrow type for the contract, so beside the two new imports there is a type import
  `KnowledgeFact` from `retrieve.ts` and one cast in the handler's body.
- The header comment of `procedures/knowledge.ts` still names `retrieve.ts` as the retrieval: the brief allows no change there
  (row TWS5-TWS5S06-1 in `autobuild/FINDINGS.md`).
- The first full `pnpm verify` failed (1,984 s) in one suite outside the track, `isolation/tenant-restore.test.ts`
  (`database "erp_rstcap_…_p" already exists`); it passes alone (10 of 10), row TWS5-TWS5S06-2; the second run passed.

Skipped: none.

Verify: exit 0 in 2079 s
