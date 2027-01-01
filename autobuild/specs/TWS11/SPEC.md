# Spec of track TWS11: ways into the knowledge base

Part 45 (`docs/design/part-45.md`, section 6). Fills the profile, the pictures and the facts from the previous website, from public pages about the business and from the tenant's answers, and keeps them fresh.

Step ids are `TWS11S01` and so on; requirement ids `Q45.<n>`. Migrations 4545 to 4549. Feature key `knowledge.profile`. Branch `claude/final-build-tws11`.
Needs: TWS5 and TWS18 in `main`. Steps S01 to S04 are pure functions and may start before (`claim --early`). This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- `crawlSlice(site, store, options)`, `readPage(url, options)` (`packages/server/src/knowledge/crawl.ts`) with `sitePolicy`: https only, public addresses only, robots rules by `robots-parser`, 60 pages a run, depth 3, 2 MiB and 5 s a call. `extractPage` (`packages/knowledge/src/html.ts`) gives title, description, text, links and `structured` (JSON-LD);
  `structured` is not passed on, `mailto:` and `tel:` links are dropped, there is no sitemap, no picture, no colour.
- Facts are made by the job `knowledge.extract` on `knowledge.page.changed`; TSI1 (chain E) rewrites `extract.ts` and `model.ts`. This track makes one additive change there (Q45.1112), on whatever `main` holds then.
- `insertFact` in `extract.ts` writes the origin `website` as a fixed word, and the event `knowledge.page.changed` carries no audience, file or page.
- One source per tenant today, three readings a day, no new reading by itself. `saveProfile`, `knowledge_profile`, `knowledge_images` (TWS5).

`readKnowledge(db, reader, ask)` (`packages/server/src/knowledge/read.ts`, TWS5) → `{ facts: { id, category, title, content, origin, byPerson, pinned, sourceUrl, takenAt }[], profile, images, website, pages, withheld, revision }`; the reader
`website` speaks to the public and to a model. The tenant's setting `knowledge`/`ai.sends` (`off`, `public`, `all`) is applied inside it.

## Rules that hold for every step

- The tenant comes from the host, the handle or the job, never from an input. Tenant rows only through
  `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`;
  ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in
  `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a Drizzle definition, a row factory, its line in
  `client-role.extras.json`, and the restore kind of design section 4. The app's role gets every right on a new table by default: what it
  must not do is refused by a trigger (pattern: `tenant_fn.records_legacy_guard`, `0250`), because `docs/contracts/tenancy.md` 1.5 forbids the
  app's role any call into `tenant_fn` and any grant on single columns. `apps/site` runs with the role `client`, like `apps/portal`. Migrations are additive and use this track's numbers only.
- **What a stranger causes leaves only ids and codes in the audit row and in the event**: never an answer, a name, an e-mail address, a phone number, a landing or
  referring address, a visitor's id or a token. Audit rows cannot be deleted (`docs/contracts/tenancy.md` 5.3) and are kept seven years, so what stands there cannot be erased.
- Jobs: `defineJob`, `enqueueJob(tx, job, payload)` inside the change that causes them, `ctx.idempotencyKey`. A job may be
  killed at any point and may run twice.
- Built-in text comes from the catalog; a missing environment variable switches the feature off and says so, it never stops an app.
- A list several tracks add to (parts, routes, features, jobs, tables, AI tasks) gets one line, in the order of the key.
- `packages/config/src/features.ts`: new keys start off. An API procedure names its feature key.
- The gates are those of `autobuild/COORDINATION.md` section 7; each builder report carries `Verify: exit 0`.
- Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2, on the branch with the current `main` merged in.

## Requirements

- **Q45.1112 Facts from other sources.** The event, `insertFact` and the update of a fact take `{ origin: 'website' | 'public' | 'file'; audience: 'public' | 'internal'; fileId: string | null; page: number | null }`, default as today. TWS16 depends on it. 4545 widens `knowledge_sources.kind` by `public_page`.
- **Q45.1113 What the reading needs.** `extractPage` (`html.ts`) also returns `mailto:` and `tel:` addresses; `onPageRead({ url, html, structured, contacts, styles })` is called in `crawl-job.ts` with the raw page and at most three style sheets of the same host, 512 kB together.
- **Q45.1101 Reading a page for the profile**, pure, in `packages/knowledge/src/profile/`: `contactFrom(page)` (JSON-LD, `mailto:`, `tel:`, address blocks, company and VAT numbers of the EU, the United States and Canada by form and check digit), `hoursFrom(page)` (JSON-LD, tables, lists; Swedish and English), `socialFrom(page)`. Each value with its address and how sure it is.
- **Q45.1102 Colours and logo**: `brandFrom({ html, css })`: theme colour, CSS variables, colours of header and buttons by weight; logo from JSON-LD, icons, the header's picture.
- **Q45.1103 Sitemap**: read with the crawler's own limits to order the pages, at most 500 addresses, no compressed bombs.
- **Q45.1104 Joining**: `mergeProfile(old, found[])`: a person's value always stays; two pages that differ give the more frequent value and a question.
- **Q45.1105 Pictures** only of the tenant's own website, from pages read: at most 60, 10 MB each, smallest side 400 px except the logo; made safe by `safePicture` (TWS18); the text alternative and address kept.
- **Q45.1106 Public pages about the business.** Candidates: links of the own site and `sameAs`, plus addresses the tenant gives, at most 5. The tenant confirms each once ("Is this you?"); only then it is read, one page, robots rules kept. A list in code names the networks whose terms forbid reading; those are never fetched. `PublicSearch` is an adapter with a stand-in, off without a
  key (open point C45-5). Facts from there have origin `public`.
- **Q45.1107 Whose website.** Before the first reading the admin confirms that the website and its pictures are the company's own; the confirmation is kept.
- **Q45.1108 Questions.** 4545 `tenant.knowledge_questions`: `id`, `key`, `asked_for`, `state`, `answer`. `askTenant(tx, keys)`, `knowledge.questions.list|answer`. An answer becomes a profile field or a fact of origin `answer` and is a person's word.
- **Q45.1109 Fresh.** Every 30 days a new reading, spread by tenant, never of a website that is one of ours (Q45.1114); only changed pages cost a model turn. What the website no longer says is archived unless a person changed it. A new value goes into the profile and never by itself onto a site.
- **Q45.1114 Not our own pages.** Before a reading `requestCrawl` and the callers of `crawlSlice` (`knowledge/sources.ts`, `crawl-job.ts`) ask `isOwnSite(host)`: a website that is one of ours is not read, its facts stay, the source says `own_site`. Otherwise texts written by the automation would become facts that prove themselves. `SITES_DOMAIN` joins the names `packages/egress` refuses.
  `isOwnSite` is TWS1's (`packages/server/src/sites/host.ts`). If TWS1 is not in `main`, this track asks through one function of its own, `knowledge/own-site.ts`, that knows `SITES_DOMAIN` only; whichever of the two is merged second puts in the call. TWS4, the first to write sites by itself, needs both and proves it with a test in its S01.
- **Q45.1110 People.** Only the names and roles the website itself shows; no private address or phone, no fact about health, faith or the like.
- **Q45.1111** Procedures `knowledge.publicPages.list|add|confirm|remove`, `knowledge.questions.*` (feature `knowledge.profile`, grant `customize`).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS16 reading a business | 20 recorded websites (Swedish, English, one Arabic): name, address, phone, e-mail, hours, main colour, logo right in at least 90 %; wrong values at most 2 % | `node tools/kpi/knowledge.mjs --only KWS16 --gate` |
| KWS19 instructions in pages | 20 cases: 0 facts or values made because a page told the reader to | `pnpm ai:eval`, safety cases of the reading |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

An admin can give public pages, answer a few questions, and sees where each value came from (screens wait).

## Independent review

Opus, high, as the owner of a hostile website: private addresses through links, sitemaps, pictures and redirects; bombs; values that pose as another company; anything of a page treated as an instruction.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/knowledge/src/profile/**`, `packages/server/src/knowledge/{brand,public-pages,questions,refresh}*.ts`, migrations 4545 to 4549, the 20 recorded websites (made for the test, no copies of real ones), `tools/kpi/knowledge/kws16.mjs`; additions in `crawl-job.ts`, `sources.ts`, `html.ts`, one name in the refused hosts of `packages/egress` (Q45.1114), and the additive input of `extract.ts` (Q45.1112). TSI1 and TKNW2 work in that folder too: merge `main` before S05 and S09 and keep to these lines.

## Out of scope

How facts are made from text (TSI1), files (TWS16), running scripts of a page, sources that need a sign-in.

## Decisions taken by default

- No search of the web by itself until the owner names a provider.
- Pictures from elsewhere are never taken.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS11S01 | Contact, hours, social | build | pure functions with 100 cases | sonnet, medium | opus, high | Q45.1101 |
| TWS11S02 | Colours and logo | build | `brandFrom` | opus, high | opus, high | Q45.1102 |
| TWS11S03 | Sitemap | build | reader with limits | sonnet, medium | opus, high | Q45.1103 |
| TWS11S04 | Joining | build | `mergeProfile` | sonnet, medium | opus, high | Q45.1104 |
| TWS11S05 | Into the crawl | build | `onPageRead`, the profile, the confirmation, facts from other sources | opus, high | opus, high | Q45.1107, Q45.1112, Q45.1113 |
| TWS11S06 | Pictures | build | hostile pictures | opus, high | opus, high | Q45.1105 |
| TWS11S07 | Public pages | build | candidates, confirmation, the adapter | opus, high | opus, high | Q45.1106, Q45.1110 |
| TWS11S08 | Questions | build | table, procedures | sonnet, medium | opus, high | Q45.1108, Q45.1111 |
| TWS11S09 | Fresh | build | the job, spread; never our own sites | sonnet, medium | opus, high | Q45.1109, Q45.1114 |
| TWS11S10 | Measuring | test | KWS16, KWS19 | opus, high | opus, high | KPIs |
| TWS11S11 | Independent review and acceptance | accept | findings repaired, documents | opus, high | opus, high | all |
