# TWS11S05b · Into the crawl: every page read fills the profile

## Outcome

A website that is read also gives the business profile (Q45.1113, Q45.1101, Q45.1102, Q45.1104). With the feature `knowledge.profile` off nothing is different from today, in the database and in what is asked for.

1. **`packages/knowledge/src/html.ts`**: `PageContent` gains `contacts: readonly PageContact[]` (`mailto:` and `tel:` links, decoded, without query, at most 40, not from hidden parts), `lang: string | null`, `siteName: string | null` (`og:site_name`, at most 200). A raw `<title>`, description, `og:site_name`, `alt` or link text is cut to 2,000 characters before it is cleaned. **Depth**: `htmlparser2` slows down with the square of the open elements (a 2 MiB page of `<b>` holds the
   worker for minutes today), so reading stops when 512 are open; what was read until then counts and `truncated` is true. `title`, `description`, `text`, `links`, `structured` of every other page stay the same to the letter: the content hash must not move.
2. **Exports**: all new names of S01 to S04 in `packages/knowledge/src/index.ts`, by name. **The binding to TWS5's type is here**: a type-level test (`packages/knowledge/test/profile/binding.test.ts`) that `MergedValues` (S04) is assignable to `Omit<ProfileValues, 'logoId'>` and `BusinessProfile` to `KnownProfile`; and a run-time test that every value the four readers
   gave in their fixtures passes `parseProfileValue`. Where a reader gives a form the profile refuses, repair the reader (S01 to S04 are done; their files are yours now).
3. **`crawl.ts`**: the outcomes `read` and `unchanged` carry `html: string` and `styles: readonly string[]`. The sheets are asked for **inside `crawlSlice`**, through its own gate wrapper (time, bytes, signal) and its robots.txt answers, which nobody outside can reach: `CrawlSliceOptions` gains `styles?: (html: string, url: string) => string[]`; when it is set and the start page
   (depth 0) was read, `crawlSlice` asks for the addresses it gives before it records the page. Everything besides the start page itself (these sheets and S05c's sitemap) shares **one budget `START_EXTRAS_MS = 6_000`** within `sliceMs`: each call's timeout is what is left of it, at most 5 s, and none starts that does not fit the slice. `SliceOver` in an extra call means fewer extras, never an unrecorded page. A slice stays within its 14 s.
4. **New `packages/server/src/knowledge/brand.ts`**:
   ```ts
   export interface PageRead { url: string; address: string; html: string; structured: readonly unknown[]; contacts: readonly PageContact[]; styles: readonly string[] }
   export interface PictureCandidate { src: string; alt: string | null; role: 'logo' | 'photo'; state: 'new' | 'stored' | 'refused'; code: string | null }
   export interface PageFinds { found: PageFound; outside: string[]; pictures: PictureCandidate[] }
   export function onPageRead(page: PageRead, from: 'website' | 'public'): PageFinds;
   export async function saveFinds(db: TenantDb, actor: Actor): Promise<{ changed: string[]; questions: readonly MergeQuestion[] }>;
   ```
   - `url` is where the page was read (addresses on it are resolved against it), `address` is what is kept: `finalUrl` when it has at most 300 characters, else the page row's `url`, as `extract.ts` does. A redirect may lead to an address of any length, and `saveProfile` refuses **all** fields for one address over 300. `onPageRead` puts `address` into every `Found.url` and `PageFound.url`.
   - `onPageRead` is pure: it reads the page once more with `extractPage(html, url, { maxChars: 200_000 })` (the 12,000 characters of the facts lose the footer, where contact details stand), calls `contactFrom`, `hoursFrom`, `socialFrom`, `brandFrom` (colours only from the start page), `picturesOf`. `outside`: at most 40 `https:` addresses of other hosts, from links and `sameAs`, for S07. `pictures`: at most 20 a page, logo candidates first; only
     addresses of the site itself (`sameSite`). A value `parseProfileValue` refuses is left out. The result fits the columns `found` (with `outside`) and `pictures`: longer lists are cut from the end.
     **One budget: `extractPage` twice and all readers together take at most 1,500 ms for the worst page**; when they do not, lower a reader's input bound, not the test. An error in it is caught: the page is recorded without finds and the log gets a code.
   - The style sheets: **only for the start page** (depth 0): at most 3 of `styleSheetsOf`, 512 kB together (each call's `maxResponseBytes` is what is left), type `text/css`, robots.txt kept, no redirect followed. A failure gives fewer sheets, never a failed page. `off_site`, private addresses and other ports are refused by the gate.
   - `saveFinds`: reads `found` of all pages of the tenant (website and confirmed public pages, in state `read` or `unchanged`), `mergeProfile((await readProfile(db)).profile, pages)`, then `saveProfile(db, actor, fields)` with `from` and `url` of each field. It is safe to run twice: `saveProfile` writes nothing when nothing changed. A field `saveProfile` names in `kept` raises no question. `saveProfile`
     lets `public` replace `website`; rule 2 of `mergeProfile` is what prevents it, so never call `saveProfile` for finds by another way.
     **An error in `saveFinds` never fails the reading**: anything but a cut-off run is caught, logged with a code, the audit row of the finish says `finds: "failed"`, and the source ends `ready`.
5. **`crawl-job.ts`**: `runtimeReader` (as `extract.ts` uses it) says whether the tenant has `knowledge.profile`; only then, and only for a source with `confirmed_at` (S05c fills it; your tests set it), `record` calls `onPageRead` before its change and writes `found` and `pictures` in the same change as the page's row (states of a picture address that was there stay). A page no longer read as HTML
   gets null in both. When the run ends with `ready`, `saveFinds` runs **before** the finishing change, so a run cut off between the two does it again. The event `knowledge.page.changed` gets `origin` (`website`, or `public` for `public_page`), `audience: 'public'`, `fileId: null`, `page: null`.
6. `questions` are returned and counted in the audit row (names of fields only); S08 stores them.
7. Rows for `brand.ts` in `knowledge-door-allow.json`. No line in `profile.ts`.

## Read

- `autobuild/steps/TWS11-common.md`; the four modules' headers and signatures under `packages/knowledge/src/profile/`; `packages/knowledge/src/profile/fields.ts`; `packages/knowledge/src/html.ts`
- `packages/server/src/knowledge/{crawl,crawl-job,profile,site}.ts`; `packages/server/test/knowledge/{site,support,crawl.test}.ts`

## Owns

- the files named; new tests `packages/server/test/knowledge/brand.test.ts`, `packages/knowledge/test/profile/binding.test.ts`; additions to `packages/knowledge/test/html.test.ts` (an expected object that is compared whole gets the three new keys)

## Do not change

- `extract.ts`, `sources.ts`, `profile.ts`, `fields.ts`; limits of the crawl

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm test packages/knowledge packages/server/test/knowledge packages/server/test/isolation` passes with cases through `runKnowledgeCrawl` and the local test server: the profile after a reading (name, address, phone, mail, hours, colours, each with `from`, `url`); read again without a change: no new version, no audit row; a person's value stays; feature off or source not confirmed: `found` null, no style sheet asked for, no profile; a run cut off before the finishing change ends right when run again
- hostile cases: a redirect to an address of 2,000 characters (the profile is saved, with the row's address); `saveFinds` that throws (the source is `ready`); a title, a description, an `og:site_name`, an `alt` and a link text of 1 MiB of blanks; a style sheet on another host, on `http:`, on a private address, behind a redirect, of 5 MB, that never ends; 2 MiB of `<b>` read by `extractPage` in under 1,000 ms; through `runKnowledgeCrawl`: a page at every limit at once blocks the worker for at most 1,500 ms (the delay of the event loop, best of three), and slow robots.txt with three sheets that never answer end the slice within 14 s; a page whose JSON-LD holds `__proto__`; page text that tells the reader to set a value
- one `extractPage` case per existing fixture shows the same content hash as before

## For the reviewer

Follow one request for a style sheet through the gate and name the line that refuses each hostile case. Can a page make the slice run over 20 s? Can a public page change a field the own website gave?

## Out of scope

- The confirmation and the sitemap (S05c), pictures' bytes (S06), questions (S08).
