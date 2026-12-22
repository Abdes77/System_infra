# Review of TKNWS13b (documents, screens for later, port record)

I checked every name, path, code and number in the new text against the code under `packages/knowledge`, `packages/server/src/knowledge`, `packages/server/src/procedures/knowledge.ts`, `packages/api-contract/src/contract/knowledge.ts`, `packages/server/src/adapters/model.ts`, migrations 3700 to 3702, `packages/db/src/tenant-tables.ts`, `docs/KPI_LOG.md` (TKNWS12b rows), `autobuild/FABLE_OWED.md` and the TKNWS reuse lines in `docs/DECISIONS.md`.

## Problems found

1. **RUNBOOK gave the wrong cause for `knowledge_crawl_failed` (medium: it would mislead an operator).** The row said the code is set "for example [when] a source [is] left `crawling` more than 30 minutes". In the code (`crawl-job.ts`) the code is set only when a run of `knowledge.crawl` starts its last attempt. A source that has been stale for more than `CRAWL_STALE_MINUTES` keeps its status, gets no code, and can simply be crawled again.
2. **RUNBOOK said `host_not_allowed` is what a page gets when it "left the site" (low).** `readPage` records a link or redirect that leaves the site's two hosts as state `off_site` with no code. `host_not_allowed` only comes from the gate itself.
3. **ARCHITECTURE said "a host whose robots.txt cannot be read ends the run `failed`" (low).** Only the start host's robots.txt does that. When the `www.` twin's robots.txt cannot be read, only the twin's pages fail.
4. **ARCHITECTURE could be read as saying `retrieveKnowledge` returns `KnowledgeFact` (low).** It returns `{ id, category, title, content }` only. `coreFacts` returns `KnowledgeFact[]`.

## What I changed

The Done-when check `git diff --numstat HEAD … | awk '$2 != 0 …'` runs against the step's own commit, so any edited line counts as a deletion. I therefore fixed all four problems by adding lines only:
- `docs/RUNBOOK.md`: one paragraph after the table. It gives the right cause of `knowledge_crawl_failed` and what happens to a stale crawl. It says where `off_site` and `host_not_allowed` come from, adds `knowledge_url_refused` as a code on the source, and lists the other page codes (`timeout`, `http_error`, `not_html`, `too_many_redirects`, the gate's codes).
- `docs/ARCHITECTURE.md`: one paragraph after "Flow" on the start host versus its `www.` twin, and one after the interface paragraph on what `coreFacts` and `retrieveKnowledge` return.

No code or test changed, so there is no behavioural fix to test.

## Checked and correct

- The procedure table (feature, grant, effect) matches the contract.
- These numbers match the code: crawl limits (60 pages, depth 3, 8 pages per slice, about 14 s, 16 MiB, 3 redirect hops), extraction bounds (8,000 characters, 1,500 tokens, 12 s, `CALL_LIMIT_MS` 14 s, `maxRetries: 0`), caps (80 website facts, 500 active facts), and 3 crawls per day counted with `countRequest` by tenant, bare host and UTC day.
- The five optional members of `AskModelInput` match the adapter.
- The tables, their states and statuses, the GIN `search` column and `restore` in `TENANT_TABLES` match the migrations and `tenant-tables.ts`.
- The exports named in the pure package exist, and so does the `@erp/knowledge/categories` subpath.
- The KPI readings in BUILD_REPORT match the TKNWS12b rows of `docs/KPI_LOG.md`.
- The five `FABLE_OWED.md` rows and the reuse lines (TKNWS01, 04, 05, 06, 07, 09) are there. No document presents a duplicate of existing code as new.
- `UI_DEFERRED.md` has the three SPEC rows with the procedures as built.
- `THIRD_PARTY.md` already has rows for all six server files and for more than six `packages/knowledge` files. Every file whose header says it was adapted from the owner's repository has its row, so no row was missing.
- The `DECISIONS.md` line matches the brief. The `HUMAN_TODO.md` item sits in section 5 (environment variables). No line written by another track was changed.
- No frozen contract file was changed.

## Commands run

- `pnpm verify`: exit 0, "verify: ok in 865.6 s".
- `node tools/checks/report.mjs --extras`: "report: ok".
- `node tools/checks/owner-docs.mjs`: ok.
- `pnpm check:licences`: "licences ok: 771 packages".
- Grep checks: three `| TKNW | TKNWS13b |` rows; both HOWTO headings; the BUILD_REPORT heading; `retrieveKnowledge` appears in ARCHITECTURE.
- The numstat/awk check on the five shared documents: exit 0 (lines added only).
