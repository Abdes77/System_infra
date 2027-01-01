# TWS1S08a1 · Serving: pages, the one order, what is kept, headers

## Outcome

`createSiteApp` in `@erp/server/sites` answers every request to a website: the right page for the host, quickly, with headers that let only our own script run, and a plain 404 within the promised time once a site may not be shown. No route can be added that does not pass the same order.

## Needs from TWS7 and TWS18

All in the branch: `renderPage`, `SiteData`, `PARTS`, `PartDef`, `SiteBase`, `SiteSection` of `@erp/site` (`RenderPageInput` and `createRenderer` are not exported), `EXAMPLE_SITES` of `@erp/site/examples`. Of TWS18: nothing. As the parts are today: all twelve have `feature: null`, none is live, and only `contact` and `hours` name a loader, `profile.current`, which nobody registers before TWS4.

## Read

- autobuild/SPEC.md, Q45.106 to Q45.109, Q45.115, Q45.116
- packages/server/src/sites/ serve.ts, host.ts, pick.ts, loaders.ts, store.ts
- packages/site/src/part.ts (`SiteBase`), render/page.tsx (`RenderPageInput`), doc.ts lines 19 to 65
- packages/server/src/portal/app.ts lines 90 to 230 (stages, errors, health), middleware/common.ts, middleware/cache.ts

## Owns

- packages/server/src/sites/ app.ts, pages.ts, headers.ts, addresses.ts (new), serve.ts, index.ts
- packages/server/test/sites/ app.test.ts, order.test.ts, keep.test.ts, headers.test.ts (new); packages/server/test/isolation/sites.test.ts (append); docs/DECISIONS.md (end)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

```ts
export interface SiteRoute { method: 'GET' | 'POST'; path: `/_s/${string}`; needs: 'live' | 'open'; feature: string | null; // the part's own key
  limit?: { windowSeconds: number; max: number };                                         // by address and host, in memory
  handle(request: Request, site: LiveSite | OpenSite, params: Record<string, string>): Promise<Response> }
export function createSiteApp(deps: { routes: readonly SiteRoute[];
  parts?: readonly Pick<PartDef, 'key' | 'feature' | 'data'>[];                           // what item 3 reads; default PARTS; only tests give another
  now?: () => number; reportError?: … }): Hono;
export function aroundSite(route: SiteRoute, gate: SiteGate): (c: Context) => Promise<Response>;   // serve.ts: the one order, the only way a route gets into the app
```

1. **The order** for a page and for every `/_s/` address is the gate of S03, before the route's own code: `live` for everything but previews, which use `open`. A route whose `feature` is off, an unknown path, method or host: the same plain 404 (body `404`, no text of ours). Every deliberate "off" is that 404 with `Vercel-CDN-Cache-Control: max-age=60`, never a 5xx; an error of ours is a 5xx with `no-store`. A route never sees a request the order refused. `GET` answers `HEAD`.
2. **Pages.** Only `GET` and `HEAD`. A path is looked up in the document of the version the picker chose; the default language has no prefix, another one `/<language in lower case>/…`; a slash at the end is sent on with 308. The free address sends visitors on with 302 to `mainHost` once an own domain is active (not `/_s/`). Unknown query values change nothing. `base` is made here, its addresses in addresses.ts, which S08a2 serves (`/_s/style/<version>-<hash>.css`, `/_s/script/<hash>.js`, `/_s/i/<id>/<width>.webp`): `page()` gives full `https://` addresses on `mainHost` (with the port of `SITES_DOMAIN` and `http` on localhost only), `own()`, `image()`, `style`, `script`, `chatScript: null`, `version`, `preview`, `footerSlot: null`.
3. **Parts.** A section whose part's `feature` is not in `site.features` is left out before rendering; the rest stays. For a part that names loaders, `siteLoader(key)` fills `data[sectionId][key]`; one that is missing or fails leaves its value out and the page is `no-store`. So today every page with `contact` or `hours`, the front page of all three examples among them, is `no-store`; the report says it for TWS4.
   **The mode.** `SiteBase` has no member for it, and packages/site is not changed. `site.mode` (`open` or `presentation`) reaches the loaders with the site; for `render` the server puts it into the part's data, `data[sectionId]['site.mode']`, for every section, after the loaders and so that none can overwrite it. A part reads it with a schema like any foreign value. Under `For the chain session:`: Q45.115 wants it in `base`; this is the way until TWS7's type gets a place (TWS2 and TWS10 read it).
4. **Kept in memory**: documents by tenant and version; pages by tenant, site, version, page, language, `siteMode`, main address and the parts switched on: as long as the version without a loader, at most 60 s with one; never with a `live` loader or when the picker says `keep: false`. Bounded by bytes (64 MB), the longest unused goes first; a page asked for ten times at once is made once.
5. **What the network and browsers are told** (headers.ts, for both steps): a kept page has `Vercel-CDN-Cache-Control: max-age=60, stale-if-error=600`, `Cache-Control: public, max-age=0, must-revalidate` and an `ETag` (304 on `If-None-Match`); never `private`, `no-cache` or `no-store` on it, never `Set-Cookie`. `no-store`: every `/_s/` answer that says nothing else, pages with live data.
6. **Headers** word for word: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, HSTS (`includeSubDomains` only under `SITES_DOMAIN`). A part may add one source to one directive from a list in code (`PART_SOURCES`, empty today), on pages that hold it only.
7. Write no member `stage: 'open'` or `stage: 'host'` in these files: packages/server/test/network/harden.test.ts reads it as a route of the member API.

## Done when

- `pnpm test packages/server/test/sites/order.test.ts` passes: it **lists the routes of the app and asks each one** (here two made-up ones, S08a2 adds the real ones), and a page, with every "off" (switch, feature, shut, closed, paused, stopped, new, no version, unknown host), and a made-up route added without `aroundSite` does not compile.
- `pnpm test packages/server/test/sites/app.test.ts` passes: the three example sites in every language, page by page; redirects; a part switched off and on again (by `parts` with a made-up feature key); a loader that is missing and one that fails; `restricted`, with the mode in the data of a section; `HEAD`. A type test in app.test.ts proves that `SiteSectionRef` of loaders.ts and the section of `@erp/site` are the same.
- `pnpm test packages/server/test/sites/keep.test.ts packages/server/test/sites/headers.test.ts packages/server/test/network/harden.test.ts` passes: what is kept and for how long with a false clock (`siteHostResolver({ now })` gets it too; pages without `contact` and `hours`, and one with a stand-in for `profile.current`), one case for each member of the key; the byte limit; the headers of every kind of answer, word for word; no cookie anywhere.
- `pnpm test packages/server/test/isolation/sites.test.ts` passes: two tenants with sites alike, 500 mixed requests at once: no byte of the other.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report has `Verify: exit 0`.

## Lines for docs/DECISIONS.md

- the free address sends on with 302 and not 301: an own domain may end.

## For the reviewer

You did not see the work and try to break it. Name for every kept answer what it depends on and look for something it depends on that is not in the key. Then: a header a visitor sends that changes what others get; a page of a version without a yes; an "off" that is not a 404; a host with a port, two hosts, none. When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts about 65 minutes and nothing runs beside it (no test, build, server or browser). Before it: drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, and `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red). Then in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S08a1.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S08a1.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S08a1.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', inbox/ai/kpi.test.ts KINB9, schedule.test.ts 'TSCH attack 10', tools/db/prune-test-tenants.test.ts. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S08a1: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

Style, script, pictures, tickets, robots, sitemap, previews (S08a2); the folder apps/site and health (S08b); procedures (S09).
