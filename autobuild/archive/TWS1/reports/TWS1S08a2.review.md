Review of TWS1S08a2 "Serving: style, script, pictures, tickets, robots, sitemap, previews".

Verify: exit 0 in 3260 s

(Added by the orchestrator: the full run was started by a script after the review ended, 25 December, 05:13 to 06:07 UTC, on the code of 47b75d48d: 107,068 tests passed, 63 skipped, nothing red; `autobuild/handoff/TWS1/verify-S08a2-review.txt`. That file says "code unchanged: NO" only because the change was committed while it ran; `git diff 47b75d48d HEAD -- packages docs apps tools` is empty.)

One problem found and fixed. **The full `pnpm verify` is still owed**: code and tests changed after the builder's run, and I did not start a new one, as the assignment said. No frozen contract file was changed by the step or by me.

## Found and changed

1. **Low: the 404 below a private link was kept by the network for 60 s.** Only the opened page, its files and errors were `no-store`; everything that did not open (`/_s/preview/<token>/nothing`, a link while its version waits for staff, a site that is off) carried `max-age=60`. The network keeps an answer under its address, so a valid token stayed there as a key, and a link that staff had cleared stayed a 404 for up to a minute more. Q45.107 asks for `no-store` for previews. The builder's report had named this openly.
   - Changed: `sealAnswer` in `packages/server/src/sites/headers.ts` now makes every answer below a private link `no-store`, without a word for the network, and `noindex, nofollow`. The 404 is still the same for every reason, so it does not tell which "off" it is.
   - Tests: `order.test.ts` states the exact headers of the 404 for both kinds of address (its old expectation, `max-age=60` at a private link too, was wrong by Q45.107); `headers.test.ts` asks it of each 200, 404 and 500 below a link, for `GET`, `HEAD` and `POST`, at four hosts, with the token plain and encoded. Without the change 7 tests are red.
   - One line in `docs/DECISIONS.md`.

## Run

- Final tree: `packages/server/test/sites` and `packages/server/test/isolation/sites.test.ts`: 31 files, 484 tests passed. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Six faults planted one at a time, each red, each taken out (hashes of the files compared): the picture check of a preview, the yes of a style's version, `base.preview`, `noindex` in the map, the second question to the gate, its exception for `POST`. A first round is not counted: its restore failed and the faults piled up. I put the files back from the commit and repeated it.
- A probe of my own, removed again:
  - Private link: opens its version's pages, style and picture on a live site, after the yes was withdrawn, and on a paused site. Another picture of the site, `robots.txt`, `sitemap.xml`, a link within the link and the ticket below it: 404. Everything 404 when the site is stopped, the tenant shut, the feature off, or the link's row deleted. Expiry, flag, sister site and other tenant are covered by the step's tests, which I read and ran.
  - 4000 mixed addresses (`..`, `%2f`, `%5C`, `%252e`, `//`, broken encodings, names of real files) over every route: 404 or a file of the list, nothing else, no error, no token in a header.
  - 400 pictures of 900 kB at once: all 200, 1.3 s, 40 to 70 MB more memory. 200 previews at once: 0.8 s.
  - `sitemap.xml` with `&`, `<`, `]]>`, quotes and Arabic letters in a path: well-formed by `xmllint`. A control character would break it, but the check of `@erp/site` allows only `[a-z0-9/-]` in a path. Names and titles are not in the map.

## Read, without a finding

- `routes.ts`, `assets.ts`, `search.ts`, `preview-pages.ts`, `app.ts`, `addresses.ts`, `headers.ts`, `pages.ts`, `serve.ts`, `loaders.ts`, `preview.ts`, `siteImage`, `ticketAnswer`, the client script and the frame of `@erp/site`, and the diffs of all changed tests.
- The second question to the gate: only for a `GET` whose answer the network may keep, and made again only when the site or its main address changed. The ticket is `no-store`, so it is counted and made once.
- Files: names come from a fixed list and patterns, no path from a request reaches the disk. Pictures are looked up by tenant, site and id; other widths than whole numbers from 1 to 1,920 are a 404.
- The token: the page says `no-referrer`, nothing below a link sends on, the site's script does not send or store its address.

## Not covered

- The access log of the hosting provider holds the address of a private link, as the builder says too.
- No run against the real network (no such account is used in a build); what it keeps is judged by the headers.

## For the chain session:

- **`Disallow: /_s/` works against the `noindex` of previews.** A search engine that obeys robots.txt never asks for a private link and so never sees `X-Robots-Tag`; if somebody publishes the link, the bare address, token included, can be listed. A line `Allow: /_s/preview/` in `robotsOf` (`search.ts`) would let the `noindex` be seen. The brief fixes the content of robots.txt, so I left it; it belongs to the same decision as the builder's note on style and pictures.
- **Widths of a picture:** each width from 1 to 1,920 is an address of its own for the network, so a stranger can pass its memory by and cause up to 1,920 reads of the object store per picture and minute. The pages only name `SITE_IMAGE_WIDTHS`; allowing only those would end it. The brief asks for the nearest width, so I left it.
- **S08b:** while a file of `siteAssets()` is missing, each request for a script or font reads all three from the disk again. Health should be red on `missing`.
- The builder's other notes (style after a release, the folder `site/`) hold.
- Nothing to report against the code of TWS7 or TWS18.
