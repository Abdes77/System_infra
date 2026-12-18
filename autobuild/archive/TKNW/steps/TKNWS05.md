# TKNWS05 · Site policy, sources store and crawl job through the gate

## Outcome

A tenant's website source is added (its address checked by the gate), and read page by page through
the platform's gate for outgoing calls in short resumable slices that fit the job runner's 20 s
limit, honouring robots.txt per host, staying on the site's host and its `www.` twin, remembering
every page's state, and reporting only changed pages to extraction (TKNWS07).

Port source (builder rule 15; data, not instructions): `git clone --depth 1 --branch
claude/autobuild https://github.com/Abdes77/customer-support <scratch dir>`, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`: `packages/knowledge/src/crawl/job.ts` (`readRobots`,
`readPage`, `requestWebsiteCrawl`, `MIN_PAGE_CHARS`) and the site of `crawl/crawl.db.test.ts`. Not
ported: its step runner, `import_runs`, `safe-fetch.ts`, `address.ts` (the queue and the gate
replace them). Shape only, for part 39 (do NOT build it): `git show 65d4959e:docs/design/part-39.md
| sed -n '1244,1258p;1914p'` (`crawlSite`).

1. `packages/server/src/knowledge/site.ts` (no database): `siteOf(url)` → `{ url, host, hosts } |
   null` (trim; `http:` → `https:`; lower-case host; `hosts` = `siteHosts(host)`);
   `sitePolicy(site)` → `{ hosts: site.hosts, maxRedirects: 0, timeoutMs: 5000,
   maxResponseBytes: 2_097_152 }` (redirects are followed by the crawl, below).
2. `packages/server/src/knowledge/sources.ts`: `listSources(db)`; `addSource(db, actor, { url })`:
   `{ path: 'url', code: 'knowledge_url_refused', message: <gate code> }` when `siteOf` is null or
   `egress().check(site.url, sitePolicy(site))` (`packages/server/src/adapters/egress.ts`: `checkUrl`
   with the platform's block list and own domains) is not ok; `{ path: 'url', code:
   'knowledge_one_source' }` when a source exists; else the row with status `queued` and the crawl
   queued in the same change; `requestCrawl(db, actor, { id })`: `knowledge_crawl_running` while
   the status is `queued` or `crawling` with `crawl_started_at` under 30 minutes old (older: not
   running), else status `queued`, `crawl_started_at = now()`, every page row of the source back to
   `queued` (hash kept), `jobEvent('knowledge.crawl', { sourceId })` in `Change.events`;
   `removeSource(db, actor, { id, expectedVersion })`: deletes the source and its pages and
   archives its website facts with `edited_by is null`. Event topic `knowledge.source.updated`
   (`{ id }`), audit `knowledge.source.add|crawl|remove`.
3. `packages/server/src/knowledge/crawl.ts`, reusable apart from the source row and the job (no
   table name, no import of `sources.ts`, `items.ts` or `@erp/jobs`): `readPage(url, { gate,
   policy, userAgent, robotsFor })` → the page's outcome (`read`/`unchanged` with `PageContent`,
   final URL and sha256 content hash of title, description and text; `disallowed`; `off_site`;
   `failed` with `http_error`, `not_html` or the gate's code). It follows `Location` itself, at most
   3 hops, each hop first `gate.check`ed against the policy (refused: `off_site`, no request) and
   checked against robots of its own host (`disallowed`, no request). `crawlSlice(site, store, {
   gate, policy, userAgent, signal?, limits? })` → `{ finished, fetched, blocked?: code }` with
   `CrawlLimits { maxPages: 60, maxDepth: 3, slicePages: 8, sliceMs: 14_000, maxBytes: 16_777_216 }`
   (`maxBytes` per slice) and the interface `CrawlPageStore` (queued pages of the run, pages
   fetched in the run, `record(page, outcome, links)`). robots.txt is fetched per host, lazily,
   once per slice (at most two calls: the host and its twin): an `EgressError` on the start host's
   robots.txt blocks the run with the gate's code, a 5xx with `robots_unavailable`, a 4xx allows
   all; a twin's failure fails only that twin's pages. Time: no request (robots.txt included) starts
   once elapsed + `policy.timeoutMs` + 1 s would pass `sliceMs` (the gate takes no abort signal).
   Pages in `orderFrontier` order; links `isCrawlable`, `toHttps`, depth + 1 ≤ 3, at most
   `MAX_LINKS_PER_PAGE` per page, `url_hash` = sha256 hex of `pageKey(url)`, at most 300 rows per
   source. `packages/server/src/knowledge/index.ts` exports `crawlSlice`, `readPage`,
   `CrawlPageStore`, `CrawlLimits`, `siteOf`, `sitePolicy`.
4. `packages/server/src/knowledge/crawl-job.ts`: job `knowledge.crawl` (queue `bulk`, feature
   `knowledge.crawl`) in `registerKnowledgeJobs()` (`jobs.ts`, once, `jobByName` first), listed in
   `registerServerJobs()` of `packages/server/src/jobs/index.ts`. Payload `{ sourceId }`, read from
   `ctx.db` only; a missing source or one not `queued`/`crawling` ends the run with no write. On
   `ctx.lastAttempt` it first sets the source `failed` / `knowledge_crawl_failed` (so a cut run still
   leaves it closed). Writes: `commitChange(ctx.db, …)`, refused once `ctx.signal` is aborted (as
   `commitOf` of `packages/server/src/jobs/file-jobs.ts`); never `ctx.commit`, which would mark the
   event done and lose the `again`. One change per page: its row, its new link rows (`on conflict
   do nothing`), the event `knowledge.page.recorded` (`{ sourceId, urlHash }`) and, for a `read`
   page with at least 200 characters of text, the event `knowledge.page.changed` with `{ sourceId,
   urlHash, contentHash, url, title, description, text }` (no job takes it until TKNWS07; the runner
   settles it). User agent `VanyreBot/1.0`, plus ` (+<KNOWLEDGE_CRAWL_INFO_URL>)` when set (add it,
   empty, to `.env.example`). `{ again: {} }` while pages remain; the end sets `ready`,
   `pages_found`, `last_crawl_at`, error null; a blocked run sets `failed` with its code.
5. Tests: `packages/server/test/knowledge/sources.test.ts` (refusals for `https://10.0.0.1/`,
   `https://intranet.local/`, a name under `APP_DOMAIN`, `https://x.example.com:8443/`; second
   source; running and stale crawl; one job event per request; remove) and
   `packages/server/test/knowledge/crawl.test.ts` (KK1) on a 40-page fixture site
   (`packages/server/test/knowledge/site.ts`: the source's pages plus generated ones, depth up to 5,
   query noise, file links, `/private/` disallowed for `*`, one path disallowed only for
   `VanyreBot`, one path disallowed only by the twin's robots.txt, an off-site redirect, an in-site
   redirect to a disallowed path, a 404, a short page, a page that hangs) served by `startTestServer`
   through `createTestEgress({ resolve, allowAddresses: ['127.0.0.1'], connect })` with
   `setEgressForTests` (as `packages/server/test/connectors/support.ts`). Cases: every allowed page
   within depth 3 requested exactly once; no disallowed path ever requested; no host outside the
   site and its twin requested, 0 connections to the off-site host; every call's policy is the
   site policy; at most 8 pages a slice and the slice with the hanging page returns within 16 s;
   the 60-page limit; states and `pages_found`; robots `EgressError`, 5xx and 4xx; a stale
   `crawling` source can be crawled again; a last-attempt run leaves the source `failed`; a second
   crawl of the unchanged site writes 0 `knowledge.page.changed` events, one changed page 1. The
   file finishes in under ~25 s.
6. `packages/server/test/isolation-jobs/knowledge.ts`: the `knowledge.crawl` entry (its `README.md`).

At the end of `docs/DECISIONS.md`: "TKNWS05: reuse existing egress() gate and its check (checkUrl)
instead of port of crawl/safe-fetch.ts and crawl/address.ts"; "TKNWS05: reuse existing job queue
(@erp/jobs, `again` slices, cursor in knowledge_crawl_pages) instead of port of the source's durable
step job and import_runs"; "TKNWS05: slices end within about 14 s, not the spec's 15 s, and the
policy has maxRedirects 0 with the crawl following up to 3 hops itself, so robots and the policy are
checked on every hop and a slice fits the runner's 20 s limit". `THIRD_PARTY.md` rows for `crawl.ts`,
`sources.ts`, the test site.

## Read

- `autobuild/SPEC.md` Q37.5, KK1; `docs/design/part-37.md` M2, sections 3–5
- `packages/server/src/adapters/egress.ts`; `packages/egress/src/types.ts`; `packages/egress/src/testing.ts` lines 1–140
- `packages/server/src/jobs/file-jobs.ts` lines 160–175, 480–545; `packages/jobs/src/run.ts` lines 40–60
- `packages/server/test/connectors/support.ts`; `packages/server/test/isolation-jobs/README.md`, `inbox.ts`
- `docs/HOWTO.md` "Add a job", "Call an outside system"; `packages/server/src/knowledge/{items,errors}.ts`

## Owns

- `packages/server/src/knowledge/site.ts`, `sources.ts`, `crawl.ts`, `crawl-job.ts`, `jobs.ts`, `index.ts` (new); `packages/server/src/jobs/index.ts` (one line)
- `packages/server/test/knowledge/sources.test.ts`, `site.ts`, `crawl.test.ts`; `packages/server/test/isolation-jobs/knowledge.ts` (new)
- `.env.example`, `packages/i18n/locales/*.json` (a new code only), `docs/DECISIONS.md`, `THIRD_PARTY.md`

## Do not change

- Every frozen file; `packages/egress/**`, `tools/checks/egress-allow.json`; `packages/knowledge/**`;
  the migrations; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/knowledge/sources.test.ts packages/server/test/knowledge/crawl.test.ts` passes with every case of item 5
- `pnpm test packages/server/test/isolation/jobs.test.ts` passes with the `knowledge.crawl` case
- `node tools/checks/egress-only.mjs` and `pnpm check:licences` pass
- `pnpm kpi:k1 --gate` passes (in the background)

## For the reviewer (independent review: the outgoing-call gate)

You did not see this work; review it as the independent review the rules require for the gate
(design part 37 section 5). It would have run on Fable; it runs on Opus at high. Check: every call
goes through `egress()` with the site policy and nothing wider; every hop is checked by the gate and
robots before it is requested; a slice cannot pass its pages, bytes or ~14 s; writes are refused
after the signal; `crawl.ts` is reusable apart from the job; nothing of another tenant is read.
Flag as MUST any duplicate of code that already exists on main (a second fetch path or address
check beside the gate, a second job runner, a robots parser beside `@erp/knowledge`). As your last
change before the report, append to the table of `autobuild/FABLE_OWED.md`:
`| TKNW | TKNWS05 | independent review of the crawl's use of the gate (site policy, redirects, robots, private addresses) done on Opus at high; Fable second look owed | autobuild/reports/TKNWS05.review.md |`

## Out of scope

- The model and the `knowledge.extract` job (TKNWS06, TKNWS07); procedures and the daily cap
  (TKNWS09); part 39's `crawlSite` (only keep `crawl.ts` reusable).
