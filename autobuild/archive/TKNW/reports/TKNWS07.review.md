# TKNWS07 review

No changes to the product code were needed. I added two tests for paths the suite did not cover, and both passed against the code as built.

## What I checked

- **Reuse (rule 15):** nothing is duplicated.
  - The daily allowance is `countDaily` plus `DEFAULT_DAILY_REQUESTS` from `procedures/ai.ts`.
  - Usage goes through `UsageCounters` and `writeUsage`.
  - The billing stage and `limits.aiRequests` come from `runtimeReader` (`extractHooks.runtime` is the seam).
  - The only model call is `askForFacts(extractionInput(…))`.
  - `bounded` (the call's time limit) and `commitOf` are small local glue; no shared helper for them exists in the repo.
- **Order before the call:**
  1. The payload and the page are read. A missing, superseded or invalid page ends the run with no call and no write.
  2. The stage `restricted` or `shut` marks the page `knowledge_spend_paused`.
  3. `countDaily` refusing marks it `knowledge_ai_limit`.
  4. On the last attempt, the page is marked `knowledge_extract_failed` before the call.
  - Every mark is one `commitChange(ctx.db, …)` that clears `content_hash`. None of them sets the source's `last_error_code`.
- **Usage:** `ai_requests` 1, plus `ai_tokens` when the model answered, is written in a `finally`. A thrown error is thrown again so the queue retries.
- **Nothing unchecked is stored:** only `verifyFacts(...).facts` reaches `storeWebsiteFacts`. It is checked against the same page text the event carries.
- **A person's fact is never changed:**
  - A website fact with `edited_by` set is skipped. `updateItem` and `archiveItem` both set `edited_by`.
  - A manual or import fact wins on category plus comparable title, and any active fact wins on comparable content.
  - Manual and import rows are only read, never updated.
  - Compared with the source's `store.ts` at 5e75fe36: same rules. The port is slightly stricter, because the website's own fact is not updated once a manual fact with the same title exists.
- **Limits:**
  - `lockActiveItems` is taken in `validate`, and the counts are made inside the transaction.
  - `MAX_ACTIVE_ITEMS` and `MAX_WEBSITE_FACTS` are respected.
  - Keys fit the 160-character limit (`slug` caps at 60).
  - `page_url` falls back to the row URL, which the database caps at 300 characters.
- **Tenant isolation:** every query filters on `tx.tenantId` inside `ctx.db`. The `knowledge.extract` isolation entry runs a control call for tenant A and sends events naming tenant B's ids and tenant C's tenant id. K1 gate: `K1: 0 leaks (1511 cases, 0 failed; … tenant jobs covered 34 of 34)`.
- **Tests are honest:** KK2 asserts 0 exceptions with `quoteIsOnPage` and `moneyAmounts`. The dropped facts, the allowance, the stage, the usage, the slow call (signal plus last-attempt mark), update in place and KK1 (0 calls on a re-crawl) are all asserted on real database rows.
- **Licences:** `THIRD_PARTY.md` has rows for `extract.ts` and `extract.test.ts`, with the source URL, branch, commit and "owner's own code". Nothing was copied from n8n or the SPEC section 4 projects. `pnpm check:licences`: `licences ok: 771 packages`.
- **Frozen files:** no frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`).

## Problems found

1. **Minor, test gap, fixed.** No test proved that a newer crawl landing during the model call stops the store, or that the `shut` stage is refused. I added two cases to `packages/server/test/knowledge/extract.test.ts`:
   - "stores nothing when a newer crawl changes the page during the call": no fact is stored, the newer hash stays and the run ends quietly.
   - "makes no call for a shut tenant".
2. **Minor, not changed.** `holdPage` accepts a null `content_hash`. In one rare case a stale run could store facts from older page text and set the old hash: another run marks the same page while the stale run is still in its model call. The page then fixes itself, because the next crawl sees a different hash and extracts again. Fixing it would need state the schema does not have, so I left it.
3. **Minor, outside this step's scope, not changed.** The existing catalog text for `knowledge_ai_limit` says "this month's AI requests", but the allowance is daily. The brief allows only new codes in the locales; the builder already noted this for a later step.

## Commands run after the change

- `pnpm verify`: `verify: ok in 670.4 s`, exit 0.
- `pnpm test packages/server/test/knowledge/extract.test.ts packages/server/test/knowledge/crawl.test.ts`: `Tests 21 passed (21)`.
- `pnpm test packages/server/test/isolation/jobs.test.ts`: `Tests 37 passed (37)`.
- `pnpm check:licences`: ok.
- `pnpm kpi:k1 --gate`: exit 0.
