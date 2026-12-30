# Review of TWS11S05c · Whose website it is, and the sitemap

The confirmation holds: no way to a first reading without it was found. The sitemap gets nothing read that a link could not. One fault was found in the code and repaired; four tests were missing or had lost their point. No frozen contract file changed, no file was copied, no migration.

## Found and changed

1. **On a second reading of a larger site the sitemap was never asked for: serious.** `requestCrawl` puts every known page back in the queue, and `orderFrontier` goes by `pagePriority`, where the start page stands at 0 and a service page above it. A sitemap adds up to 100 pages. With 60 or more promising ones, the 60 pages of a run are used up before the start page comes: no sitemap, no style sheets, and the start page's own finds are missing when the profile is joined. The 30 days of S09 would have met the same. Seen by running it (150 service pages).
   - Repair in `packages/server/src/knowledge/crawl.ts`: a run with `sitemap` reads the start page first. Without the feature the order is as before. Line in `docs/DECISIONS.md`.
   - Test: "starts with the start page: its sitemap is asked for again, a page new in it is read" (`sitemap.test.ts`).
2. **An isolation case had lost its point, medium.** In `packages/server/test/isolation/knowledge.test.ts` the queued sources of B and C stand there so that "a run that found the source would read the site". Not confirmed, such a run would now end without a request, and "no gate calls" would prove less. They are confirmed now. Nothing was loosened.
3. **Missing cases, medium**, each red now when the code is broken:
   - `knownOf` of the job's own store: giving back nothing left all tests green (in the case of 1);
   - a source confirmed once, confirmed again by another person: the first date and person stay (`confirm.test.ts`);
   - a store that cannot say what it knows: the start page is recorded with its own links (`sitemap.test.ts`).
4. **Open points, small**: `TWS11-S05c-1` now says who closes it; new row `TWS11-S05c-3` (below).

## The points the builder named

| Point | Judgement |
|---|---|
| Features kept 30 s in each process | Harmless: a worker with "off" goes on with what it was doing already; a slice ends within 14 s and the next looks anew. No profile value comes of it. Row S05c-3, for S11b (a sentence in the runbook). |
| Last attempt writes `knowledge_crawl_failed` first, then `knowledge_confirm_own` | Right: closing first keeps the source from hanging when the look at the feature fails. No request in either case. New, found by reading and not run: a confirmed new request that falls between that run's first look and its closing is closed too, as before this step. Row S05c-3, for S09. |
| Can a sitemap reach more than a link? | No: `readSitemap`, then `crawlLinks` (the same function as for links), then `readPage` (gate and robots.txt). |
| Default address at the typed host only | As the brief says. Row S05c-1, for S10b if the recorded sites show pages missed. |
| `knownOf` optional, `public` facts archived, order of the two refusals of `add`, pages of files already read kept | Agreed. |

Two calls at once, an old source, a retry: the store decides inside the change, under the row's lock or the tenant's lock; the job looks at `confirmed_at` in every run, on its last attempt too.

## What was run

- Before any change: `confirm`, `sitemap`, `brand`, `crawl`, `sources` and `procedures/knowledge` tests: 132 of 132.
- 17 changes put into the code one at a time, against `confirm` and `sitemap` tests: 13 red, 4 green. Three of the four are red with the new cases. The fourth (`isCrawlable` left out of `crawlLinks`) stays green in these two files because `readSitemap` applies the same rule before it.
- A probe of my own, removed afterwards, all as wished:
  - robots.txt and start page of 4.3 s each, sheet and sitemap that never answer: slices of 8.7 s and 4.4 s, the start page recorded;
  - a run cut off while the sitemap hangs: nothing written, the next run reads all;
  - two sitemaps of 24,000 entries: the whole reading in 0.4 s;
  - 40 tenants with a source of an older build, 5 runs and unconfirmed requests at once in random order, then runs beside a confirmed request: 0 requests before the confirmation, and all 40 read after it.
- After the last change to code and tests: `pnpm test packages/server/test/knowledge packages/server/test/procedures/knowledge.test.ts packages/server/test/procedures/knowledge-profile.test.ts packages/server/test/isolation packages/api-contract/test`: exit 0, 85 files, 3,765 tests, 385 s.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `pnpm check:contract`: exit 0.
- Not run: the full `pnpm verify` (not a reviewer's to run) and the rest of `packages/server/test/procedures`; no procedure was changed in this review.

## Callers followed

- `addSource`, `requestCrawl`, `removeSource`, `listSources`, `readSource`: product code calls them in `procedures/knowledge.ts` only, always for websites. No app and no tool calls `knowledge.sources.add` or `.crawl`, so nothing sends `own` yet.
- `crawlSlice` and `CrawlPageStore`: `crawl-job.ts` only (exported by `knowledge/index.ts`). `runKnowledgeCrawl`: `jobs.ts` only.
- `sourceOut` and `knowledgeSourceSchema`: `list`, `add` and `crawl`.
- `crawlLinks`: links of a page and pages of a sitemap. `readExtra`: style sheets and sitemaps.

## Files read

- The brief, the common file, the builder's report, part of the hand-over; the lines about `requestCrawl` and the confirmation in the later briefs; `TWS11S11b.md`.
- `packages/server/src/knowledge/`: `crawl.ts`, `crawl-job.ts`, `sources.ts`, `site.ts`, `jobs.ts`, part of `brand.ts`.
- `packages/server/src/procedures/knowledge.ts` (the sources part); `middleware/tenant-state.ts` and part of `middleware/runtime.ts`.
- `packages/knowledge/src/profile/sitemap.ts`, `frontier.ts`, part of `html.ts`.
- `confirm.test.ts`, `sitemap.test.ts`, the change to `brand.test.ts`, part of `site.ts`; `isolation-jobs/knowledge.ts`; parts of `isolation/knowledge.test.ts` and `isolation/world.ts`.
- The step's changes to the contract, the isolation inputs, `procedures/knowledge.test.ts`, `docs/DECISIONS.md` and `autobuild/FINDINGS.md`.

`autobuild/state.json` was already changed when the review began; it is the orchestrator's and I did not touch it.
