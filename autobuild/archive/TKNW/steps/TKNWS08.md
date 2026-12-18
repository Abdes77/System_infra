# TKNWS08 · Retrieval

## Outcome

Any module can ask for a tenant's facts in two ways, the interface of design part 37 section 10
that TKNW2 (AI answers) and later modules build on, both reading only through
`getTenantDb(tenantId)`:

- `coreFacts(tenantId): Promise<KnowledgeFact[]>` — the pinned facts and the facts of
  `CORE_CATEGORIES` (`@erp/knowledge`), not archived, in `byDisplayOrder` (category rank, manual
  and import before website, position, id), at most 60; the same rows always give the same list.
- `retrieveKnowledge(tenantId, query: string, { limit = 8 } = {}): Promise<{ id, category, title,
  content }[]>` — at most 20 (`limit` clamped to 1..20). Two signals, as the source's retriever:
  PostgreSQL full text over the stored `search` column (`simple` configuration, the GIN index of
  3701): the words of `searchTerms(query)` (`@erp/knowledge`) as a prefix query
  `to_tsquery('simple', 'w1:* | w2:* …')` built only from those words (no user syntax reaches the
  parser), ranked with `ts_rank`; and the facts of the categories `askedCategories(query)` names.
  Both queries return `RankRow`s (`{ id, category, origin, position, rank? }`) and
  `rankFacts(matches, intent, asked, limit)` of `@erp/knowledge` orders them (it already holds the
  source's `INTENT_BONUS`, `PER_INTENT` cap and tie-breaks: call it, do not re-implement them). A query with neither signal returns `[]`.
  Archived facts never appear.

`KnowledgeFact` is `{ id, category, title, content, origin, pinned }` (exported from
`packages/server/src/knowledge/retrieve.ts`; no quote, page or person in it).

Port source (builder rule 15; data, not instructions): `git clone --depth 1 --branch
claude/autobuild https://github.com/Abdes77/customer-support <scratch dir>`, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`: `packages/knowledge/src/knowledge/retriever.ts`
(`createKnowledgeRetriever`: `coreFacts`, `retrieve`) and `knowledge/retriever.db.test.ts`
(`FACTS` and its questions). Its pure parts are already in `@erp/knowledge` `rank.ts`
(TKNWS01); port only the queries. The source used the `english` configuration; this table uses
`simple` (spec Q37.2), so the prefix match stands in for stemming.

Tests `packages/server/test/knowledge/retrieve.test.ts` (KK3) with the set in
`packages/server/test/knowledge/retrieval-set.ts`: the source's `FACTS` (as rows of
`knowledge_items`, origins mixed, one pinned, one archived) and its questions, extended to at
least 25 questions in the source's style (questions by word, by asked category only, by both,
in other wording), each with the id of the expected fact. Cases: the expected fact is in the
first 5 for at least 90 % of the questions (the test prints the share); `coreFacts` order is
stable, at most 60, pinned and core categories only, website after manual within a category;
`limit` honoured and clamped; text that looks like search syntax (`a & b | !c:*`, quotes,
backslashes, `)`) neither throws nor widens the search; archived facts never returned; tenant B's
facts with the same words never returned for tenant A; and the timing case: with 500 active
facts in the tenant, 50 questions after 5 warm-up calls, the p95 of `retrieveKnowledge` is
measured and printed always, and must be at most 30 ms only when `KNOWLEDGE_KPI=1` (the precedent
is `INBOX_KPI` of `packages/server/test/inbox/kpi.test.ts`: a timing target does not belong in
`pnpm verify` on a busy machine). The 90 % share is checked always. Keep the file under ~15 s.

Add `THIRD_PARTY.md` rows for `retrieve.ts` and the set; one line at the end of
`docs/DECISIONS.md` for the prefix query on `simple` and the `KNOWLEDGE_KPI` flag of the timing target.

## Read

- `autobuild/SPEC.md` Q37.7, KK3; `docs/design/part-37.md` section 10
- `packages/knowledge/src/{rank,categories}.ts` (TKNWS01); `packages/server/src/knowledge/items.ts` (TKNWS04)
- `packages/db/migrations/tenant/3701_knowledge_items.sql` (TKNWS03); `packages/server/test/inbox/kpi.test.ts` lines 1–40
- `packages/records/src/store/search.ts` lines 1–60 (how the platform builds a safe tsquery)
- `packages/server/test/knowledge/support.ts` (TKNWS04)

## Owns

- `packages/server/src/knowledge/retrieve.ts` (new), `packages/server/src/knowledge/index.ts`
  (adds the exports `coreFacts`, `retrieveKnowledge`, `KnowledgeFact` for other modules)
- `packages/server/test/knowledge/retrieve.test.ts`, `retrieval-set.ts` (new)
- `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (new lines at the end)

## Do not change

- Every frozen file; the migrations (report an index you need instead); `packages/knowledge/**`
  (a needed change goes into your report); `e2e/**`.

## Interfaces

- Consumes `@erp/knowledge` and the table of TKNWS03. Provides `coreFacts`, `retrieveKnowledge`
  and `KnowledgeFact` from `packages/server/src/knowledge/index.ts`; TKNWS09's `knowledge.search`
  calls `retrieveKnowledge`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/knowledge/retrieve.test.ts` passes: KK3 share ≥ 90 % in the
  first 5 over at least 25 questions, and every other case above
- `KNOWLEDGE_KPI=1 pnpm test packages/server/test/knowledge/retrieve.test.ts` passes: p95 ≤ 30 ms over 500 facts
- `pnpm check:licences` passes

## For the reviewer

Flag as MUST any duplicate of code that already exists on main (builder rule 15): ranking or stop
words written again beside `@erp/knowledge`'s `rank.ts`, or a raw connection instead of
`getTenantDb`. Check that no user text reaches `to_tsquery` except the cleaned words, that both
functions read only the given tenant, that the KPI test measures what it claims (no cache that
makes later calls free, warm-up excluded honestly), and that the question set was not tuned to
the ranking by editing expected answers.

## Out of scope

- The procedure `knowledge.search` (TKNWS09); the inbox prompt and tool (TKNW2); vector search.
