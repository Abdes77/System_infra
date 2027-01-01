STATUS: DONE

TWS1S08a3 "Rulings: style after a release, robots.txt, fixed picture widths". The work is in the working tree; the step itself is not committed (a patch of it was saved with `.tmp/wip.sh TWS1S08a3`, as ordered).

Verify: exit 0 in 3452 s

(`.tmp/verify-TWS1S08a3.out`: `verify: ok in 3452.0 s`, `VERIFY EXIT 0`; 2661 test files passed, 34 skipped; 114999 tests passed, 63 skipped; 25 December, 07:28 to 08:25 UTC. One full run, the first on the tree with main 9d38f8b310 and TWS18 ef5a4e4d43, nothing red. A hash over the code and docs of packages, apps, tools and docs is the same before and after it, and nothing was changed since.)

Before it: `drop database erp_test`, `pnpm db:setup`, `pnpm db:migrate`, `apps/client/test/page-data-settings.test.tsx` alone (13 passed), `vacuum analyze`. The database was new, so 0 test tenants before; those of the run were neither counted nor pruned.

## Done when

1. `pnpm test packages/server/test/sites/routes.test.ts packages/server/test/sites/headers.test.ts`: 41 passed.
   - Style: a made-up and an old hash, of the live version and of another with a yes, give today's bytes and exactly the headers of a minute; no `immutable`, no `31536000`; `HEAD`; 304 for today's `ETag`, 200 for the tag of the old hash; today's own name keeps its year. 404 for a version without a yes, flagged, withdrawn, of another site or tenant, and for seven malformed hashes.
   - Pictures: 480, 960, 1440 and 1920 written by hand answer; 1, 300, 479, 481, 700, 959, 961, 1441, 1919 are the plain 404. The picture only a draft names, and one that nothing names, answer by id under a test name that calls it a fault and names TWS1-F1 and TWS1S08c; `/`, `sitemap.xml` and `robots.txt` hold neither id, and the draft's style is a 404. The routes below the first three allowed paths are the four of today.
   - Previews: both headers, with the whole set compared word for word, on 19 answers of the real route (200, 404, expired, waiting, a stopped site, unknown host, no and made-up token, the ticket, unknown file, refused width, old style hash, `HEAD`, `POST`, `PUT`, `DELETE`, an encoded path), on five thrown things (`Error`, a word, an object, `null`, `undefined`) and on a made-up route that answers 429, whose own words on keeping are overruled. No hole was found; `headers.ts` is unchanged.
2. `pnpm test packages/server/test/sites/search.test.ts`: 5 passed. The text word for word; read with `robotsRules`: an address of every route of `BASE_SITE_ROUTES` below the four paths is allowed, and a page, picture and style below a link; `/_s/ticket`, `/_s/`, `/_s/form`, `/_s/styles`, `/_s/preview` are not. A new route is red there until it is judged.
3. `pnpm test packages/server/test/sites/images.test.ts packages/server/test/sites/preview-pages.test.ts`: 35 passed. All numbers from 1 to 1,920: four answers, four reads, the database asked four times; the other 1,916 alone: 0, 0, 0; the four alone: 4, 4, 4. A document that claims 300, 700, 1600 and 5000 for a picture 300 wide: the four `srcset` are as expected, no candidate twice, and every address answers with the picture, on the public pages and in the preview.
4. `pnpm test` of order, app, keep in `packages/server/test/sites` and `packages/server/test/isolation/sites.test.ts`: 70 passed, the files unchanged.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each. docs/DECISIONS.md has the three lines of the brief.

Planted faults, one at a time, each taken out again (the files' hashes are the same): 10, all red. An old hash kept a year; the asked hash as `ETag`; no question for the yes; the width checked after the store is asked for; no width check; the raw width in the address; the next width but one; robots.txt without the preview line; `sealAnswer` without `X-Robots-Tag`, and without `no-store`.

## Old expectations changed, for the rulings only

- routes.test.ts: `0000000000000000` left the style's list of 404s (malformed hashes took its place); "in the nearest width there is" lost 1 and 481, which are now 404s.
- search.test.ts: the text of robots.txt.
- images.test.ts: "in the nearest width there is, and in no other" asks the four widths instead of 1, 300, 301, 481, 961 (300 is now null for the small one); the picture 640 wide is asked for 960 instead of 640; `siteImage(…, 300)` is 480 in "is null when its object is gone", "is still there when its file_objects rows are gone" and "nothing is stored or served".

## Seen red once, not this step's

A run of all of `packages/server/test/sites` before the full verify had one red test of 527. I had kept only the end of its output, so its name is inferred from the lines printed there (678 and 679): they fit only `packages/server/test/sites/door/review-order41.test.ts` (TWS18), case "a wrong proof is checked without the derivation a sum costs", line 677, `expect(checking).toBeLessThan(asking / 3)`. The values are lost. It compares milliseconds. The same folder again: 527 passed; the file alone three times: 20 passed each; green in the full verify. Nothing was changed for it.

## Deviations:

- None in the code. A picture asked for in a refused width while no object store is configured is now the plain 404 instead of a 500: it follows from checking the width first.
- The "off site" of the preview cases is a stopped one: a new or paused site's private link opens, by Q45.109.

## Used:

- `SITE_IMAGE_WIDTHS`, `siteCss`, `pictureWidths` of `@erp/site`; `KEPT_MINUTE_HEADERS`, `keptAnswer`, `sealAnswer` of S08a1 and S08a2; in the tests `robotsRules` of `@erp/knowledge` (npm `robots-parser`, installed) and the helpers of the site tests. Nothing generic was to be written, so no search; nothing copied, no dependency added, no row in `THIRD_PARTY.md`.

## Skipped:

None. No screen belongs to this step and none is owed.

## For the chain session:

- **"404 after the window" is not built, because it cannot hold.** The running code makes the hash from the design; no table and no file knows the hash of the release before, so an old one and a made-up one look alike. A window counted from the start of a process would begin anew with each one, and it would be wrong too: while we answer errors the network shows a page for ten minutes more. The 60 s are how long an answer is kept. Every well-formed hash of a version that may be shown gives today's style.
- **TWS7:** the comment on `SiteBase.image` in `packages/site/src/part.ts` (lines 66 to 70) still says that any width from 1 to 1,920 must be answered with the nearest file. The server now turns any width into the next of `SITE_IMAGE_WIDTHS` when it makes the address, and answers no other. Only the words are out of date; the file is frozen here.
- **Whoever changes `SITE_IMAGE_WIDTHS`:** a width taken out makes the pictures of pages that are still kept a 404 for up to 60 s, ten minutes more during errors. Add freely, take out late. For this step it does not matter as long as `sites.core` is off for everyone.
- **TWS18:** the test of the section above is red now and then by its milliseconds.
- **S08c** turns the case "a picture only a draft names, or none, is served by its id" in routes.test.ts round.
