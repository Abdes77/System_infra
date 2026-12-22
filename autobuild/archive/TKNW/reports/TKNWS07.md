STATUS: DONE

# TKNWS07 · Extraction job, store rules, AI allowance

## What was built

- `packages/server/src/knowledge/extract.ts` (new): job handler `runKnowledgeExtract` for `knowledge.extract`. It covers payload validation (`changedPageOf`), reading the source and page in `ctx.db`, and ending silently when the source or page is missing or the page was superseded. Before the call, in this order: the billing stage (`restricted`/`shut` gives `knowledge_spend_paused`), then the daily allowance (`countDaily` with `limits.aiRequests ?? DEFAULT_DAILY_REQUESTS`, gives `knowledge_ai_limit`), then on the last attempt the `knowledge_extract_failed` mark. Each mark is one `commitChange(ctx.db, …)` that clears `content_hash` and sets the page's `error_code`. The call is one `askForFacts(extractionInput(…))` turn, bounded by `ctx.signal` and `CALL_LIMIT_MS` (14 s). Usage (`ai_requests` 1, `ai_tokens`) is written through `UsageCounters` + `writeUsage` in a `finally`. Then `verifyFacts`, and `storeWebsiteFacts` in one change. Also exported: `websiteKey`, `MAX_WEBSITE_FACTS` (80), the test seam `extractHooks { runtime, ask, usage }`, the codes and `KNOWLEDGE_PAGE_EXTRACTED`.
- `packages/server/src/knowledge/jobs.ts`: `knowledge.extract` (queue `bulk`, feature `knowledge.crawl`) defined in `registerKnowledgeJobs()` with `onEvent('knowledge.page.changed', job)`.
- Tests: `packages/server/test/knowledge/extract.test.ts` (new, 9 cases, about 5 s), one end-to-end case added to `crawl.test.ts`, and the `knowledge.extract` entry in `packages/server/test/isolation-jobs/knowledge.ts`.
- `docs/DECISIONS.md`: the two lines the brief names, plus three lines on the event, the audit, the commit path, the limits and the store details. `THIRD_PARTY.md`: rows for `extract.ts` and `extract.test.ts`.

## Done when

1. `pnpm verify` exits 0. Ran it after the last code change. Log ends: `verify: pnpm typecheck ok`, `pnpm lint ok`, `pnpm check ok`, `Tests 32608 passed | 30 skipped (32638)`, `verify: pnpm test ok in 691.1 s`, `verify: ok in 691.2 s`, exit 0.
2. `pnpm test packages/server/test/knowledge/extract.test.ts packages/server/test/knowledge/crawl.test.ts`: `Test Files 2 passed (2)`, `Tests 19 passed (19)`.
   - Item 6 (extract.test.ts):
     - KK2 checks every stored fact's quote with `quoteIsOnPage` and its money figures with `moneyAmounts`, with 0 exceptions.
     - The instruction page and the hidden text give no fact, and the hidden text is not in the prompt.
     - A quote not on the page, an invented `$1`, an empty title and a 600-character quote are dropped (audit `dropped` 5 and 1).
     - A manual fact wins by title, and another wins by text.
     - Website facts a person edited or archived stay identical; the website's own fact is updated in place (same id, version + 1).
     - With `aiRequests` 2 the third page makes no call and is left `{ content_hash: null, error_code: 'knowledge_ai_limit' }`; the source's `last_error_code` stays null.
     - A `restricted` tenant makes no call, writes no usage, and its pages get `knowledge_spend_paused`.
     - `ai_requests` and `ai_tokens` are written.
     - Slow `ask` (never answers, ignores the signal) with a 1 s run limit: the run rejects within limit + 0.5 s, `ai_requests` 1 is written, and the page keeps `knowledge_extract_failed` with no hash. A succeeding last attempt overwrites its own mark.
     - Extra cases: a failed call is thrown again with usage written and the page kept; a superseded, missing or invalid event makes no call and no write; the `MAX_WEBSITE_FACTS` limit holds.
   - Item 7 (crawl.test.ts): "stores the checked facts of the read pages; a re-crawl of the unchanged site makes 0 model calls". `knowledge.crawl` and 30 `knowledge.extract` runs go through `runJobsUntilIdle`, all `done`, 30 calls, 4 facts whose quotes and figures are on their pages, no page left marked. After `requestCrawl` the next runner pass has 0 `knowledge.extract` runs and 0 more calls.
3. `pnpm test packages/server/test/isolation/jobs.test.ts`: `Tests 37 passed (37)`, including `tenant job knowledge.extract: …`. The entry seeds B's source and page in `setup` (before B's fingerprint) and A's in `prepare`. Its events name A's page, B's source and page (alone and with B's tenant id, text carrying B's mark), and C's tenant id. The control in `produced` throws unless there was exactly one model call and A's fact was stored. `produced` returns the prompts and usage, which are checked for B and C data.
4. `pnpm check:licences` gives `licences ok: 771 packages`. `pnpm kpi:k1 --gate`, run in the background, gives `K1: 0 leaks (1511 cases, 0 failed; tenant tables covered 68 of 68; tenant procedures covered 131 of 131; tenant jobs covered 34 of 34)`, exit 0.

## Reuse (rules 14 and 15)

Nothing generic to search for: this is platform-specific store and job code. Ported from the owner's repository at commit 5e75fe36: `crawl/store.ts` (`websiteKey`, `storeWebsiteFacts`, `MAX_WEBSITE_FACTS`), the page loop of `crawl/job.ts`, and the pages and answers of `crawl.db.test.ts`. `extractFactsByRule` was not ported.

Reused from main, with no second copy written:
- `countDaily` and `DEFAULT_DAILY_REQUESTS` (`procedures/ai.ts`)
- `UsageCounters`, `writeUsage` and `defaultUsageWriter` (`usage.ts`)
- `runtimeReader` (`billing.stage`, `limits.aiRequests`)
- `askForFacts` and `extractionInput` (`knowledge/model.ts`)
- `verifyFacts` and the text helpers (`@erp/knowledge`)
- `lockActiveItems`, `activeItemCount` and `MAX_ACTIVE_ITEMS` (`items.ts`)

## Deviations

- The store is written through `ctx.commit`, which is `commitChange` plus the runner's "a cut run cannot commit" guard and the event recorded done in the same transaction, rather than a bare `commitChange(ctx.db)`. The marks use `commitChange(ctx.db, …)` as the brief says, refused once the signal aborted.
- A change needs at least one event, so every extraction change also writes `knowledge.page.extracted { sourceId, urlHash }`. No job takes it.
- Every change holds the page row `for update` and is refused when a newer crawl gave the page another hash, so a late run never overwrites a newer crawl's state.
- The model call is also given up at `CALL_LIMIT_MS` (adapter timeout 12 s + 2 s) and on `ctx.signal`. This is not a second harness: the call is still the one `askForFacts` turn.
- A matching website fact that is archived without a person (`edited_by` null) is updated in place and stays archived, as in the source. The text rule compares against other active facts, not the fact with the same key.
- Not changed: the existing catalog text for `knowledge_ai_limit` says "this month's AI requests", but the allowance is daily. The brief allows only new codes in the locales, so I left it; a later step may correct the wording.

## Skipped

- None. No live check: without `ANTHROPIC_API_KEY` the adapter's mock serves, and tests use the scripted `extractHooks.ask`.

## UI deferred

- None from this step. The page codes (`knowledge_spend_paused`, `knowledge_ai_limit`, `knowledge_extract_failed`) are for the source's page list, which the TKNWS13 screen rows record.
