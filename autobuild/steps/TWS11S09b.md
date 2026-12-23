# TWS11S09b · Never our own websites

## Outcome

A website this platform made is never read: the automation's texts would become facts that prove themselves (Q45.1114).

1. New `packages/server/src/knowledge/own-site.ts`: `export async function isOwnSite(host: string): Promise<boolean>`: true for `SITES_DOMAIN` and every host under it, in any case, with a final dot or a port; false when the variable is empty. TWS1's function (`packages/server/src/sites/host.ts`) does not exist yet: `packages/server/src/sites/` holds only `door/`, and no code knows `SITES_DOMAIN`. So write the own one; it reads the variable at each call. Is TWS1's there after all, the file only calls it. (Whichever of the two tracks is merged second puts in the call: say so in the header, and as a line `For the chain session:`.)
   - `requestCrawl`, and `runKnowledgeCrawl` before the first request of every run, ask it, for websites and public pages. Then nothing is read: the source becomes `failed` with `last_error_code = 'own_site'`, its pages, facts, profile values and pictures stay. `requestCrawl` queues no job and answers the source as it then is; the day's count is not used (the handler asks before counting). `addSource` and
     `addPublicPage` refuse such an address with `knowledge_url_refused` (message `own_site`).
   - Every reading of a run that started before a host became ours ends at its next slice.
   - **`packages/egress`**: `SITES_DOMAIN` joins the `selfDomains` in `egressFromEnv` (`packages/egress/src/request.ts`), so that the gate refuses it with `self_host`; an empty variable changes nothing. `.env.example` gets the name with one line of explanation (`check:env-example`). A missing variable stops no app.
   - The catalog: `knowledge.error.own_site`: "This website is made by this platform. It is not read, so that its own texts do not become facts."
2. `own-site.ts` holds no SQL, so it gets no row in `knowledge-door-allow.json`. TWS11S09c may be built beside you (restore, `package.json` of the server, the allow list): leave its files alone.

## Read

- `autobuild/steps/TWS11-common.md`; `ls packages/server/src/sites`; `packages/server/src/knowledge/{sources,crawl-job,public-pages}.ts`; `packages/egress/src/request.ts` from `egressFromEnv`; the `sources` handlers in `packages/server/src/procedures/knowledge.ts`; `.env.example` from `APP_DOMAIN=` to `ADMIN_HOST`

## Owns

- `own-site.ts`, the named changes in `sources.ts`, `crawl-job.ts`, `public-pages.ts` and the handler, one name in `egressFromEnv`, `.env.example`, one catalog text; new test `packages/server/test/knowledge/own-site.test.ts`, one case in `packages/egress/test`, a case in `knowledge-ways-in.test.ts`

## Do not change

- The gate's checks; tests that list the self domains get the new one, nothing else; `refresh.ts` (it asks through `requestCrawl`)

## Done when

- the `Verify:` line of the common file stands in the report, alone at the start of its line
- `pnpm test packages/egress packages/server/test/knowledge packages/server/test/isolation packages/server/test/procedures` and `node tools/checks/env-example.mjs` pass
- with `SITES_DOMAIN=sites.example.net`: 0 requests for `a.sites.example.net` by `requestCrawl`, by the job of a source stored before, by the 30 days, by a public page, by a link, a sitemap, a style sheet, a picture and a redirect; the facts stay and the day's count is untouched; `notsites.example.net` and `sites.example.net.example.org` are read; the variable empty, with a port, with a final dot, in capitals

## For the reviewer

The gate is a boundary of the whole product: does an empty, odd or very short value of the variable refuse hosts it must not, or stop an app? Then look for a way to read one of our own hosts.

## Out of scope

- Hosts under a tenant's own domain (TWS1's `isOwnSite` knows them), TWS1's own names, the automation (TWS4).
