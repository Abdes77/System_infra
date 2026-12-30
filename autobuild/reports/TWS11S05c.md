STATUS: DONE

# TWS11S05c · Whose website it is, and the sitemap

Verify: exit 0 in 2304 s

(78,875 tests passed, 50 skipped; local test database rebuilt before. It ran after the last change to code and documents. See "The first full verify" below.)

## Done when

**1. The `Verify:` line** stands above, alone.

**2. `pnpm test packages/server/test/knowledge packages/server/test/procedures packages/server/test/isolation packages/api-contract/test` and `pnpm check:contract`**

- The four folders: `Test Files 151 passed (151)`, `Tests 4657 passed (4657)`, 532 s.
- `contract ok: 10 exports in range (30 days, 365 for -public) of 2026-12-24, 660 procedures compared`.

Cases in `packages/server/test/knowledge/confirm.test.ts` (14):

| Line of the brief | Case |
|---|---|
| `add` without `own`: `VALIDATION`, path `own`, nothing written, no reading of the day counted | "add: refused without the confirmation, which writes nothing and costs no reading of the day": 4 refusals, then the day's 3 readings are all there and the 4th is refused |
| a member without `customize` cannot confirm | the same case and the one for `crawl` (403) |
| `confirmed_at`, `confirmed_by`, audit `confirmed: true`, no person in the answer | the same case |
| kept: not asked again; removed with the source, a new one confirmed anew | the same case |
| `crawl` of a source from before the feature; another tenant's id is `NOT_FOUND`, with `own` too | "crawl: a source from before the feature needs the confirmation once" |
| the feature off: the input is ignored, only `confirmedAt: null` is new | "without the feature the confirmation is not asked for, and not kept when it is given"; existing cases of `procedures/knowledge.test.ts` |
| the refusal is made in the store, inside the change; two calls at once | "refuses inside the change, whoever calls" |
| a run queued before the feature was on: 0 requests, the code, pages and facts stay, also on its last attempt and when it runs again | "ends without a request: ..." (queued, under way, last attempt, public page) |
| reading it again with `own: true` goes on | "goes on once it is asked for with the confirmation" |
| one website: public pages not listed, not found, not counted; `kind` in list, read, crawl, remove | "a public page is no website ...", "keeps to one kind ..." |
| catalog | "the refusal has its text in the catalog" |

**3. Sitemap**, `packages/server/test/knowledge/sitemap.test.ts` (26 cases, local test server, real gate):

- From robots.txt, the default address, the twin's robots.txt, an index (2 further files, 3 in all, no index inside an index); a page only the sitemap knows is read, at depth 1.
- Another host, private addresses, another port, a file, a disallowed path: never asked for, 0 connections at the other host's server; a disallowed sitemap is not asked for.
- Three slow sheets and a slow sitemap: the first slice ends within 14 s, the calls share the 6 s, the start page is recorded.
- 302, 500, never, gzip bytes, 5 MB, HTML, no sitemap at all: the reading is as without one.
- 100 pages at most, after the page's own links, known pages left out, never over the 300 a source remembers.
- Feature off, or a public page: no request for a sitemap.

**Do the tests bite?** 11 changes to the code, one at a time, against the two new files (the guard in the job, both refusals in the store, both looks before the count, the kind in the count, index in index, known pages, HTML, a time of its own for the sitemap, the twin's robots.txt): 10 went red at once. "Index in index" stayed green, because the limit of 3 files hid it; I added a case, and it goes red now.

**4. `Screens owed`** is below.

## The first full verify

It ended with exit 1 in 2,399 s, with 14 failed tests and one failed hook.

- 13 failures came from this step: the isolation world has every feature on, so its valid `knowledge.sources.add` and `.crawl` now need `own: true`. I had not run the isolation folder before starting it. Repaired in the inputs (see Deviations).
- Two were outside the track, both on time limits and both on the "Unsteady" list: 'runSuite' of `tools/kpi/test/kpi.test.ts` and "a locked tenant answers 402" of `request-path.test.ts`. Both files pass alone (47 of 47). Row TWS11-S05c-2 in `autobuild/FINDINGS.md`.

A second run was stopped by me seconds after its start, because the database rebuild before it had been refused. The third is the one in the `Verify:` line.

## For the reviewer

- **A first reading without the confirmation while the feature is on?** Procedures, store and job each refuse; the job looks at every slice. What is left: features are cached for 30 s per process (`runtimeReader`, as everywhere). In the first 30 s after switching on, a process that still has "off" in its cache reads as before. No test covers that window.
- On the last attempt the run first closes the source as `knowledge_crawl_failed`, as before, and then writes `knowledge_confirm_own` over it. A run cut off between the two leaves the first code; still no request.
- **An address a link could not reach?** A sitemap's pages go through the same function as links (`crawlLinks`: `isCrawlable`, length, key) and are read by the same `readPage` (gate, robots.txt).

Reused: `readSitemap`, `sitemapsToAsk`, `MAX_SITEMAP_FILES` of `@erp/knowledge` (TWS11S03); the crawl's own gate wrapper, robots cache and the sheet reader, which is now `readExtra` for both. No package was searched for: the parser was there, the rest is platform code.

Deviations:

- `CrawlPageStore` has a new optional member `knownOf(urlHashes)`. The brief wants the first 100 pages "not known yet", and the store could only count.
- `removeSource` with `kind: 'public_page'` archives facts of origin `public`; the brief names only the `kind` input.
- `add`: `knowledge_one_source` comes before `knowledge_confirm_own`.
- When one file of a sitemap fails or time runs out, pages of files already read are kept, as with style sheets.
- Changed tests outside the "Owns" list, inputs or expected lists only:
  - `brand.test.ts`: the unconfirmed case, as the brief says; one list of requests now has `/sitemap.xml`.
  - `procedures/knowledge.test.ts`: `confirmedAt` in the compared answers.
  - `isolation-inputs/knowledge.ts` and `isolation/knowledge.test.ts`: `own: true` where a website is validly added or read. What they check is unchanged.
- Known limit of the brief's rule (row TWS11-S05c-1 in `autobuild/FINDINGS.md`): the default address is asked for at the host the person typed and no redirect is followed. A site typed as `example.com` that lives at `www.example.com` and names no sitemap in robots.txt is read by its links alone.

Skipped: none

Screens owed:

- The tick box "This website and its pictures belong to my company" when adding a website (`knowledge.sources.add` with `own: true`) and when reading one again whose `confirmedAt` is null (`knowledge.sources.crawl` with `own: true`). The refusal has the code `knowledge_confirm_own` at path `own`, its text is in the catalog. Until the box exists, the feature `knowledge.profile` stays off for workspaces that add a website by the screen.
