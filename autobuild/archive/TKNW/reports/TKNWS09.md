STATUS: DONE

# TKNWS09 · Procedures

Contract `packages/api-contract/src/contract/knowledge.ts` (listed in `contract/index.ts` beside `inbox`), handlers `packages/server/src/procedures/knowledge.ts` (listed in `procedures/index.ts`), isolation inputs `packages/server/test/isolation-inputs/knowledge.ts`, world additions (`knowledgeSourceId`, `knowledgeItemId` and their versions), tests `packages/server/test/procedures/knowledge.test.ts`.

| Procedure | feature | grant | effect |
| --- | --- | --- | --- |
| `knowledge.sources.list` | `knowledge.crawl` | `customize` | `read` |
| `knowledge.sources.add` | `knowledge.crawl` | `customize` | `spend` |
| `knowledge.sources.remove` | `knowledge.crawl` | `customize` | `change` |
| `knowledge.sources.crawl` | `knowledge.crawl` | `customize` | `spend` |
| `knowledge.items.list/create/update/archive/pin` | `knowledge.core` | `customize` | `read` / `change` ×4 |
| `knowledge.search` | `knowledge.core` | none | `read` |

## Done when

- `pnpm verify` exits 0. Ran `pnpm verify`: `Tests 32673 passed | 30 skipped (32703)` … `verify: ok in 686.1 s`, exit 0.
- `pnpm test packages/server/test/procedures/knowledge.test.ts packages/api-contract/test/contract.test.ts` passes with every case. Ran it: `Tests 18 passed (18)` for the knowledge file in about 5 s (the contract test also passes; earlier combined run 2 files passed). The cases: NOT_FOUND for all 10 procedures without the keys; NOT_FOUND for `knowledge.sources.*` with `knowledge.core` only; FORBIDDEN on all 9 admin procedures for a member without `customize`, with nothing written; that member's `knowledge.search` answers 200; `knowledge_url_refused` (IP literal, `localhost`, `ftp:`); `add` happy path with the `job.knowledge.crawl` event queued, `list`, `knowledge_one_source`; `knowledge_crawl_running`; NOT_FOUND for another workspace's source with its row unchanged; crawls 2 and 3 pass and the 4th is `knowledge_crawl_limit`; stale `remove` is 409, `remove` gives `{ removed: true }`, then `add` of the same host and of its `www.` twin is `knowledge_crawl_limit` (path `url`), and another site still adds; items create/list/category filter/invalid input, update gives `edited: true` with a stale 409, pin with a stale 409, archive/restore, `includeArchived`; NOT_FOUND for another workspace's fact with its rows unchanged; a website fact shows its quote and page but not its key; search returns only the caller's facts with exactly `id, category, title, content`, and the other workspace gets only its own fact for the same words; the limit and query-length bounds; `knowledge_item_limit` at 500. Every answer is checked for no member user id, `editedBy`/`edited_by`/`createdBy`/`updatedBy`/`crawlStartedAt`/`payload`/`key`/`text`, and no planted page text.
- `pnpm check:imports` passes with `@erp/knowledge/categories` as the only path of the package the contract reaches. Ran it: `imports ok: 2268 files, 10968 imports`. I added a probe file in `packages/api-contract/src` that imported `@erp/knowledge`. The check failed with `packages/api-contract/src/zz-probe.ts -> packages/knowledge/src/index.ts: subpath:api-contract->knowledge`. I then removed the probe.
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts` passes with the ten procedures. Ran it: `Tests 557 passed (557)`, exit 0. The verbose run lists all 10 knowledge procedures, 35 lines in total. Their valid calls answered 200: `items.create`, `items.list`, `search`, `sources.add`, `sources.list` in the first pass, then `items.update`, `items.pin`, `items.archive`, `sources.crawl`, `sources.remove` in registry order.
- `pnpm kpi:k1 --gate` passes with 10 knowledge procedures covered. Ran it in the background: `K1: 0 leaks (1546 cases, 0 failed; tenant tables covered 68 of 68; tenant procedures covered 141 of 141; tenant jobs covered 34 of 34)`, exit 0.

## Deviations

- `docs/ARCHITECTURE.md` section 10: I added three rows (`knowledge.sources`, `knowledge.items`, `knowledge`). `packages/api-contract/test/contract.test.ts` requires the contract to hold exactly the procedures of that table, with their feature and grant.
- `packages/server/test/billing-stage/matrix.test.ts` (not in Owns): its classification test required every procedure outside a fixed read list and `ai.ask` to be `change`. It now also lists the three knowledge reads, and the knowledge spends `knowledge.sources.add` and `.crawl` beside `ai.ask`. This makes the test stricter, not looser: it now checks each of those effects exactly.
- Crawl cap key: `knowledge-crawl:<tenant>:<bare host>:<day>`. The brief says `<host>`. I used the bare host from `siteHosts` so a site and its `www.` twin share the cap and the twin cannot be used to get around it (DECISIONS line).
- Where the count happens: the stores run their own checks inside the write transaction, so the handler checks first. For `crawl` it reads the source (NOT_FOUND when absent) and checks whether a crawl is running. For `add` it checks the gate, the URL length and that the tenant has no source yet. Only then does it count, and `addSource`/`requestCrawl` run their checks again inside the transaction. A refused call therefore never uses up a crawl.
- `retrieveKnowledge` takes a tenant id (TKNWS08), not `ctx.db`, so the handler passes `t.db.tenantId`.
- The error mapper (`mapped`/`guarded`) has the same shape as the one in `inbox.ts`. Each procedure file on main keeps its own, and inbox's is not exported and maps inbox errors.
- Isolation world: the `add` entry's `prepare` removes A's world source through `knowledge.sources.remove`. The valid `crawl` and `remove` run later, so their `prepare` writes the world source back with plain SQL (same id, `ready`) through `seedKnowledge` of `world.ts`. The world's source host is `www.<subdomain>.example.com`, so it does not clash with the host the jobs suite seeds (`<subdomain>.example.com`).
- I did not change `isolation/registry.ts`: it loads every inputs file already.
- No catalog text was added for the new codes. This step builds no screen.

## Skipped

None. No live check is needed: no account is involved, and the gate check is static.

## Rule 14 / 15 search

Not applicable. This is platform-specific glue (procedures, permissions, isolation inputs), and the rules say not to search for that. I reused existing code: `countRequest` (auth/rate-limit.ts), the procedure meta, the TKNWS04/05/08 stores and `siteHosts` of `@erp/knowledge`. Nothing was ported or copied.

## UI deferred (for autobuild/UI_DEFERRED.md)

- TKNW / TKNWS09: an administrator's knowledge page. It lists, adds, edits, pins and archives facts (`knowledge.items.list/create/update/pin/archive`), manages the website source and its crawl state (`knowledge.sources.list/add/crawl/remove`, showing `knowledge_crawl_limit`, `knowledge_crawl_running`, `knowledge_url_refused`, `knowledge_one_source`), and has a "try what the AI would find" box (`knowledge.search`).
