STATUS: DONE

TWS1S08a1 "Serving: pages, the one order, what is kept, headers". The work is in the working tree; nothing is committed.

Verify: exit 0 in 3194 s

(`.tmp/verify-TWS1S08a1.out`: `verify: ok in 3194.5 s`, `VERIFY EXIT 0`; 2304 test files passed, 34 skipped; 92152 tests passed, 63 skipped; 25 December, 00:02 to 00:55 UTC. One full run, nothing red, no code or test changed after it.)

Before it: `drop database erp_test`, `pnpm db:setup`, `pnpm db:migrate`, `apps/client/test/page-data-settings.test.tsx` alone twice (12 passed each), `vacuum analyze`. The database was new, so 0 test tenants before the run; those of the run were neither counted nor pruned.

## Done when

1. `pnpm test packages/server/test/sites/order.test.ts`: 18 passed. It compares `app.routes` with its list `ROUTES` (three made-up routes: `live`, `live` with a part's key and `POST`, `open` with a wildcard), so a route that is not in the list is red. Each route and a page are asked with every "off": switch, feature, shut, closed, stopped, paused, new, no version with a yes, the part's own key, unknown host, unknown path, other methods. With paused, new and no version the `open` route answers, as the gate intends; all else is the same plain 404 with the same set of headers, and no route saw a refused request.
   The route without `aroundSite`: `packages/server/src/sites/app.type-cases.ts` holds ten `@ts-expect-error` cases, read by `node tools/verify.mjs --only typecheck` (`verify: ok`). A route forced in past the type is never reached (a case in order.test.ts).
2. `pnpm test packages/server/test/sites/app.test.ts`: 19 passed. The three examples in every language, page by page, and every link of a page to its own site leads to a page; 308 and 302; a part off and on; a loader that is missing, fails, or never answers; `restricted` with the mode in the data of every section, a loader named `site.mode` included; `HEAD`; a picked version with and without a valid yes. The type test is in app.test.ts and, because Vitest checks no types, once more in app.type-cases.ts.
3. `pnpm test` of keep.test.ts (17), headers.test.ts (14) and network/harden.test.ts (13): passed. All six files of the step together after the verify: `Test Files 6 passed (6)`, `Tests 94 passed (94)`.
4. `pnpm test packages/server/test/isolation/sites.test.ts`: 13 passed. New case: two tenants with the same site id, version id, paths and page keys, a loader that differs, 500 requests at once with the other's names sent along.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each. `docs/DECISIONS.md` has the line of the brief and eight more.

Planted faults, one at a time, each taken out again (the five site files run each time): tenant, document's tenant, version, page, language, mode, main address, parts switched on and loader's features out of the key; no coalescing; no yes asked for a picked version; a route's key not asked; `open` for a `live` route; the ordinary referrer policy on a private link; the token not cut, the address not cut; the mode no longer last. All 17 end red. Three were green at first (tenant in the page key, coalescing, the address cut), so I added or sharpened a case for each and planted them again.
The site id in the key was not planted: a version id is unique within a tenant, so no test can tell; it stays as a second guard.

## The token of a private link

headers.test.ts, with a made-up route at `/_s/preview/:token` that fails with its address, token and `cause` in the error:
- no log line (console, stdout, stderr), no reported error (name, words, stack, members), no Sentry envelope and no response header holds the token; asked on the free address, an own domain, a site that sends on and a host nobody has, with `GET`, `HEAD` and `POST`, with a slash at the end, in capitals and percent-encoded
- `/_s/` is never sent on, so no `Location` holds it
- every answer below `/_s/preview/` says `Referrer-Policy: no-referrer`

Not covered: the access log of the hosting provider, which this app does not write.

## What was built

- `packages/server/src/sites/app.ts` (the app, errors, reports), `pages.ts` (page, loaders, memory), `headers.ts`, `addresses.ts`, `app.type-cases.ts` (new); `serve.ts` (`SiteRoute`, `aroundSite`, `aroundPage`), `index.ts`.
- Tests: `app.test.ts`, `order.test.ts`, `keep.test.ts`, `headers.test.ts`, `serve-support.ts` (new) in `packages/server/test/sites`; one case in `isolation/sites.test.ts`.

What a kept page depends on and where it is: tenant, site, version, page, language, mode, main address, parts switched on (key); with a loader also the tenant's features and the approval (hash in the key); the parts, the script's hash and the port of `SITES_DOMAIN` are the same for the whole process. A loader gets the site by its main address, so the name that was asked cannot reach a kept page.

## Deviations:

- `createSiteApp` returns `SiteApp`, which is `Hono` with the adding methods typed `never`; it can be passed wherever a `Hono` is asked for.
- `aroundSite` has an optional third argument, the clock of its limit.
- Two files beyond "Owns": `app.type-cases.ts` (`packages/server/test` is not type-checked by any gate, so a type test there alone proves nothing) and the test helper `serve-support.ts`.
- `Referrer-Policy` is `no-referrer` below `/_s/preview/`; everywhere else it is word for word.
- 302 and 308 only to a page that exists, else 404 (an address like `//other.example/` would lead to a stranger's site).
- A loader is given up after 3 s; the brief names no limit.
- The hash in the script's address is read from the built file (beside the bundle, else `packages/site/dist/site.js`) and is `none` when it was not built.

## Used:

- hono (installed) for routing; `renderPage`, `siteCss`, `PARTS` of `@erp/site`; the gate, resolver, loader list, picker and visitor seams of S03 and S05; `createMemoryRateLimiter`, `addressKey`, `clientIp`, `hostnameOf`, `reportError`, `hostingRefusal`, `logDatabaseMismatch`; `WAITS_FOR_STAFF`, `isPortalToken`, `PREVIEW_PATH`.
- Looked at and not used: `hono/etag` (it would hash every body again and tag answers that must have none); `lru-cache` 11 (licence BlueOak-1.0.0, not on our list), so the memory with a byte limit is about 40 lines of our own. No file was copied, `THIRD_PARTY.md` needs no row, no dependency was added.

## Skipped:

None. No screen belongs to this step and none is owed.

## For the chain session:

- **TWS4:** until `profile.current` is registered, every page with `contact` or `hours`, the front pages of all three examples among them, is `no-store`: made anew for each request and never kept by the network. keep.test.ts and isolation/sites.test.ts register a stand-in under that key; when `registerSites()` registers the real one, a second registration is a `TypeError` and those two files need another way.
- **TWS7, TWS2, TWS10:** Q45.115 wants the mode in `base`. `SiteBase` has no place for it, so it is in the data of every section as `data['site.mode']` (`open` or `presentation`), to be read with a schema like any foreign value, until TWS7's type gets one.
- **TWS6:** the picker is asked with the key of the page in the live version, or `''` when the live version has no page at the address. A picked version is shown only with a valid yes (any purpose) and no open flag, else the live one. A picker that throws makes the page a 5xx. `keep: true` for a version other than the live one would put it into the network for everybody.
- **TWS10, TWS17:** `PART_SOURCES` is keyed by part and holds fixed addresses. The tenant's own workspace host, which the design wants in `form-action` of the shop, does not fit it.
- **S08a2:** style address: `styleAddress(versionId, contentHash(siteCss(doc.design)))`; script: `scriptAddress(scriptHash())`. `scriptHash` already looks for the file in the two places `assets.ts` will, so let one use the other. Answer refusals with `notFound()`, put the real routes into `ROUTES` of order.test.ts, and extend the expected list of `app.routes` there for `robots.txt` and `sitemap.xml`. `siteBase` gives the public addresses; a preview replaces them.
- **S08b:** the app itself does not refuse when `SITES_DOMAIN` is missing; own domains then still answer. The 503 is the entry's. Requests with two `Host` headers or none were not tried on a real server here.
- Nothing to report against TWS7 or TWS18.
