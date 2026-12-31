# TWS5S06 · The old names read through `readKnowledge`

## Outcome

`coreFacts`, `retrieveKnowledge` and `knowledge.search` go on working with the same names and the same answers, and there is one body left
(Q45.506). The recorded answers of TWS5S01 pass unchanged; new is only that an internal fact is held back from everything that speaks to
the public.

1. `packages/server/src/knowledge/retrieve.ts` becomes two thin callers and the constants others import (`MAX_CORE_FACTS`, `DEFAULT_RETRIEVE_LIMIT`,
   `MAX_RETRIEVE_LIMIT`; defined in `read.ts`, exported again here). No SQL, ranking or clamp stays in it.

| Old name | Reader | Why |
| --- | --- | --- |
| `coreFacts(tenantId)` | `replyReader` | its callers write to leads through a model: the strictest reader there is |
| `retrieveKnowledge(tenantId, query, { limit })` | `replyReader` | the same |
| `knowledge.search` (procedure) | `searchReader` | the request path has checked that the caller is a member of a workspace with `knowledge.core`; members see all facts, as today |

   Both take a tenant id: `getTenantDb(tenantId)` makes the handle, `readKnowledge` opens the one transaction. The answers keep their form, key order
   included: `KnowledgeFact { id, category, title, content, origin, pinned }` for `coreFacts`, `{ id, category, title, content }` for the search; not `byPerson`,
   not `withheld`. Neither function gets a parameter for the reader: a caller that is not a reply calls `readKnowledge` with its own.
2. `knowledge.search` in `packages/server/src/procedures/knowledge.ts` calls `readKnowledge(t.db, searchReader, { query, limit })`. Change only the body of
   that handler and the import line of `retrieve.ts`: track TKNW2 adds a block just above it.
3. The header comments of `retrieve.ts` say what is true now (which reader, what an administrator's setting does to the answer, where the search is).
4. Behaviour that is new and wanted, each with a case in a new file `packages/server/test/knowledge/old-names-readers.test.ts`: `knowledge.core` off gives `[]` for
   both functions; `ai.sends` `off` gives `[]` for both and changes nothing in `knowledge.search`; an internal fact never comes from the two
   functions, at no setting, and does come from `knowledge.search`; another tenant's facts never.

## Read

- `autobuild/steps/TWS5-common.md`
- `packages/server/src/knowledge/{retrieve,read,readers}.ts`; `packages/server/src/procedures/knowledge.ts` lines 1 to 60 and the handler `search` at the end
- `packages/server/test/knowledge/{old-names.test,retrieve.test,support}.ts`

## Owns

- `retrieve.ts`; the search handler and one import in `procedures/knowledge.ts`; the new test

## Do not change

- `packages/server/test/knowledge/old-names.test.ts` and `old-names.recorded.json`: the specification of this step. When a recorded answer differs, the new code is wrong.
- `packages/server/test/knowledge/retrieve.test.ts`: passes as it is. `packages/server/test/procedures/knowledge.test.ts` too.
- `packages/api-contract/**`: the procedure's input and output stay.

## Interfaces

- Consumes `readKnowledge`. Provides the two functions, unchanged for their callers, to track TKNW2 (its tool `look_up_facts` calls `retrieveKnowledge`).

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm test packages/server/test/knowledge packages/server/test/procedures/knowledge.test.ts packages/server/test/isolation/knowledge.test.ts` passes, the recorded answers unchanged
- `grep -nE "tenant\.knowledge_|to_tsquery|rankFacts" packages/server/src/knowledge/retrieve.ts` prints nothing
- `KNOWLEDGE_KPI=1 pnpm test packages/server/test/knowledge/retrieve.test.ts` keeps its target (p95 at most 30 ms over 500 facts); the reading is in the report

## Out of scope

- `look-up.ts` and the inbox (TWS5S13); the extraction (TWS5S07).
