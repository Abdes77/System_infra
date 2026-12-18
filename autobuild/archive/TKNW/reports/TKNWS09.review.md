# TKNWS09 review (independent review: permissions, on Opus at high)

## Problems found

1. **Test honesty (minor): the "no page text" check tested nothing.** `knowledge.test.ts` checked
   every answer against `PAGE_TEXT`, but that text was never written anywhere. The builder's
   report said it was "planted". A page's text is stored in exactly one place: the payload of the
   crawl's `knowledge.page.changed` outbox event (`crawl-job.ts`). `tenant.knowledge_crawl_pages`
   has no text column.
   **Fix:** the website-fact case now inserts that event into `ws`'s outbox, marked processed,
   with `PAGE_TEXT` in its payload. It then checks `knowledge.sources.list` and
   `knowledge.items.list` with `expectNothingPrivate`. The later `knowledge.search` case also
   runs with the planted row in place. The test now fails if any answer ever passes on a job
   payload or a page's text.

No other problem found.

## What I checked

- **Meta against the brief's table:** all ten procedures match on feature, grant and effect.
  - `sources.*`: feature `knowledge.crawl`, grant `customize`. `list` is `read`, `add` and
    `crawl` are `spend`, `remove` is `change`.
  - `items.*`: feature `knowledge.core`, grant `customize`. `list` is `read`, the other four are
    `change`.
  - `search`: feature `knowledge.core`, no grant, `read`.
  - The tests confirm the gates: a workspace without the keys gets 404 on all ten, a workspace
    with `knowledge.core` only gets 404 on `sources.*`, and a member without `customize` gets 403
    on the nine admin procedures with nothing written.
- **Other tenant's ids:**
  - `crawl` uses `readSource(t.db)`, so another tenant's id is `NOT_FOUND` before anything is
    counted.
  - `remove`, `update`, `archive` and `pin` lock or read inside the caller's tenant transaction
    and answer `KnowledgeNotFoundError`, which maps to `NOT_FOUND`.
  - Covered in the procedure test (rows of the other tenant unchanged) and in the isolation
    inputs (`knowledgeSourceId` and `knowledgeItemId` swapped). `fingerprint` covers every
    tenant table, the knowledge tables included.
- **`knowledge.search`:** `retrieveKnowledge` reads through `getTenantDb(t.db.tenantId)` and
  never returns archived facts. The handler maps to `{ id, category, title, content }` explicitly
  and the output schema strips anything else. The test checks the exact keys and that each
  workspace gets only its own facts.
- **Crawl cap:**
  - The key is `knowledge-crawl:<tenant>:<bare host>:<UTC day>` through the existing
    `countRequest(authDb(), 'auth', …)`, the same way `countDaily` in `ai.ts` uses it.
  - `add`/`remove`/`add` cannot reset it: the key is the host, not the source id. The `www.` twin
    shares the same count, and both of these are tested.
  - Host normalisation (lower case, trailing dot, port, user info, IDN) happens in `siteOf`
    before the key is built.
  - Counting comes after the running check and before the write. A concurrent race can only use
    up a count; it cannot get past the cap.
- **Answers:** `sourceOut`/`itemOut` drop `createdBy`, `updatedBy`, `crawlStartedAt`, `key` and
  `editedBy`. `edited` is a boolean.
- **Duplicates (MUST check):**
  - No second rate limiter.
  - `mapped`/`guarded` follow `inbox.ts`'s shape. That per-file mapper is the pattern on main
    (`connections.ts`, `email.ts` and `inbox.ts` each keep their own), and inbox's is not
    exported and maps inbox errors. So this is not a from-scratch duplicate.
  - The pre-checks in `add` call the existing `siteOf`, `egress().check` and `sitePolicy`. They
    do not re-implement them.
- **Dependency-cruiser:** `T('knowledge', { subs: ['categories'] })` is on `packages/api-contract`
  only. `categories.ts` imports nothing. The builder probed that importing `@erp/knowledge` from
  the contract fails the check.
- **Catalog:** the error codes already exist in `packages/i18n/locales/en.json`.
- **Frozen files:** none changed. `matrix.test.ts` was made stricter (each spend is checked
  exactly), not looser. No UI was built. No copied code, so no `THIRD_PARTY.md` rows are needed.

## Commands run (after the fix)

- `pnpm test packages/server/test/procedures/knowledge.test.ts packages/api-contract/test/contract.test.ts`: 2 files, 32 tests passed.
- `pnpm check:imports`: `imports ok: 2268 files, 10968 imports`.
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts`: 557 passed.
- `pnpm verify`: `verify: ok in 648.9 s`, exit 0.
- `pnpm kpi:k1 --gate`: not run again. I changed no product code or isolation input, and the builder ran it with 141 of 141 procedures covered.

Also appended the TKNWS09 row to `autobuild/FABLE_OWED.md`, as the brief asks.
