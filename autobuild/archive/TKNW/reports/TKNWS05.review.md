# TKNWS05 review: site policy, sources store and crawl job through the gate

This is the independent review of how the crawl uses the outgoing-call gate (design part 37 section 5), done on Opus at high. Diff reviewed: 532c8f51..dcf54b38.

## Problems found

1. **The crawl could loop without end (serious: correctness and politeness).**
   - **Where:** `crawlSlice` in `packages/server/src/knowledge/crawl.ts`.
   - **What happened:** a page cut off by the slice's time or byte rule stayed `queued`. When that page was the first page of the slice, the next slice started with the same page and was cut off at the same point. The page then stayed first in `orderFrontier` order in every later slice.
   - **When it happens:** for example, a slow robots.txt followed by a few slow redirect hops (each under the 5 s timeout), or an answer of about 4 s at each of 4 hops. Each such slice recorded 0 pages and returned `{ again: {} }`. `@erp/jobs` has no limit on continuations, so the job kept asking the site again and again, and the source stayed `crawling`.
   - **Fix:** when the first page of a slice cannot finish inside the slice (and the signal is not aborted), the page is now recorded `failed` with the gate's code `timeout`. Every slice now records at least one page, so a run ends within its 60-page limit.
   - **Test:** `crawlSlice › moves on when the first page of a slice cannot be read within the slice` in `packages/server/test/knowledge/crawl.test.ts`. It uses an in-memory `CrawlPageStore` and a gate whose pages redirect slowly. It fails without the fix: the result was `fetched: 0` and nothing was recorded.

2. **robots.txt redirects not to the twin are read as "no rules" (minor, not changed).**
   - The builder recorded this choice in `docs/DECISIONS.md`, and RFC 9309 allows a crawler to treat an unreachable robots.txt as unavailable.
   - It differs from `robotsForStatus` of `@erp/knowledge`, which treats a redirect it does not follow as closed.
   - The brief allows at most two robots.txt calls a slice, so following same-host redirects would go beyond the brief. Left as it is.

3. **Redirect targets skip the `isCrawlable` path filter (minor, not changed).** A redirect to `/login` or to a file is still requested, but only after the gate and robots checks. This does not cross the gate or the site boundary.

## What I checked and found right

- **One way out.** Every call goes through `egress()`, using the site policy and nothing wider: the two hosts, port 443, `maxRedirects: 0`, 5 s, 2 MiB. There is no second fetch path, address check, robots parser or job runner. The crawl reuses `robotsRules`, `extractPage`, `orderFrontier`, `isCrawlable`, `pageKey`, `toHttps` and `siteHosts` from `@erp/knowledge`, and `defineJob`/`again` from `@erp/jobs`.
- **Every hop is checked.** Each hop is `gate.check`ed first: if refused, it is `off_site` and nothing is requested. It is then checked against its own host's robots.txt: if refused, it is `disallowed` and nothing is requested. At most 3 hops are followed.
- **Slice limits hold.** Before every call (robots.txt included) the wrapper checks:
  - the signal;
  - elapsed + timeout + 1 s against 14 s (the gate's deadline covers DNS, so the last call starts by 8 s);
  - bytes so far + 2 MiB against 16 MiB.

  Pages a slice are checked before each page.
- **Writes after the signal are refused.** `commitChange(ctx.db, …)` is refused once `ctx.signal` is aborted, as `commitOf` in file-jobs does. `ctx.commit` is never used, so `again` is not lost.
- **`crawl.ts` stands apart from the job.** It names no table and imports none of `sources.ts`, `items.ts` or `@erp/jobs`.
- **No other tenant is read.** Every query filters `tenant_id = tx.tenantId` on `ctx.db`, and the payload carries only a UUID. The `knowledge.crawl` isolation entry passes.
- **Adding a source is checked by the gate.** `addSource` runs `egress().check` with the site policy: IP literal, `.local`, `APP_DOMAIN`, port and credentials are all refused, and nothing is written. One source per tenant is enforced under an advisory lock, and the job event is written in the same change.
- **The rest of the store.** The 30-minute stale rule, pages reset with their hash kept, removal and archiving, and `lastAttempt` closing the source `failed` all behave as the brief says.
- **Tests are honest.** I found no weakened or mocked-away assertion. They cover every case of item 5 against the real gate and a local HTTPS server, including 0 connections to the off-site host.
- **Copied files and frozen files.** `THIRD_PARTY.md` has rows for `crawl.ts`, `sources.ts` and the test site (owner's own code). Nothing was copied from n8n or any SPEC section 4 project. The step changed no frozen contract file.

## Changed by this review

- `packages/server/src/knowledge/crawl.ts`: `crawlSlice` records a first page that cannot finish as `failed`/`timeout`, and the header comment says so.
- `packages/server/test/knowledge/crawl.test.ts`: added the `crawlSlice` progress test.
- `autobuild/FABLE_OWED.md`: appended the TKNWS05 row the brief asks for.

## Commands run

- `pnpm verify`: `Tests 32582 passed | 30 skipped`, `verify: ok`, exit 0.
- `pnpm test packages/server/test/knowledge/crawl.test.ts packages/server/test/knowledge/sources.test.ts`: 21 passed.
- `pnpm test packages/server/test/isolation/jobs.test.ts`: 36 passed.
- `node tools/checks/egress-only.mjs`: ok.
- `pnpm check:licences`: ok.
- `pnpm kpi:k1 --gate`: not run again. The fix touches no tenant query; the builder's run reported 0 leaks.
