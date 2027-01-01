# TWS1S08a3 · Rulings: style after a release, robots.txt, fixed picture widths

## Outcome

A page the network still keeps has its style after a release; search engines see a page as people do, and the `noindex` of a private link; a stranger can cause four reads of the object store for a picture, not 1,920. Three rulings of the chain session, each a deviation from the letter of the spec or of the brief S08a2.

## Needs from TWS7 and TWS18

All in the branch: `siteCss`, `SITE_IMAGE_WIDTHS` (480, 960, 1440, 1920) of `@erp/site`. The door's browser script is `packages/site/src/client/ticket.ts` since TWS18's last code; the old `door/browser/ticket.ts` does not come back.

## Read

- autobuild/handoff/TWS1/NOTES.md, the first section (the rulings); autobuild/SPEC.md, Q45.106, Q45.107, Q45.109, Q45.110
- packages/server/src/sites/ routes.ts, addresses.ts, search.ts, headers.ts (`sealAnswer`), app.ts from `createSiteApp`, preview-pages.ts, `siteImage` in images.ts
- packages/site/src/pictures.ts; `Picture` in packages/site/src/render/kit.tsx; `image` in packages/site/src/part.ts

## Owns

- packages/server/src/sites/ routes.ts, addresses.ts, search.ts, images.ts
- packages/server/test/sites/ routes.test.ts, search.test.ts, headers.test.ts, preview-pages.test.ts, images.test.ts; docs/DECISIONS.md (end)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

No signature changes.

1. **Style** (`/_s/style/<version>-<hash>.css`): the script's rule. For a version that may be shown now, today's hash is kept as before; every other well-formed hash gets today's bytes with today's `ETag` and `KEPT_MINUTE_HEADERS`: never `immutable`, never a year, for the next release changes what lies there. A malformed name, a version of another site, one without a valid yes or with an open flag: the plain 404, as now.
   - **The ruling's "404 after the window" cannot hold; do not build a clock for it.** The hash is made by the running code from the design; no table and no file knows the hash of the release before, so a real old one and a made-up one look alike. A window counted from the start of a process would begin anew with each one. It would also be wrong: while we answer errors the network shows a page for ten minutes more. The 60 s are how long an answer is kept. The report says this under `For the chain session:`.
   - Made-up hashes cost what they cost today: the same reads and the same style sheet made, then a 404 the network also keeps for 60 s. Now it keeps the style sheet instead. Nothing goes into our memory; keep it so.
   - The style below a private link stays as it is: no preview page is kept.
2. **robots.txt**, exactly (`Allow` first, for readers that take the first match instead of the longest):

   ```
   User-agent: *
   Allow: /_s/style/
   Allow: /_s/script/
   Allow: /_s/i/
   Allow: /_s/preview/
   Disallow: /_s/

   Sitemap: <main address>/sitemap.xml
   ```

   - **The condition for previews holds already**: `sealAnswer` puts `X-Robots-Tag: noindex, nofollow` and `no-store` on every answer whose path starts with `/_s/preview/`, errors included. There is no 405 (another method is the plain 404) and no limit, so no 429, on that route. (`/_s/preview%2F…` is another address: the plain 404 of any unknown one.) Change nothing there unless a test shows a hole; the tests pin it.
   - **What lives below the first three**: the style of a version that may be shown; our fonts and script; and **every picture of the live site by its id, also one that only a version without a yes names, or none**. That is Q45.110 as built, and robots.txt does not change who gets it: the id has 62 random bits and no public answer names it. That such a picture is served is **a fault, repaired in the step TWS1S08c (finding TWS1-F1)**: do not repair it here. A test states what is served today, under a name that says so and names the finding; S08c turns it round.
3. **Pictures.** `siteImage` answers the widths of `SITE_IMAGE_WIDTHS` and null for every other, **before** it asks for the store or the database; so the public route and the preview refuse alike. The rest stays: the smallest file at least that wide, else the widest, so a picture 300 wide answers all four with its one file.
   - **Alone this would break pages.** `srcset` and `src` name the widths of the list below the picture's own **and the own one** (`pictureWidths`): 700 wide gives 480 and 700, 300 wide gives 300 only. That own width is the document's claim, which nobody checked, so it cannot be looked up in the row either.
   - So `pictureAddress(id, width)` names the smallest width of the list at least `width` wide, else the widest: `480.webp 480w, 960.webp 700w`. Public pages and previews both make their addresses with it, no two candidates of one `srcset` become the same address, and `SiteBase.image` still takes any width.
   - The list is only ever `SITE_IMAGE_WIDTHS`, imported; no number of it is written in `src` again. Four are enough for "about ten": the pages use no other. Put the comments that say "nearest width" right.

## Done when

- `pnpm test packages/server/test/sites/routes.test.ts packages/server/test/sites/headers.test.ts` passes. Style: another hash of the live version, and of another version with a yes, gives today's bytes with exactly the headers of a minute, without `immutable` and without `31536000`, 304 for today's `ETag`, `HEAD` too; 404 for the same address of a version without a yes, flagged, withdrawn, of another site, and for a malformed hash. Pictures: `/_s/i/<id>/<n>.webp` written by hand for 1, 479, 481, 700, 1919 is the plain 404, the four answer; the picture only a draft names answers at its id, while `/`, `sitemap.xml` and `robots.txt` do not hold that id and the draft's style is a 404; the routes of `BASE_SITE_ROUTES` below the first three allowed paths are exactly the four of today. Previews: both headers on 200, 404, an expired token, a waiting version, an off site, an unknown host, the ticket and an unknown file below the link, `HEAD`, `POST`, `PUT`, an error thrown (`Error` or not) and a made-up route there that answers 429.
- `pnpm test packages/server/test/sites/search.test.ts` passes: the text word for word; read with `robotsRules` of `@erp/knowledge`: an address of every route of `BASE_SITE_ROUTES` below the four paths is allowed, also a page and a picture below a link; `/_s/ticket`, `/_s/`, `/_s/form`, `/_s/styles`, `/_s/preview` are not.
- `pnpm test packages/server/test/sites/images.test.ts packages/server/test/sites/preview-pages.test.ts` passes: all numbers from 1 to 1,920 asked of one picture: four answers, four reads counted at the store, and the refused 1,916 ask neither the store nor the database (both watched, each proven to count by the four); a document that claims 300, 700, 1600 and 5000 for a picture really 300 wide: every address in `src` and `srcset` answers with the picture, on the public page and in the preview.
- `pnpm test packages/server/test/sites/order.test.ts packages/server/test/sites/app.test.ts packages/server/test/sites/keep.test.ts packages/server/test/isolation/sites.test.ts` passes unchanged.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report has `Verify: exit 0`.

Old expectations that change, for these rulings only; the report lists each: routes.test.ts, the hash `0000000000000000` in the style's list of 404s, and "in the nearest width there is" (1 and 481); search.test.ts, the text of robots.txt; images.test.ts, "in the nearest width there is, and in no other" (1, 300, 301, 481, 961), the picture 640 wide asked for 640 (now 960), and `siteImage(…, 300)` in three other cases (now 480).

## Lines for docs/DECISIONS.md

- (Q45.107, brief S08a2) an old or unknown hash in a style address gives today's style sheet, kept 60 s, instead of a 404, as the script does: a page the network still keeps after a release would else show without style. It is never kept long, for the next release changes it. The ruling's "404 after the window" cannot hold: the running code makes the hash from the design, and no table knows the hash of the release before, so an old one and a made-up one look alike; and while we answer errors the network shows an old page for ten minutes more.
- (Q45.106, Q45.109, brief S08a2) robots.txt allows `/_s/style/`, `/_s/script/`, `/_s/i/` and `/_s/preview/`, the rest of `/_s/` stays disallowed: a search engine must see a page as people do, and one that may not fetch a published private link never sees its `noindex` and can list the address with the token.
- (Q45.110, briefs S06 and S08a2) a picture is answered in the widths of `SITE_IMAGE_WIDTHS` (480, 960, 1440, 1920) only, any other is a 404 that asks neither store nor database: a stranger could force 1,920 reads for each picture. The pages name the next width of the list for a picture's own.

## For the reviewer

You did not see the work and try to break it. Look for a page, public or preview, that names an address which does not answer; for the style of a version that may not be shown; for an answer below `/_s/preview/` without both headers, however the path is written; for an old expectation loosened beyond the list above. When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts about 65 minutes and nothing runs beside it (no test, build, server or browser). Before it: drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, and `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red). Then in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S08a3.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S08a3.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S08a3.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', inbox/ai/kpi.test.ts KINB9, schedule.test.ts 'TSCH attack 10', tools/db/prune-test-tenants.test.ts. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S08a3: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

The folder apps/site, its build and health, and what its entry answers before the app (S08b); who may see a picture (S08c); the style's hash below a private link; other widths or a change in packages/site.
