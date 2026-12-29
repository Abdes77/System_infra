# TWS7S07 · Structured data: JSON-LD with its escape

## Outcome

Search engines read from a page who the business is, when it is open, where the page stands in the site, and its questions and answers: `schema.org` data in one `<script type="application/ld+json">`. No text can end that element, and no rating is ever written. (The headers of the site allow it: `script-src 'self'` stops
running scripts, and a data block is never run.)

## Read

- packages/site/src/render/page.tsx, src/parts/{contact,hours,faq,legal}/index.tsx, src/parts/profile.ts, src/address.ts, src/render/kit.tsx (`T`), test/support/read-page.ts
- pnpm-workspace.yaml (the catalog), tools/checks/pins.mjs lines 10 to 40

## Owns

- packages/site/src/structured.ts, its call in src/render/page.tsx, test/structured.test.ts, packages/site/package.json (`schema-dts` under `devDependencies`: types only)
- Outside the package, because every version lives there: `schema-dts` 2.1.0 (Apache-2.0; its one dependency `schema-dts-lib` 1.1.0 is Apache-2.0 too; published on 2 October 2026) in the catalog of `pnpm-workspace.yaml` and with a reason in `tools/checks/pins.mjs`; `pnpm-lock.yaml`

## Do not change

- packages/site/test/support/**, packages/site/test/parts/conformance.test.ts.

## Interfaces

```ts
export function structuredData(input: { doc: SiteDoc; page: SitePage; language: string; data: SiteData; base: SiteBase }): Graph;   // types of schema-dts, import type only
export function jsonForScript(value: unknown): string;
```

- `jsonForScript`: `JSON.stringify`, then `<`, `>`, `&`, U+2028 and U+2029 as `\u003c` and so on; `JSON.parse` of the result gives the value back. React 19 changes only `<script` and `</script` in the string child of a `<script>`; `<!--`, `<b>` and `&` pass through. So `<script type="application/ld+json">{jsonForScript(graph)}</script>` needs no
  `dangerouslySetInnerHTML`, but this escape is the only thing between a text and the page: it is applied to the whole string, never to parts of it.
- One `{ "@context": "https://schema.org", "@graph": [...] }` a page, in the language of the page (else the default language):
  - the business: `LocalBusiness` when a section `contact` of the site has an address, else `Organization`; name, address, e-mail, phone, `vatID` from `SiteLegal`, a phone or e-mail that `contact` shows before those; `url` the front page; `openingHoursSpecification` from the first section `hours` of the site (`dayOfWeek` as
    `https://schema.org/Monday`, `opens`, `closes`; `24:00` is written `23:59`). On pages that show `hours` or `contact`, a fitting newer `profile.current` of that section counts, read with the same `safeParse`: the page and its data must not say different things;
  - `BreadcrumbList`: the front page, then each page whose path is a parent of this one, then this page; none on the front page;
  - `FAQPage` only when **this** page has a section `faq` whose content its schema accepts: the questions and answers it shows, answers as plain text (the Markdown read by `parseMarkdown`, its marks dropped).
- Addresses only from `base.page` and, never, from the data. Empty members are left out, not written as empty.
- **Never** `aggregateRating`, `review`, `ratingValue`, `Review`, `Rating`, whatever the document holds; quotes are not written at all.
- In a preview and on a `noindex` page nothing is written.

## Rules of this track

- `packages/site/src` is pure: no database, network, clock (`Date.now`, `new Date`), randomness, `process` or `node:` module. The one
  exception is browser code, which has exactly these places: `src/client/**`, `src/parts/<key>/client.ts`, `src/parts/chat/browser.ts` and `src/parts/chat/browser/**`. Never, not even there, `dangerouslySetInnerHTML`, `innerHTML`, a `style` attribute, an `on…=` attribute, `eval`,
  `new Function` or `import()`: the pages are served under `script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'`.
  The check `no-eval` reads tests too, as plain text: write such strings in tests in pieces (`'ev' + 'al('`).
- **The writer of a document is an attacker.** The check (`checkSite`) and the renderer each hold alone; neither trusts the other. Look a
  value up by a key from the data only in a `Map` or after `Object.hasOwn`. Every regular expression runs in linear time on hostile input.
- Builder rule 16 (no new UI before the mock-ups) does not hold this track back: the public pages are the product itself and are built (design of part 45, section 16). It adds no screen of the app and no browser test in `e2e/`.
- Existing code first (builder rule 14): the packages a brief names were looked up, with their licences; take no other. Nothing is copied from another project; if a file ever is, it gets its row in `THIRD_PARTY.md`.
- Text for people comes from `packages/site/locales/*.json`, never from code. Logical directions only (`start`, `end`, `inline`, `block`). Colours only as
  the site's CSS variables. `export *` is not used; `src/index.ts` exports by name.
- Do not create a folder `test/contract` (it would be frozen). Files other tracks also edit get one line, in the order of the key; name each in the report.
- No check, test or limit is weakened. The two narrow changes to checks that this track makes (`no-crm-code` in TWS7S01, `egress-only` in TWS7S09) are described there word for word; nothing beyond them.
- Decisions: `- TWS7S07: …` lines at the end of `docs/DECISIONS.md` under `## Final build, track TWS7` (add the heading if it is not there). Do not read the rest.
- Prove it: `pnpm --filter @erp/site typecheck`, `pnpm exec biome check --write packages/site`, the tests below, then `node tools/verify.mjs --only typecheck`,
  `--only lint`, `--only check` (first `pg_ctlcluster 16 main start`). Last, one full `pnpm verify` to its end, in the background (about 27 minutes; over 1,000 s
  is no failure when every test passed): `mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/TWS7S07.log 2>&1; echo "exit $? in $(($(date +%s)-S)) s" >> .tmp/TWS7S07.log) &`.
  Wait with this one command, repeated at most four times, with a shell time limit of 600,000 ms: `timeout 590 sh -c 'until grep -q "^exit " .tmp/TWS7S07.log; do sleep 5; done'; tail -n 3 .tmp/TWS7S07.log`.
  If only tests outside the files you changed fail: run each of them alone, then repeat the full run once. Report both runs, and write the test as a finding (`Finding for the keeper: …`). `Verify: exit 0` is written only from a run that ended so.
  The report has the line `Verify: exit 0 in <seconds> s`, at the start of a line. A reviewer runs everything but the full run, unless it changed files outside `packages/site`.

## Done when

- `pnpm test packages/site` passes, with the reader and the conformance test unchanged
- `pnpm test packages/site/test/structured.test.ts` passes: the three examples page by page (exact data for one page each), breadcrumbs of a page three levels deep, both languages, newer and broken `profile.current`, preview, `noindex`, a hostile document
- the escape, tested on `jsonForScript` directly (a page alone would hide a missing escape for `</script`, which React changes by itself): every entry of `HOSTILE_TEXTS`, `<b>`, `</script>`, `<!--`, `</SCRIPT `, U+2028 and lone surrogates in the company's name, a question and an answer; `htmlparser2` finds one data block, its text holds no `<`, and parsing gives the text back
- a test fails when a word of ratings appears in the data of any example or hostile document
- `pnpm install --frozen-lockfile`, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` (it holds versions and licences) exit 0; the report has the `Verify:` line

## Out of scope

- Sitemap and `robots.txt` (TWS1); products, events, offers (later tracks).
