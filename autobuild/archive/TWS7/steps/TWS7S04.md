# TWS7S04 · Rendering: `renderPage`, `siteCss` and the frame of a page

## Outcome

A document, a page key and a language become a whole HTML page, and a design becomes one style sheet: the same input gives the same bytes. The page is a document, not an application: no React in the browser, everything works without script. A text
of an attacker can only ever be text. The parts of the next steps are made from the small kit written here.

## Read

- packages/site/src/{doc,limits,fields,part,address,colors}.ts, src/check/index.ts (only its exports), test/support/test-parts.tsx
- packages/i18n/src/text.ts (`dirOf`), packages/ui/src/styles.css lines 14 to 33 (the two fonts and their ranges)
- packages/print/src/html/index.ts (only to see that its builder is for paper; do not use it)

## Owns

- packages/site/src/text.ts, locales/{en,sv,ar}.json, src/render/{page,frame,kit}.tsx, src/css.ts, src/pictures.ts, the exports in src/index.ts, test/render/*.test.ts(x), test/support/test-parts.tsx

## Interfaces

```ts
export type SiteData = Readonly<Record<string, Readonly<Record<string, unknown>>>>;   // section id -> loader key -> value
export function renderPage(input: { doc: SiteDoc; pageKey: string; language: string; data: SiteData; base: SiteBase }): string;
export function siteCss(design: SiteDesign): string;
export const SITE_IMAGE_WIDTHS = [480, 960, 1440, 1920] as const;
export function pictureWidths(width: number): readonly number[];  // those below `width`, then min(width, 1920); at most four
export const SITE_FONTS: readonly { file: string; source: string }[];  // name beside the style sheet, path in the repository
```

- `renderPage = createRenderer(PARTS)`; `createRenderer(parts)` stays inside the package, so that tests use the test parts (the real ones come in TWS7S05a). `<!DOCTYPE html>` plus `renderToStaticMarkup` of `react-dom/server`. An unknown page key or a language the site does not list is the
  caller's mistake: `RangeError`. Nothing in the document's content may cause an exception.
- **It does not trust the check** (a document may have been checked by an older version): a section with an unknown part or variant, or content its schema refuses, is left out; an address goes through `readAddress`, and without an answer the label is plain text; a page key that does not exist likewise; control
  characters are removed; a design value outside its closed list or pattern falls back to a default.
- **Head**: `charset` first (React moves a preload for the first picture to the front: the charset must still be within 1,024 bytes; assert it), viewport, `<title>` as one string (`page – site`; the site's name alone if equal), description, style sheet, script with `defer` only when the page
  names a module. Canonical, and `hreflang` for each language plus `x-default`, from `base.page`; in a preview none of these. `noindex` or a preview: `<meta name="robots" content="noindex">`.
- **Body**: skip link; `header` with the site's name (a link to the page `/`, if there is one), `nav` with `aria-current`, the languages as links to this page (own names from the catalog, `lang` and `hreflang` set); `main id="main"`; `footer` with its pages, the company name and `base.footerSlot`. The footer **always** links the first page that has a section `legal` with `imprint` or `full`, and the first with `privacy` or `full`, whatever `footer` says, without doubling an entry: a tenant cannot hide who it is (E-commerce Directive art. 5).
  `<body>` carries `data-page` (the page's key) and, when `base.version` is not null, `data-version`: tickets and visits read them there.
  Menu without script and without a jump in the layout: one list for wide windows and a `<details data-module="menu">` with the same links for narrow ones; CSS shows exactly one. Landmarks of one kind have different names from the catalog.
- **Exactly one `h1`**: the first section, if its part is `hero`, gets `heading: 1`; every other section gets 2. Without a hero in first place the frame writes the page's title as `h1` above the sections.
- A section: `<section id="s-<id>" class="part part-<key> v-<variant>">`, with `data-module` when the part has a `script`. `data[id]` only by `Object.hasOwn`. Every id of ours in the page has a prefix.
- **The kit** (`src/render/kit.tsx`): `T` (a text in the page's language, else in the default language inside `<span lang>`, with `dir` when it differs), `SectionTitle`, `Markdown` (blocks of `parseMarkdown` with `follow` = `readAddress` and the page exists; headings start one below the section's and never skip a level),
  `Picture` (eager with `fetchpriority="high"` for the page's first, else `loading="lazy"`; `srcset` from `pictureWidths`, `sizes` from a closed list `full | half | third`, `width`, `height`, `alt`), `Action` (a link that looks like a button, with a form for a coloured band: `onMain` as background, `main` as text), `Link`. Links to other sites get `rel="noopener"`; no `target`.
- `src/text.ts`: `siteText(key, language, values?)`: the catalog of the exact language, else of its first part (`sv-SE` → `sv`), else English marked with `lang="en"` where it is shown. `{name}` is filled in one pass (a value that holds `{x}` or `$&` stays as it is). Flat JSON files with the same keys in all three.
- **`siteCss`**: variables on `:root` (`--page`, … one per role, radius, spacing, font), the base, then `css` of every part. No `url(` but the two fonts, no `@import`, no colour but `var(--…)`. Backgrounds and text only in the pairs of `SITE_COLOR_PAIRS`; text never lies on a picture. Visible focus: the ring is `focus` on `page` and `surface`, and `onMain` or `onAccent` inside an area with `main` or `accent` as background. Targets are at least 44 px, no
  horizontal scrolling at 320 px, `prefers-reduced-motion` respected. The signature has no address, so fonts are named relative to the style sheet: `url("fonts/manrope-wght.woff2")`; the server (TWS1) serves `SITE_FONTS` (from `packages/ui/src/fonts/`) beside it.
  `system`: the system stack; `manrope`: Manrope, then system; `alexandria`: Alexandria (Arabic letters only), then Manrope, then system. `font-display: swap`, with the ranges of `styles.css`.
- React 19 writes the text of a `<script>` almost as it is: only `<script` and `</script` are changed; `<!--`, `<b>` and `&` pass through. This step writes no such element; TWS7S07 does, with its own escape.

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
- Decisions: `- TWS7S04: …` lines at the end of `docs/DECISIONS.md` under `## Final build, track TWS7` (add the heading if it is not there). Do not read the rest.
- Prove it: `pnpm --filter @erp/site typecheck`, `pnpm exec biome check --write packages/site`, the tests below, then `node tools/verify.mjs --only typecheck`,
  `--only lint`, `--only check` (first `pg_ctlcluster 16 main start`). Last, one full `pnpm verify` to its end, in the background (about 27 minutes; over 1,000 s
  is no failure when every test passed): `mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/TWS7S04.log 2>&1; echo "exit $? in $(($(date +%s)-S)) s" >> .tmp/TWS7S04.log) &`.
  Wait with this one command, repeated at most four times, with a shell time limit of 600,000 ms: `timeout 590 sh -c 'until grep -q "^exit " .tmp/TWS7S04.log; do sleep 5; done'; tail -n 3 .tmp/TWS7S04.log`.
  If only tests outside the files you changed fail: run each of them alone, then repeat the full run once. Report both runs, and write the test as a finding (`Finding for the keeper: …`). `Verify: exit 0` is written only from a run that ended so.
  The report has the line `Verify: exit 0 in <seconds> s`, at the start of a line. A reviewer runs everything but the full run, unless it changed files outside `packages/site`.

## Done when

- `pnpm test packages/site/test/render` passes, reading each page with `htmlparser2`: `lang`, `dir` (`ar` is `rtl`), title, description, canonical, `hreflang`, one `h1` with and without a hero, landmarks, skip link, menu, language links, preview, `noindex`
- the same input twice gives the same bytes, also with the members of every object in another order
- hostile text in every place of the document (name, titles, legal, texts, Markdown, picture ids, language codes, colours, section ids) appears as text or not at all: no new element, attribute or address; a document `checkSite` would refuse is rendered without an exception
- with an empty `footer` the legal details and the privacy text are linked, once each; the CSS gives the ring on a coloured band `onMain` and `onAccent`; `data-page` and `data-version` are there, and no `data-version` without a version
- pictures: 700 wide gives 480 and 700; 4,000 gives four; the first is eager, the others lazy, also across sections
- a test reads the CSS of three designs: no colour outside `:root`, no physical direction, no `url(` but the fonts; a design with `red;}body{…` as a value gives the default colour
- the three catalogs have the same keys and the same placeholders, and none is unused
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- The real parts (TWS7S05a, TWS7S05b, TWS7S06), JSON-LD (TWS7S07), the script itself (TWS7S09), headers and addresses of the server (TWS1).
