STATUS: DONE

# TWS7S07 · Structured data: JSON-LD with its escape

Every public page now has one `<script type="application/ld+json">` in its head (none in a preview or on a `noindex` page): the business (`LocalBusiness` or `Organization`), `BreadcrumbList` and `FAQPage`, built by `packages/site/src/structured.ts` with `structuredData` and `jsonForScript`.

Verify: exit 0 in 1035 s

## Done when

- `pnpm test packages/site`: `Test Files 34 passed (34)`, `Tests 1133 passed (1133)`. `test/support/**` and `test/parts/conformance.test.ts` are unchanged.
- `pnpm test packages/site/test/structured.test.ts`: `Test Files 1 passed (1)`, `Tests 22 passed (22)` (the three examples page by page with exact data for one page each, breadcrumbs three levels deep, languages, newer and broken `profile.current`, preview, `noindex`, hostile documents).
- Escape: tested on `jsonForScript` directly with every `HOSTILE_TEXTS` entry, `<b>`, `</script>`, `<!--`, `</SCRIPT `, U+2028/U+2029 and lone surrogates as name, question and answer; `htmlparser2` finds one data block without `<`, `>` or `&`, and parsing gives the value back. One more test pins that React writes the string unchanged.
- Ratings: the tests fail on a rating word in the data of any example page (whole string) or hostile document (member names and `@type`), and one test shows the check bites.
- `pnpm install --frozen-lockfile`: `Already up to date`. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (`check ok: ... pins, licences ... selftest`).
- `pnpm verify` (full, one run): `verify: pnpm test ok in 1035.5 s`, `verify: ok`, `exit 0 in 1035 s`.

## Existing code (rule 14)

`schema-dts` 2.1.0 (Apache-2.0, with `schema-dts-lib` 1.1.0, Apache-2.0) as named by the brief, types only, as a dev dependency; in the catalog and in `tools/checks/pins.mjs`. `parseMarkdown` of `@erp/blocks`, `siteOf`, `sectionsOf`, `shownText`, `followed` and `currentProfile` are reused. Nothing copied.

## Deviations

- `src/render/frame.tsx` (outside "Owns", wiring): a `structured` prop, written as the data script in `<head>`.
- `test/render/frame.test.tsx` counted every `<script>` and so failed on the data block. It now counts only scripts that run (same expectations as before) and also pins exactly one data block with no `src`.
- An `Organization` has no `openingHoursSpecification`: schema.org and its types give it to places only.
- Where the brief left a choice (all in `docs/DECISIONS.md`): the address is that of the legal details, replaced by a newer `profile.current` address when `contact` on the page shows one; phone and e-mail come from the page's own `contact` first; no breadcrumbs for a page without an address or with one step; a question without an answer is left out.
- Known limit, as the brief words it ("the first section `hours` of the site"): a page with a second `hours` section holding different hours, and no newer value, shows other hours than its data says.

## Skipped

None.
