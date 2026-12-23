# TWS11S05a · Facts from other sources, and the tables this track writes to

## Outcome

1. **Migration `4545_knowledge_ways_in.sql`** (tenant), additive:
   - `knowledge_sources`: the check on `kind` becomes `in ('website', 'public_page')`, added `not valid`; `confirmed_at timestamptz`, `confirmed_by uuid` (who said that it is the business's own), `found_by text` (null, or `website`, `tenant`, `search`), `declined_at timestamptz`. The unique index `knowledge_sources_host_idx` on `(tenant_id, host)` is
     replaced by two, in files of their own (below): two public pages may stand on one host, and also on a host like the website's.
   - `knowledge_items`: `file_id uuid`, `file_page int` (null; `file_page >= 1`, `not valid`), for TWS16.
   - `knowledge_crawl_pages`: `found jsonb` (what the page gives for the profile, at most 65,536 bytes as text), `pictures jsonb` (candidates and what became of them, at most 32,768), `says uuid[]` (the facts of the source the page states now). All null, checks `not valid`.
   `4546_knowledge_sources_website_idx.sql` and `4547_knowledge_sources_public_idx.sql`: `-- erp:no-transaction` as the first line and one statement each (`create unique index concurrently if not exists`; the check and the runner allow it only so): `(tenant_id, host) where kind = 'website'` and `(tenant_id, url) where kind = 'public_page'`.
   `4548_knowledge_ways_in_validate.sql`, after both exist: validates the checks, then, last, drops `knowledge_sources_host_idx`. Drizzle definitions (`packages/db/src/schema/tenant.ts`, `knowledgeItems` to `knowledgeCrawlPages`) and row factories (`packages/db/test/tenant-rows.ts`) follow; `TENANT_TABLES` (all knowledge tables are `restore`) stays as it is.
2. **Q45.1112.** In `extract.ts` a fact's origin is an input:
   ```ts
   export interface FactSource { origin: 'website' | 'public' | 'file'; audience: 'public' | 'internal'; fileId: string | null; page: number | null }
   export interface ChangedPage extends FactSource { /* the fields of today */ }
   ```
   - `changedPageOf` (it lists its fields by hand and drops every other one): the four fields may be missing (an event of an older build still in the queue): `website`, `public`, null, null. A value that is not allowed, `internal` with `website` or `public`, `file` without `fileId`, or `fileId`/`page` without `file`, makes the payload no page (null).
   - `insertFact` and the update write `origin`, `audience`, `file_id`, `file_page` and `taken_at = now()`. The update also sets `archived_at = null`: with `edited_by is null` nobody archived it by hand; it was archived because the source had stopped saying it (S09). **An archived row never counts as `unchanged`**: that branch goes on before the update, so a fact that comes back word for word would stay archived; it takes the update. A revived fact counts against the limits like a new one.
     **An existing fact's audience is never widened**: an update keeps `internal` when either side is.
   - Ranking (`better`, today every active public fact with an origin other than `website`): `manual`, `import` and `answer` outrank all three; `website` outranks `public`; `file` and `website` do not outrank each other. So for a `public` page `better` holds website facts too, and a website fact with the category and title of an unedited `public` fact is stored beside it as today (keys differ by source).
   - Limits: `MAX_WEBSITE_FACTS` 80 counts `website`; new `MAX_PUBLIC_FACTS = 40` counts `public`; `file` has `MAX_ACTIVE_ITEMS` only (TWS16 may set its own).
   - `websiteKey` keeps its name and prefix (`website:`), whatever the origin: the key is unique within a source. The count of `websiteCount` goes by the page's origin.
   - **Internal text and the model**: `runKnowledgeExtractIfAllowed` asks `mayLeave` for the reader `extract`. That reader is for public pages only (`readers.ts` says so), and the gate lets a page through at `public` and `all` without looking at its audience. A page whose `audience` is `internal` may leave only at `all`: after `changedPageOf` in `runKnowledgeExtract`, before any model call or count,
     `await ctx.db.read(readAiSends)` (`may-leave.ts`) must be `all`, else `ctx.commit(markPage(ctx, page, …))` with the code `ai_off`, handled as the gate does when the page is gone. `extract-gate.ts` imports `extract.ts`, so `AI_OFF` cannot be imported back: a constant `EXTRACT_AI_OFF = 'ai_off'` in `extract.ts`, and a case that it equals `AI_OFF`. No page made by this track is internal; TWS16's are.
3. **Feature key** `knowledge.profile` in `packages/config/src/features.ts` after `knowledge.crawl`, description "Reading the business profile, pictures and public pages from the web, and questions to the business; off unless granted". Every list that repeats the keys follows.
4. **Decisions** of this step: 4545 holds no `knowledge_questions` although the design's table says so (it is built three steps later and a committed migration is never edited: 4549); columns `file_id`, `file_page` come here because the event
   carries them; the host index was replaced, and why it takes four files.
5. **A finding, not a repair**: `read.ts` and `byDisplayOrder` (`packages/knowledge/src/rank.ts`) put facts of origin `website` last and every other origin before them, so a `public` fact would stand before what the own website says. Files of TWS5, whose S12 to S16 are open: one row in `autobuild/FINDINGS.md` and one line `For the chain session:` asking TWS5 to place `public` after `website`.

## Overlap with TWS5 in `extract.ts`

TWS5S07 put three things there: `knownFacts` reads `audience = 'public'` only; `storeWebsiteFacts` skips a proposed fact whose quote is an internal fact's of the same source; `better` counts public facts only. The first two stay word for word, the third keeps its audience and gains the ranking above. The query of `active` already reads `origin` and `audience`: no second query. The comments above `storeWebsiteFacts` and `MAX_WEBSITE_FACTS` follow the change. The quote rule does not apply to a page that is itself `internal`. TSI1 is not on this branch (checked at the merge of 23 December 2026).

## Read

- `autobuild/steps/TWS11-common.md`; `packages/server/src/knowledge/{extract,extract-gate,may-leave,items}.ts`; `packages/db/migrations/tenant/{3700,3701,3702,4540,4543,0952}*.sql`
- `packages/server/test/knowledge/extract.test.ts`, `extract-gate.test.ts`; `docs/HOWTO.md` "Add a migration"

## Owns

- 4545 to 4548, the definitions and lists above, the named changes in `extract.ts`, one entry in `features.ts`; new test `packages/server/test/knowledge/extract-origin.test.ts`; the lines of items 4 and 5

## Do not change

- `model.ts`, `extract-gate.ts`, `verifyFacts`; existing cases of `extract.test.ts`; `crawl-job.ts` (S05b sends the new fields)

## Done when

- the `Verify:` line of the common file stands in the report, alone at the start of its line
- `pnpm db:migrate && pnpm db:migrate` and `pnpm check:migrations` pass; K4's rule holds: the app before this step can go on writing (its inserts name no new column)
- `pnpm test packages/server/test/knowledge packages/server/test/isolation packages/db/test` passes, with cases for: an old payload; each refused combination; a public fact (origin, `taken_at`, limit 40, outranked by a website, manual and answer fact); a file fact with file, page and `internal`; `internal` at `public` never reaches the scripted model and at `all` does; an internal fact stays internal after an update from a public page; a revived fact, also one whose title, content, quote and address are the same as before; a person's edit wins the race as before (F-34)
- `git diff --numstat` shows `extract.ts` with at most 90 lines added and 35 removed

## For the reviewer

Can a fact of an internal source become public, or an edited one be overwritten, by any order of two events? Is an event of an older build read as before?

## Out of scope

- Who sends `public` events (S05b, S07); archiving what is gone (S09); files (TWS16).
