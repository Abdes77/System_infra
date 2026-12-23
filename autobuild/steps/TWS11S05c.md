# TWS11S05c · Whose website it is, and the sitemap

## Outcome

1. **Confirmation** (Q45.1107). In a workspace with `knowledge.profile`, a website is read only after an administrator confirmed that the website and its pictures are the company's own.
   - Contract: the inputs of `knowledge.sources.add` and `knowledge.sources.crawl` gain `own: z.literal(true).optional()`; `knowledgeSourceSchema` gains `confirmedAt: z.string().nullable()`. Without the feature the input is ignored and all is as today.
   - With the feature: `add` without `own` → `VALIDATION`, path `own`, code `knowledge_confirm_own`, before the day's count is touched and nothing written; with it the row gets `confirmed_at = now()` and `confirmed_by`. `crawl` of a source without `confirmed_at` (added before the feature was on) needs `own: true` in the same way and stores it in the change that queues the reading. Once kept it is
     not asked again; removing the source removes it, and a new one is confirmed anew.
   - `sources.ts`: `addSource(db, actor, { url, own?: boolean, mustConfirm?: boolean })`, `requestCrawl(db, actor, { id, own?: boolean, mustConfirm?: boolean })`: `mustConfirm` is what the handler read from the tenant's features; the refusal is made in the store, inside the change, so no other caller gets past it. Audit: `confirmed: true`, no address beyond the host already there.
   - The catalog: `knowledge.error.knowledge_confirm_own`: "Confirm that this website and its pictures belong to your company."
   - In the crawl itself: while the feature is on, a run whose source is not confirmed (queued before the feature was switched on, or by an older build) **ends without a request**: the source becomes `failed` with `last_error_code = 'knowledge_confirm_own'`, its pages and facts stay. Reading it again with `own: true` goes on. The case of S05b that reads an unconfirmed source without finds changes to this.
2. **One website** (`knowledge_one_source`): the count in `addSource` and in the handler is for `kind = 'website'` only. `listSources(db)` and `knowledge.sources.*` keep to `kind = 'website'` (an id of a public page is `NOT_FOUND` there); `KnowledgeSource.kind` is `'website' | 'public_page'` in the store, the contract's enum stays `['website']`. `listSources(db, { kind? })`, `readSource(db, id, { kind? })` and the inputs of `requestCrawl` and `removeSource` take `kind?: 'website' | 'public_page'`, default `website`; an id of the other kind is as if it were not there. None of them looks at the kind today. (S07 and S09 call `requestCrawl` with `kind: 'public_page'`.) `read.ts` filters by `kind = 'website'` already. This filter must stand in the store, not only in the handler: a build that goes back behind this track has none (S07, item 6b; the runbook of S11b).
3. **Sitemap** (Q45.1103). `CrawlSliceOptions` gains `sitemap?: boolean`; `crawl-job.ts` sets it with the feature on, for `kind = 'website'` only. When the start page (depth 0) was read and before it is recorded, `crawlSlice` asks for `sitemapsToAsk(robotsText, site.url)`, each through the slice's own gate wrapper (its bytes and signal, and what is left of `START_EXTRAS_MS`, 6 s for style sheets and sitemap together, S05b; the sheets go first), with `sitePolicy`, allowed by robots.txt, no redirect, any type but HTML; an index gives at
   most 2 further files; 3 in all (`MAX_SITEMAP_FILES`). The first 100 pages of `readSitemap` that are not known yet join the start page's links at depth 1, after the page's own links; `MAX_SOURCE_PAGES` still holds. When time or bytes are used up, or anything fails, the start page is recorded without them: a sitemap never blocks, delays or fails a reading, and is not asked for again in this run.
   The slice's robots cache holds only the rules (`RobotsVerdict`): keep the text behind the start host's rules beside them (its own answer or its twin's); it is not asked for twice. An index gives addresses in `SitemapRead.sitemaps`; what a file named by an index names in turn is never asked for.
4. Decisions to write down: `own` is an input of the two existing procedures, so no new procedure; the sitemap gives at most 100 of its 500 addresses, because a reading has 60 pages.

## Read

- `autobuild/steps/TWS11-common.md`; `packages/server/src/knowledge/{sources,crawl,crawl-job,site}.ts`; `packages/server/src/procedures/knowledge.ts` (`sources`); `packages/api-contract/src/contract/knowledge.ts`; `packages/knowledge/src/profile/sitemap.ts` (header)
- `packages/server/test/procedures/knowledge.test.ts`; `packages/server/test/knowledge/{sources,crawl}.test.ts`, `site.ts`

## Owns

- changes in `sources.ts`, `crawl.ts`, `crawl-job.ts`, the handlers of `sources`, the contract's `sources`, two catalog texts; new tests `packages/server/test/knowledge/{confirm,sitemap}.test.ts`

## Do not change

- Meta, feature and grant of existing procedures; existing cases of the tests above (a compared answer gets `confirmedAt`); any frozen file

## Done when

- the `Verify:` line of the common file stands in the report, alone at the start of its line
- `pnpm test packages/server/test/knowledge packages/server/test/procedures packages/server/test/isolation packages/api-contract/test` and `pnpm check:contract` pass with cases for each line of items 1 and 2, among them: the refusal costs no reading of the day; a member without `customize` cannot confirm; a run queued before the feature was on makes 0 requests and leaves the code, also on its retry; another tenant's id is `NOT_FOUND`; the feature off changes no answer but for `confirmedAt: null`
- sitemap cases with the local test server: from robots.txt; the default address; an index; a page of another host, a private address and a disallowed path never asked for (0 requests at that server); three slow sheets and a slow sitemap together: the slice ends within 14 s and the start page is recorded; a sitemap that answers 302, 500, never, gzip bytes, 5 MB; a page only the sitemap knows is read; feature off: no request for a sitemap
- the report names under `Screens owed`: the tick box "own website" at adding and reading; until it exists the feature stays off for workspaces that add a website by the screen

## For the reviewer

Is there a way to a first reading without the confirmation while the feature is on (two calls at once, an old source, a retry of the job)? Does a sitemap get an address read that a link could not?

## Out of scope

- Public pages (S07), our own websites and the reading every 30 days (S09).
