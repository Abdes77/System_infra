STATUS: DONE

# TWS5S01: today's answers of coreFacts, retrieveKnowledge and knowledge.search recorded

Built on the work of the earlier attempt (already in the working tree). No product code changed.

- `packages/server/test/knowledge/support.ts`: `seedFacts(t, facts)`, the function `seed` of `retrieve.test.ts` moved unchanged.
  `knowledgeTenant()` also takes a number of further members and returns `host`, `email`, `memberEmails`.
- `packages/server/test/knowledge/retrieve.test.ts`: imports `seedFacts`; no case or assertion changed.
- `packages/server/test/knowledge/old-names.test.ts` and `old-names.recorded.json`: 126 recorded cases.

Changed in this attempt: a run of small changes of the retrieval code showed cases the recording could not see (the id tie
break of `coreFacts` and of the asked categories, position in both, a maximum of 21, 99 match rows, ordering matches without
rank). The fixture of the capped tenant was extended (services positions fall and tie five to a position, two rows are
rewritten after seeding, one better "zinc" match, one case with limit 100) and the recording written again from the untouched
code.

## Done when

1. `Verify: exit 0`: see the last section.

2. The two test files pass twice in a row without `KNOWLEDGE_RECORD`.
   `pnpm test packages/server/test/knowledge/old-names.test.ts packages/server/test/knowledge/retrieve.test.ts`
   - run 1: `Test Files  2 passed (2)`, `Tests  138 passed (138)`
   - run 2: `Test Files  2 passed (2)`, `Tests  138 passed (138)`

3. At least 60 cases. The `node -e` command of the brief exits 0; the recording holds 126 keys, exactly
   the cases the test runs (the key list is asserted equal to the cases run).

4. `git diff --name-only HEAD -- 'packages/*/src/*' apps tools` prints nothing.

5. Line of `retrieve.ts` changed for a moment: in `coreFacts`,
   `order by pinned desc, array_position($3::text[], category), origin = 'website', position, id`, with `origin = 'website', `
   dropped. The test failed (`Tests  1 failed | 127 passed (128)`). The line was put back; `git diff` on `src` is empty.

The recording is of today's code: it was written with
`KNOWLEDGE_RECORD=1 pnpm test packages/server/test/knowledge/old-names.test.ts` with `packages/*/src` equal to HEAD, and a
second writing gave a byte-identical file (`cmp`).

Further changes tried one at a time against the final recording, each restored; all 35 made a case fail: the order and tie
breaks of the three queries, the archived and pinned filters, `MAX_CORE_FACTS` 59 and 61, the default limit 7 and 9, the
maximum 19 and 21, `MATCH_ROWS` 99 and 101, `MAX_QUERY_CHARS` 3999 and 4001, the limit clamp, prefix and any-word search,
dropped and reordered keys of `coreFacts` and `retrieveKnowledge`, and two changes of the `knowledge.search` handler (limit
ignored, `content` dropped).

Other gate checks: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` each exit 0.

## Reused

The `seed` function of `retrieve.test.ts`, `FACTS` and `QUESTIONS` of `retrieval-set.ts`, `seedTenant`, `signInAs`, `testApp`,
`knowledgeTenant`, the CRM template seeding helpers. No new dependency; nothing generic to search for.

## Deviations

- The recording holds more than the brief lists: 110 equal word matches and one better match in the capped tenant, which is
  also asked through `retrieveKnowledge` and `knowledge.search`, and questions about archived facts.
- The capped tenant's facts of index 10 and 60 are updated with `set title = title` after seeding, so that only the id in a query decides
  the two tied cuts.
- `KNOWLEDGE_RECORD` is listed in `.env.example`.
- Recorded in `docs/DECISIONS.md` (line `TWS5S01:`).

## Skipped

None.

Verify: exit 0 in 1782 s

(`.tmp/TWS5S01-verify.log`: `Test Files  1576 passed | 26 skipped (1602)`, `Tests  62379 passed | 48 skipped (62427)`.)
