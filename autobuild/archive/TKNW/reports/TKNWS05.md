STATUS: DONE

# TKNWS05 · Site policy, sources store and crawl job through the gate

## Done when

- `pnpm verify` exits 0 (run in the background, full):
  `Tests 32581 passed | 30 skipped (32611)` … `verify: pnpm test ok in 673.9 s` / `verify: ok in 674.0 s` / `exit 0`.
- `pnpm test packages/server/test/knowledge/sources.test.ts packages/server/test/knowledge/crawl.test.ts`:
  - sources.test.ts: `Tests 12 passed (12)`. It covers the site and policy; add with the crawl queued in the same change; the refusals `https://10.0.0.1/` (ip_literal), `https://intranet.local/` (host_blocked), `https://shop.<APP_DOMAIN>/` (self_host), `https://x.example.com:8443/` (port), plus credentials, `ftp:` and garbage, with nothing written; a second source, and two parallel adds; a running crawl (just queued, crawling 29 min) refused, a stale one (31 min) accepted with pages back to `queued` and their hash kept; one `job.knowledge.crawl` event per accepted request; remove (pages deleted, unedited website fact archived, edited and manual facts kept, conflict, not found).
  - crawl.test.ts (KK1): `Tests 8 passed (8)`, `Duration 10.78s`. It covers every allowed page within depth 3 requested exactly once (35 pages on the host and its twin); no disallowed path ever requested; only the site's host and its twin called, with 0 connections to the off-site host; every call's policy equal to `sitePolicy`; at most 8 pages a slice, every slice under 16 s including the one with the hanging page (at least 4.5 s, so it really waited); the 60-page limit and the 300-row cap; the page states (read, failed http_error/timeout, off_site, disallowed ×4) with `pages_found` 31; robots `EgressError` (dns_failed), 5xx (robots_unavailable) and 4xx (allows all; the twin's rules still apply); a stale `crawling` source crawled again through `runJobsUntilIdle`; a last-attempt run leaves the source `failed`/`knowledge_crawl_failed`; a re-crawl of the unchanged site writes 0 `knowledge.page.changed` events and a site with one changed page writes 1.
- `pnpm test packages/server/test/isolation/jobs.test.ts`: `Tests 36 passed (36)`, including
  `✓ tenant job knowledge.crawl: runs for A while B and C hold marked rows; nothing of B or C is read into what it produces or changed`.
- `node tools/checks/egress-only.mjs` reports `egress-only ok: 1953 files read, 641 server files checked for outward calls, 10 allowed in tools/checks/egress-allow.json`. `pnpm check:licences` reports `licences ok: 771 packages`.
- `pnpm kpi:k1 --gate` (in the background): `K1: 0 leaks (1510 cases, 0 failed; tenant tables covered 68 of 68; tenant procedures covered 131 of 131; tenant jobs covered 33 of 33)`, `exit 0`.

## What was built

- `packages/server/src/knowledge/site.ts`: `siteOf`, `sitePolicy` (hosts = the site's two hosts, `maxRedirects: 0`, 5000 ms, 2 MiB).
- `packages/server/src/knowledge/sources.ts`: `listSources`, `readSource`, `addSource` (gate check through `egress().check`, one source per tenant under an advisory lock, job queued in the same change), `requestCrawl` (30-minute stale rule, pages reset with hash kept, `jobEvent('knowledge.crawl', { sourceId })`), `removeSource`. Event `knowledge.source.updated`. Audit `knowledge.source.add|crawl|remove`.
- `packages/server/src/knowledge/crawl.ts`: `readPage`, `crawlSlice`, `CrawlPageStore`, `CrawlLimits`, `DEFAULT_CRAWL_LIMITS`. It names no table and imports none of `sources.ts`, `items.ts` or `@erp/jobs`. Every call goes through the caller's gate with the caller's policy. Before each call the slice checks the signal, the time (elapsed + timeout + 1 s ≤ 14 s) and the bytes (bytes so far + `maxResponseBytes` ≤ 16 MiB).
- `packages/server/src/knowledge/crawl-job.ts`: `runKnowledgeCrawl`, user agent `VanyreBot/1.0 [(+KNOWLEDGE_CRAWL_INFO_URL)]`, `commitOf`-style writes refused after abort. Each page is one change: its row upsert, its link inserts `on conflict do nothing`, `knowledge.page.recorded`, and `knowledge.page.changed` when the text has at least 200 characters.
- `packages/server/src/knowledge/jobs.ts` (`registerKnowledgeJobs`, queue `bulk`, feature `knowledge.crawl`) and `index.ts`; listed in `registerServerJobs()`.
- Tests: `packages/server/test/knowledge/{site.ts,sources.test.ts,crawl.test.ts}`, `packages/server/test/isolation-jobs/knowledge.ts`.
- `.env.example` (`KNOWLEDGE_CRAWL_INFO_URL=`), catalog codes `knowledge.error.credentials_in_url` and `.too_long` (en and regenerated ar-XB), DECISIONS lines, and THIRD_PARTY rows for `crawl.ts`, `sources.ts` and the test site.

Rule 14/15 search: the work is a port of the owner's code, and the generic pieces were already installed. Reused: the gate `@erp/egress` (`egress()`, `checkUrl` via `check`, `createTestEgress`/`startTestServer`); `@erp/knowledge` (`robotsRules`/`ALLOW_ALL` on the npm package `robots-parser`, `extractPage` on `htmlparser2`, `orderFrontier`, `isCrawlable`, `pageKey`, `toHttps`, `siteHosts`, `MAX_*`); `@erp/jobs` (`defineJob`, `jobEvent`, `again`). There is no second fetch path, address check, robots parser or job runner. Ported from `crawl/job.ts` at 5e75fe36b576617e6b0c1c77781239d5c18196c1: `readRobots`, `readPage`, `requestWebsiteCrawl`, `MIN_PAGE_CHARS`, and the website of `crawl.db.test.ts`.

Deviations:
- `packages/server/src/jobs/index.ts` got two lines rather than one: the import of `registerKnowledgeJobs` and its call. Both are needed.
- `CrawlPageStore` has `known()` beside `queued()`, `fetched()` and `record()`, so the crawl keeps the 300-row cap itself. `record` upserts the page row, because the start page of a first run is not a row yet. `CrawlSliceResult.fetched` counts the pages recorded in that slice. See DECISIONS.
- `siteOf` also accepts an address without a scheme. `addSource` refusals carry the gate code as the message, plus `scheme`/`host_not_allowed` for a non-URL and `too_long` beyond 300 characters. Two catalog codes were added so each of these messages has a text. `readSource` was added. See DECISIONS.
- A robots.txt redirect to the twin's `/robots.txt` uses the twin's rules; any other robots redirect counts as no rules (RFC 9309 "unavailable"). A missing content type is read as HTML. See DECISIONS.
- On a last attempt the job closes the source `failed` and then still reads its slice. If that finishes, the source becomes `ready`; otherwise it stays `failed` with no `again`. A source removed during a run ends the run without a write. See DECISIONS.
- The FABLE_OWED row in the brief is the independent reviewer's last change, so this builder did not append it.

Skipped: none. No live check is needed: all calls go to local test servers through the real gate.

UI deferred (for `autobuild/UI_DEFERRED.md`): none built by this step. The sources screen (add or remove the website, ask for a crawl, see the status, `pages_found` and page states) waits for the procedures of TKNWS09 (`knowledge.sources.list|add|remove|crawl`), and TKNWS13 writes its row.
