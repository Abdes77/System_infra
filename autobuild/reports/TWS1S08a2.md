STATUS: DONE

TWS1S08a2 "Serving: style, script, pictures, tickets, robots, sitemap, previews". The work is in the working tree; nothing is committed.

Verify: exit 0 in 3694 s

(`.tmp/verify-TWS1S08a2.out`: `verify: ok in 3694.2 s`, `VERIFY EXIT 0`; 2499 test files passed, 34 skipped; 107068 tests passed, 63 skipped; 25 December, 03:51 to 04:52 UTC. One full run, nothing red. No code or test differs from what it ran on: afterwards one fault was planted and taken out again, the file's hash is the same before and after.)

Before it: `drop database erp_test`, `pnpm db:setup`, `pnpm db:migrate`, `apps/client/test/page-data-settings.test.tsx` alone (12 passed), `vacuum analyze`. The database was new, so 0 test tenants before the run; those of the run were neither counted nor pruned.

## Done when

1. `pnpm test packages/server/test/sites/routes.test.ts`: 18 passed. Every line of the table with its status, bytes and headers; wrong names; the same address at another site of the tenant and at another tenant; a version without a yes, with a flag, with a yes taken back; 20 paths that climb, plain and encoded, twice encoded too; script and one font missing (the site serves, `missing` names them); the ticket with the test's rule (200, a ticket with the asked place), with a `for` without a line (400), with the real empty list (400), without the key (403); 100 tickets from one address, each another, and 429 after 120.
2. `pnpm test packages/server/test/sites/preview-pages.test.ts`: 13 passed. A new, a paused and a live site: every page in every language, and every address those pages name at this host lies below the link and answers (style, script, each width of the picture, each page). None of it at a sister site, another tenant, nobody's host, with another token, after 7 days, while flagged, on a stopped site whose status the gate still keeps. Public page and preview of one version, both ways round and repeated: neither shows in the other, nor does a second link's token.
3. `pnpm test` of order, headers, search and keep in `packages/server/test/sites`, and `packages/server/test/isolation/sites.test.ts`: `Test Files 5 passed (5)`, `Tests 74 passed (74)`. order.test.ts holds the six routes of `BASE_SITE_ROUTES` (compared with the real list by method, path, `needs`, `feature`, `limit`), `robots.txt` and `sitemap.xml`, each asked with every "off", with `HEAD`, other methods, an unknown host and a database that does not answer.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each. docs/DECISIONS.md has the two lines of the brief and seven more.

Planted faults, one at a time, each taken out again: 19. 17 went red at once. Two were green:
- the style of another version below a preview when both have the same design: I added a case, planted it again, and it is red.
- `site_id` out of the query of the style: stays green, because `mayBeShown` asks for the site before it; it is a second guard.

The real script: `pnpm build:site-script`, then `siteAssets()` finds it and both fonts with nothing missing, and routes.test.ts passes with it there too. The folder `packages/site/dist` is removed again.

## The token of a private link

headers.test.ts asks the real route at four hosts, with `GET`, `HEAD` and `POST`, plain, with a letter written `%41`, and with what a mail program left on it: no log line, no report (name, words, stack, members) and no header holds the token, every answer says `no-referrer`, and none has a `Location`. The only body with the token is the opened page itself.
The plain 404 of a link that opens nothing is kept 60 s by the network like every other 404, so its answer equals that of an "off"; it holds no token, but the network's own key for it is the address. Not covered: the access log of the hosting provider.

## What was built

- New in `packages/server/src/sites`: `routes.ts` (`BASE_SITE_ROUTES`, `ticketRoute`), `assets.ts` (`siteAssets`), `search.ts`, `preview-pages.ts`.
- Changed: `app.ts` (robots, sitemap), `index.ts`, `addresses.ts` (`ownFileAt`, the way back from an address to a file), `headers.ts` (`keptAnswer`), `pages.ts`, `serve.ts`, `loaders.ts`.
- Tests: `routes`, `search`, `preview-pages` (new); `order`, `headers`, `isolation/sites` and the helper `serve-support.ts` extended.

## Deviations:

- Beyond "Owns", to wire the work in:
  - `pages.ts`: making a page is now `makePage`, which previews use too, without the memory; `readDoc` and `mayBeShown` are exported.
  - `serve.ts`: the second question to the gate, which S08a1's review added for pages, now stands before every answer the network may keep. A picture that took long would else outlive a removed name by more than 90 s. A `POST` is never made twice.
  - `loaders.ts`: `load` gets a `ShownSite` instead of a `LiveSite`, because a previewed site may have no yes. A loader that reads only tenant, site, host, mode, features or version compiles as before.
  - `scriptHash` of `addresses.ts` is gone, `siteAssets().script.hash` took its place; its case left `app.test.ts` for `routes.test.ts`.
- The ticket's limit is the one `aroundSite` has, so it is keyed by address and host, not by the address alone: 120 a minute. The brief names no number.
- The script lies below a preview's address too: the public one of a paused site is a 404.
- A preview gives only pictures its version names.
- A loader that fails while a preview is made is reported by the default reporter: a route gets none from the app. It knows neither the token nor the address.

## Used:

- `siteCss`, `SITE_FONTS`, `renderPage`, `PARTS` of `@erp/site`; `ticketAnswer` of the door; `siteImage`, `openPreview`; the gate, `aroundSite`, `aroundPage` and the headers of S08a1; the limiter of `middleware/route-limiter.ts` through `aroundSite`; `getPath` of hono (installed), so that a route reads the path as the router did; `htmlparser2` (installed) to read the map in a test.
- `sitemap.xml` is 20 lines of our own beside what the pages say already (addresses and `hreflang` come from the same functions); I did not search the registry for a package for it. Nothing was copied, no dependency was added, `THIRD_PARTY.md` needs no row.

## Skipped:

None. No screen belongs to this step and none is owed.

## For the chain session:

- **Style after a release:** as the brief says, a style address with a wrong hash is a 404. When a release changes `siteCss`, a page the network still keeps (60 s, up to ten more minutes while we answer errors) names the old one and is shown without style if neither the browser nor the network has the file. The script has the rule "today's file for 60 s" for exactly this; the style could have it too. One line in `routes.ts`, your decision.
- **`Disallow: /_s/`** in robots.txt is what the brief asks for, and it also keeps search engines from the style and the pictures, with which they judge a page and fill picture search. If that is not meant, `Allow: /_s/style/`, `/_s/script/` and `/_s/i/` would do it.
- **S08b:** a hosted function needs a folder `site/` beside its bundle: `site.js`, `fonts/manrope-wght.woff2`, `fonts/alexandria-arabic-wght.woff2` (`SITE_ASSET_FILES` has the names and where the repository has each). `import.meta.url` must be that of the bundle. Health reads `siteAssets().missing`. The app is `createSiteApp({ routes: BASE_SITE_ROUTES })`, more routes after them.
- **Tracks that add a route:** put it into `ROUTES` of `order.test.ts`. An answer to a `GET` that the network may keep can be made twice for one request, when the site's main address changed meanwhile.
- **TWS8, TWS2, TWS10:** in a preview `base.preview` is true and `base.own(path)` lies below the link, where nothing answers.
- **TWS4:** `load(site)` gets a `ShownSite`: no `approvalId`, no `sha256`, and `status` may be `new` or `paused`.
- **TWS18:** the example in docs/HOWTO.md with the rule `contact` answers 400, because `DOOR_RULES` has no such line (already known).
- Nothing to report against TWS7 or TWS18's code.
