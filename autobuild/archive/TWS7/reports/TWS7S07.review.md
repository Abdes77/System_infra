# Review of TWS7S07 · Structured data: JSON-LD with its escape

No fault found in the source; `packages/site/src/**` is unchanged. One gap in the tests, closed in `packages/site/test/structured.test.ts`.

Problem found and fixed:

1. **Low, rules of the brief that no test held.** I broke `structured.ts` in 21 ways, one at a time; 12 passed the tests. New tests, for those that change what a site says and for two rules I read as untested:
   - the default language where the language of the page has no text (an answer, the title of a breadcrumb), and the name of the site for a page without a title;
   - the hours are those of the first `hours` section of the site, on every page, when a second one differs;
   - the name of the site when the legal details have no company name;
   - no breadcrumbs with one step alone, or for a page whose path is no text;
   - a newer e-mail is not taken where `contact` leaves the e-mail out (added to the existing test for address and phone).

   Four of the 12 changes are found now. Eight still pass. Seven matter only for a document the check refuses or for values that cannot be seen: two pages with one key or one path, a slash at the end of a path, blank addresses (two), a section id used on two pages, and an address that may not be followed, whose text is the same but for marks inside it. The eighth takes the default language away from a question alone; the new test covers the answer, which goes through the same function.

Left as it is, for the keeper:

- **The address follows the brief and can differ from the one `contact` shows.** The brief takes the address from the legal details and puts only phone and e-mail of `contact` before them. A company whose registered office is not its shop gets a `LocalBusiness` at the office, while its contact page shows the shop. In the examples both are the same place. If the shop is meant, `contactOf` needs `words(now.address) ?? own.address`, and the line in `docs/DECISIONS.md` changes.
- A page with a second, different `hours` section and no newer value shows other hours than its data says. The step's report and `docs/DECISIONS.md` name it; the brief asks for the first section.

Checked and found right:

- Escape: applied once, to the whole string, in `page.tsx`; no other way from a text into the block. Nothing uses `dangerouslySetInnerHTML`.
- Sections, texts, links in Markdown and newer values are read with the functions the renderer uses (`sectionsOf`, `shownText`, `followed`, `currentProfile`), so a section that is not shown is not in the data. Values are looked up with `member` (`Object.hasOwn`) or in a `Map`.
- Addresses come from `base.page` alone. Nothing is written in a preview or on a `noindex` page. No member for ratings or quotes exists.
- `Organization` without opening hours: right by schema.org, and recorded.
- `frame.test.tsx`: not weakened. It still pins the scripts that run, and now the one data block.
- `schema-dts` 2.1.0: `import type` only, dev dependency, in the catalog, the pins and the lock file with `schema-dts-lib` 1.1.0. Nothing copied, so no row in `THIRD_PARTY.md`.
- `test/support/**` and `conformance.test.ts` unchanged. No frozen contract file changed.

Commands run after the change:

- `pnpm test packages/site`: 34 files, 1,138 tests passed. `pnpm test packages/site/test/structured.test.ts`: 27 passed.
- `pnpm exec biome check packages/site`: no error. `pnpm install --frozen-lockfile`: done.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node tools/kpi/sites.mjs --only KWS2 --gate`: exit 0, 0 violations on 144 pages. Its changes in `docs/KPI_LOG.md` and `autobuild/kpi.json` were taken out again, because this is no new measurement for the log.
- `node tools/kpi/sites/quick.mjs`: 97, 96 and 100 points; the largest page I saw is 6.5 kB gzip (I kept the last 20 lines of the output, without the craftsman's front page).

Not run: the full `pnpm verify`. The brief leaves it out for a reviewer who changes nothing outside `packages/site`. The step's own log ends with `exit 0 in 1035 s`.
