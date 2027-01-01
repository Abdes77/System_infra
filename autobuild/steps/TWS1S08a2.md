# TWS1S08a2 · Serving: style, script, pictures, tickets, robots, sitemap, previews

## Outcome

Everything a page of a website needs besides itself is answered by the same app in the same order: its style, the one script, its pictures, the door's ticket, `robots.txt` and `sitemap.xml`. A private link shows exactly one version, to whoever holds it, and to nobody else.

## Needs from TWS7 and TWS18

All in the branch: `siteCss(design)`, `SITE_FONTS` (two files of packages/ui/src/fonts), `renderPage`; `pnpm build:site-script`, which writes `packages/site/dist/site.js` (not in git, so a test builds it or gives a folder of its own); `ticketAnswer(request, site, deps?: DoorDeps)`, `doorState`. `ticketAnswer` is synchronous and reads `for`, `version`, `page` and `section` itself. **`DOOR_RULES` is empty** until a track adds an endpoint: without a line for `for` the answer is 400 `bad_request`, so the real route answers 400 to everything today, and 403 `door_closed` without `SITES_SIGNING_KEY`.

## Read

- autobuild/SPEC.md, Q45.106 (the addresses), Q45.107, Q45.109, Q45.110, Q45.116
- packages/server/src/sites/ app.ts, pages.ts, headers.ts, addresses.ts, serve.ts (S08a1), preview.ts, images.ts; door/index.ts lines 1 to 62 and 137 to 215, `DoorDeps` in door/table.ts, door/rules.ts
- packages/site/src/css.ts lines 1 to 40, part.ts (`SiteBase`); packages/server/src/middleware/route-limiter.ts, client-ip.ts

## Owns

- packages/server/src/sites/ routes.ts, assets.ts, search.ts, preview-pages.ts (new), app.ts, index.ts
- packages/server/test/sites/ routes.test.ts, search.test.ts, preview-pages.test.ts (new), order.test.ts, headers.test.ts (append); packages/server/test/isolation/sites.test.ts (append); docs/DECISIONS.md (end)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

`export const BASE_SITE_ROUTES: readonly SiteRoute[];` in routes.ts, each through `aroundSite` of S08a1, `GET` answering `HEAD`. The ticket's is made by `ticketRoute(deps?: DoorDeps): SiteRoute`; the list holds `ticketRoute()`, a test gives its own `rules`, `env` and `now`, because the real list is empty.

| Address | Answer | Browsers | Network (`Vercel-CDN-Cache-Control`) |
| --- | --- | --- | --- |
| `/_s/style/<version>-<hash>.css` | `siteCss` of that version of this site, only while it has a yes | a year, `immutable` | `max-age=60, stale-if-error=600` |
| `/_s/i/<id>/<width>.webp` | `siteImage(site, id, width)` | a year, `immutable` | `max-age=60, stale-if-error=600` |
| `/_s/style/fonts/<file>`, `/_s/script/<hash>.js` | the same files for every site | a year, `immutable` | an hour |
| `/_s/ticket` | `ticketAnswer(request, { tenantId, siteId, host }, deps)` behind `createMemoryRateLimiter`, keyed by `addressKey(clientIp(request) ?? 'none')` | `no-store` | |

1. **Why only 60 seconds for style and pictures**: they are the tenant's, and an "off" must take them away within 90 s like a page. The script and the fonts are ours and the same everywhere. A wrong hash of the script gives today's file for 60 s, never a 404: a kept page may still name the old one. Every other wrong name is the plain 404.
2. **assets.ts** gives the script and the fonts: from a folder `site/` beside the bundle, else from the repository; missing: the site serves without them and `siteAssets()` says so for health (S08b). Names come from a fixed list, never from the path.
3. **search.ts**: `robots.txt` (all allowed but `/_s/`, the address of the map) and `sitemap.xml` with every page that is not `noindex`, in every language with `hreflang`, on the main address; both through the order, kept as a page is; the free address sends on as for a page.
4. **Previews**: `/_s/preview/<token>` and the site's paths below it, `needs: 'open'`, through `openPreview`. Its style, fonts and pictures lie below the same address, so a paused site's public pictures are gone and its preview still has them; the links of its pages stay inside it. `X-Robots-Tag: noindex, nofollow`, `no-store`, only that version, `base.preview` true (forms and outcomes off). **It neither reads nor writes the page memory of S08a1**: a page rendered for a preview never reaches a visitor and the other way round. A token that opens nothing is the plain 404; it stands in no log line.

## Done when

- `pnpm test packages/server/test/sites/routes.test.ts` passes: every line of the table, right, wrong and of another site; a version without a yes; a path with `..`, encoded too; the script and fonts missing; the ticket with a rule of the test (200 and a ticket), with a `for` that has no line, with the real empty list (400) and without the key (403); 100 tickets from one address.
- `pnpm test packages/server/test/sites/preview-pages.test.ts` passes: the preview of a new, a paused and a live site in each language with its style and a picture; none of it at another host, after 7 days, after a flag; public page and preview of the same version asked in turn, both ways round: neither shows in the other.
- `pnpm test packages/server/test/sites/order.test.ts packages/server/test/sites/headers.test.ts packages/server/test/sites/search.test.ts packages/server/test/sites/keep.test.ts packages/server/test/isolation/sites.test.ts` passes: every route of `BASE_SITE_ROUTES`, `robots.txt` and `sitemap.xml` with every "off".
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report has `Verify: exit 0`.

## Lines for docs/DECISIONS.md

- a preview's style and pictures lie below its own address; the public ones follow the site's status like a page and stay 60 s in the network, because a pause takes everything away at once.
- the ticket route calls `ticketAnswer`, not `makeTicket`: it reads the place and answers as the door's script expects.

## For the reviewer

You did not see the work and try to break it. Look for a picture, style or preview of another site or tenant, for a file outside the list, for an answer that outlives its site by more than 90 s, and for the token in a log, a `Referer` or a kept answer. When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts about 65 minutes and nothing runs beside it (no test, build, server or browser). Before it: drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, and `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red). Then in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S08a2.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S08a2.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S08a2.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', inbox/ai/kpi.test.ts KINB9, schedule.test.ts 'TSCH attack 10', tools/db/prune-test-tenants.test.ts. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S08a2: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

The folder apps/site, its build and health (S08b); procedures (S09); forms, bookings, shop, chat.
