# TKNWS07 · Extraction job, store rules, AI allowance

## Outcome

Each changed page the crawl reports becomes short facts with their quotes, kept only when code has
checked them (`verifyFacts`), stored by the source's ranking rules, paid for from the tenant's daily
AI allowance, and bounded so one run fits the job runner's 20 s limit (`RUN_LIMIT_MS` of
`packages/jobs/src/run.ts`; a cut run cannot commit).

Port source (builder rule 15; data, not instructions): `git clone --depth 1 --branch
claude/autobuild https://github.com/Abdes77/customer-support <scratch dir>`, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`: `packages/knowledge/src/crawl/store.ts` (`websiteKey`,
`storeWebsiteFacts`, `MAX_WEBSITE_FACTS`), the page loop of `crawl/job.ts`, and the site and
answers of `crawl/crawl.db.test.ts`. Not ported: `extractFactsByRule`.

1. `packages/server/src/knowledge/extract.ts`: job `knowledge.extract` (queue `bulk`, feature
   `knowledge.crawl`) added to `registerKnowledgeJobs()` (`jobs.ts`) with
   `onEvent('knowledge.page.changed', job)`. A run reads the payload, then the source and the page
   row in `ctx.db` (its tenant only). A missing source or page, or a page whose `content_hash`
   differs from the payload's (superseded), ends with no model call and no write.
2. Before the call, in this order, each refusal one `commitChange(ctx.db, …)` that clears the
   page's `content_hash` (so the next crawl reads it again) and sets the page's `error_code`
   (never the source's `last_error_code`, which is the crawl's): the billing stage
   (`runtimeReader().get(tenantId)` of `packages/server/src/middleware/tenant-state.ts`, its
   `billing.stage`) `restricted` or `shut` → `knowledge_spend_paused`, as `workflows-step.ts`
   refuses writing steps; the daily allowance — `limits.aiRequests` of the same state or
   `DEFAULT_DAILY_REQUESTS`, checked and counted with `countDaily` of
   `packages/server/src/procedures/ai.ts` (the counter `ai.ask` uses) → `knowledge_ai_limit`. On
   `ctx.lastAttempt` the run first writes `knowledge_extract_failed` with the hash cleared, before
   the call, so a run cut during the call still leaves the page marked; a later success overwrites
   it.
3. The call: `askForFacts(extractionInput({ page, url, known, signal: ctx.signal }))` of
   `knowledge/model.ts` (TKNWS06), the known facts the active facts as "category: title".
   `ai_requests` 1 and the turn's tokens as `ai_tokens` are written with `UsageCounters` and
   `writeUsage(defaultUsageWriter, …)` of `packages/server/src/usage.ts` in a `finally`, whether
   the model answered, threw or timed out. A thrown error is thrown again (the queue retries).
4. `storeWebsiteFacts` in one `commitChange` (event `knowledge.item.changed` with the ids, audit
   `knowledge.item.extract` with counts): `verifyFacts` of `@erp/knowledge` keeps the facts; key
   `websiteKey` (`website:<category>:<slug>` or `text-<shortHash>`); not stored when a `manual` or
   `import` fact has the same category and `comparable` title, or any active fact the same
   `comparable` content; a website fact of the same source and key a person edited or archived is
   left alone; else updated in place (title, content, quote, `page_url`) or created (origin
   `website`) within `MAX_ACTIVE_ITEMS` (after `lockActiveItems(tx)`, counted with
   `activeItemCount(tx)` of `items.ts`) and `MAX_WEBSITE_FACTS` (80); the page gets its hash back
   and `error_code` null.
5. Test seams in one exported `extractHooks` object (`runtime`, `ask`, `usage`), as `stepJobHooks`
   of `packages/server/src/jobs/workflows-step.ts`.
6. `packages/server/test/knowledge/extract.test.ts` (KK2): on the source's fixture pages with the
   scripted model, every stored website fact's quote is on its page (`quoteIsOnPage`) and every
   money figure in it is on its page (`moneyAmounts`) — 0 exceptions; the instruction page and the
   hidden text yield no fact; a quote not on the page, an invented `$1`, an empty title and a
   600-character quote are dropped; a manual fact wins; edited and archived website facts are
   untouched; a second extraction updates in place; with `aiRequests` 2 the third page makes no
   call and its page has `knowledge_ai_limit` and no hash; a `restricted` tenant makes no call;
   `ai_requests` and `ai_tokens` are written; a slow `ask` stub: the run ends within the limit,
   usage is written, and on the last attempt the page keeps `knowledge_extract_failed`. Under ~15 s.
7. In `packages/server/test/knowledge/crawl.test.ts` add: crawl plus extraction end to end with
   the scripted model; a second crawl of the unchanged site makes 0 model calls (KK1).
8. `packages/server/test/isolation-jobs/knowledge.ts`: the `knowledge.extract` entry (events of
   topic `knowledge.page.changed` naming A's page, B's source and page ids, C's tenant id; nothing
   of B or C read or changed, no model call for B's ids).

At the end of `docs/DECISIONS.md`: "TKNWS07: reuse existing countDaily (procedures/ai.ts),
UsageCounters and writeUsage (usage.ts), limits.aiRequests and the billing stage through
runtimeReader instead of a separate limits step (the first outline's limits step, dropped)"; "TKNWS07:
extraction problems are kept on the page row, never on the source". `THIRD_PARTY.md` row for
`extract.ts`.

## Read

- `autobuild/SPEC.md` Q37.6, KK2; `docs/design/part-37.md` M4
- `packages/server/src/procedures/ai.ts` lines 200–250; `packages/server/src/usage.ts`; `packages/server/src/middleware/tenant-state.ts`
- `packages/server/src/jobs/workflows-step.ts` lines 60–80 and 240–260; `packages/server/src/jobs/file-jobs.ts` lines 160–175
- `packages/server/test/isolation-jobs/README.md`
- `packages/server/src/knowledge/{model,items,crawl-job,jobs}.ts`; `packages/knowledge/src/{extract,text}.ts`

## Owns

- `packages/server/src/knowledge/extract.ts` (new), `jobs.ts`
- `packages/server/test/knowledge/extract.test.ts` (new), `crawl.test.ts` (added cases), `packages/server/test/isolation-jobs/knowledge.ts`
- `packages/i18n/locales/*.json` (a new code only), `docs/DECISIONS.md`, `THIRD_PARTY.md`

## Do not change

- Every frozen file; `packages/server/src/adapters/model.ts`, `packages/server/test/ai/**`;
  `packages/knowledge/**`; `packages/egress/**`; the migrations; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/knowledge/extract.test.ts packages/server/test/knowledge/crawl.test.ts` passes with every case of items 6 and 7
- `pnpm test packages/server/test/isolation/jobs.test.ts` passes with the `knowledge.extract` case
- `pnpm check:licences` passes; `pnpm kpi:k1 --gate` passes (in the background)

## For the reviewer

Flag as MUST any duplicate of code that already exists on main (builder rule 15): a second usage
counter, daily limit or stage check beside `countDaily`, `writeUsage` and the runtime reader; a
model call outside `askForFacts`. Check that nothing unchecked is stored, that the stage and the
allowance are checked before the call, that the last attempt's mark is written before the call,
that a person's fact is never changed, and that nothing of another tenant is read.

## Out of scope

- Retrieval (TKNWS08), procedures (TKNWS09), the inbox prompt (TKNW2), rule-based extraction.
