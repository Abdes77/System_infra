STATUS: DONE

TKNWS08 · Retrieval: `coreFacts` and `retrieveKnowledge` in `packages/server/src/knowledge/retrieve.ts`, exported from `packages/server/src/knowledge/index.ts` (with the type `KnowledgeFact`). Both read only through `getTenantDb(tenantId)`. The scoring, stop words, intents and display order come from `@erp/knowledge` (`rankFacts`, `searchTerms`, `askedCategories`, `byDisplayOrder`, `PER_INTENT`). Nothing is implemented a second time.

## Done when

- `pnpm verify` exits 0
  - Ran `pnpm verify` (in the background, whole run, no part skipped). The last lines were `verify: pnpm test ok in 672.8 s` and `verify: ok in 672.9 s`, exit 0.
  - An earlier run failed `env-example` because `KNOWLEDGE_KPI` was missing from `.env.example`. I added it with its comment beside `INBOX_KPI`.
- `pnpm test packages/server/test/knowledge/retrieve.test.ts` passes. Output:
  - `KK3 retrieval: expected fact in the first 5 for 36 of 36 questions (100.0 %)`
  - `KK3 retrieval timing over 500 facts: p95 2.9 ms, median 2.2 ms, max 4.1 ms over 50 questions (target 30 ms, checked with KNOWLEDGE_KPI=1)`
  - `Tests 10 passed (10)`, about 4 s.
  - The cases:
    - the share is at least 90 %, over 36 questions (at least 25 required)
    - fields and best match first; both signals lead; a match on the asked category alone; manual facts before website facts
    - nothing to look up gives `[]`
    - `limit`: default 8, 3, 20, 100→20, 0→1, -5→1, 2.7→2; the first n of a larger limit
    - search syntax: `a & b | !c:*`, quotes, backslashes, `)`, `:*`, `<->` and an SQL-injection string give the same answer as their plain words, or `[]`; `roof` stays a prefix
    - archived facts never returned, by both functions
    - tenant B's facts with the same words never returned for tenant A, and B sees only its own
    - `coreFacts`: exact order, stable to the byte, pinned or core only; the cap tenant gives 60 facts, manual and import before website, and keeps the pinned non-core fact
    - timing: 500 active facts, 5 warm-up calls not measured, then 50 measured calls; p95 printed always
- `KNOWLEDGE_KPI=1 pnpm test packages/server/test/knowledge/retrieve.test.ts` passes: `KK3 retrieval timing over 500 facts: p95 3.5 ms, median 2.8 ms, max 5.1 ms over 50 questions (target 30 ms)`, `Tests 10 passed (10)`.
- `pnpm check:licences` passes: `licences ok: 771 packages`.

## Search (rule 14) and port (rule 15)

- No search was done (rule 14): there is nothing generic to search for. The ranking already exists in `@erp/knowledge` `rank.ts` (TKNWS01). The safe tsquery follows the platform's pattern in `packages/records/src/store/search.ts` (quoted words with `:*`).
- Ported from `Abdes77/customer-support` `claude/autobuild` @ `5e75fe36…`:
  - only the two reads of `retriever.ts` (`coreFacts`, `retrieve`), rewritten as plain SQL
  - `FACTS` and the questions of `retriever.db.test.ts`
  - Both have rows in `THIRD_PARTY.md`.

## Deviations

- **The `coreFacts` cap.** When more than 60 facts qualify, the pinned facts are kept first, then the core facts in display order. The kept facts are returned in `byDisplayOrder`. This way a pinned fact of a late category (for example `faq`) is never cut by the cap. The brief does not say which 60 to keep. DECISIONS line added.
- **Word-match rows.** The full-text query reads the best 100 rows by `ts_rank` (the source read 30). The category query reads the first `PER_INTENT` facts of each asked category in display order, per category, with a window function. The source used one `limit` for all asked categories, which let one category take every slot. `rankFacts` gets exactly the rows it may use.
- **Message length.** At most 4,000 characters of the message are read for words and intents. This bounds the regex work.
- **Extra exports from `retrieve.ts`.** Besides the three named exports, `retrieve.ts` also exports the constants `MAX_CORE_FACTS`, `DEFAULT_RETRIEVE_LIMIT` and `MAX_RETRIEVE_LIMIT`, which the test uses. `index.ts` exports exactly `coreFacts`, `retrieveKnowledge` and `KnowledgeFact`.
- **Test data.** The source's 14 facts are kept with origins mixed: three `import`, Skylights `website`, the rest `manual`. Owner is pinned, Chimney sweeping archived. The ordering case "website after manual within a category" for a core category, and the 60 cap, use a separate tenant (`capped`), because the source's only website fact is in `faq`. The question set was written before the first run and was not changed after it. Every question passed on the first run.
- **`.env.example`.** Added `KNOWLEDGE_KPI=` (required by the `env-example` check; rule 8).
- No index is needed beyond 3701's GIN and category indexes. `packages/knowledge/**` and the migrations are unchanged.

## Skipped

- none (no account or live service is involved).

## UI deferred

- none (this step has no screen).
