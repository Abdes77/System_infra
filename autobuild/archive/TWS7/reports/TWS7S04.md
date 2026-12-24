STATUS: DONE

Built `renderPage`, `siteCss`, `pictureWidths`, `SITE_IMAGE_WIDTHS`, `SITE_FONTS` and the kit. `src/render/clean.ts` reads a document nobody trusts, `page.tsx` puts the page together, `frame.tsx` holds head, header and footer, `kit.tsx` the pieces of the parts, `src/css.ts` the style sheet, `src/text.ts` and `locales/` the built-in texts.

Verify: exit 0 in 1287 s

(Full `pnpm verify`, one run, in the background: 1593 test files passed, 26 skipped; 62963 tests passed, 48 skipped.)

## Done when

- `pnpm test packages/site/test/render`: 6 files, 127 tests passed. `frame.test.tsx` reads each page with `htmlparser2`: `lang`, `dir`, title, description, canonical, `hreflang` and `x-default`, one `h1` with and without a hero, landmarks and their names, skip link, both menus, language links, preview, `noindex`. The character set is the first element of the head and ends before byte 1,024, also with a preload of addresses of over 400 characters. `pnpm test packages/site`: 17 files, 703 tests passed.
- Same bytes: test "come from the same input, whatever the order of its members" (every object with its members reversed, three pages, two languages).
- Hostile text: `hostile.test.ts` puts ten hostile texts and ten wrong values into every place of the test document in turn (over 150 places, containers included), renames or removes every member, and renders every page in every listed language: no exception, no element, attribute, address or comment from the data, always one `h1`. The search itself is proven on seven planted intrusions. A content of 100,000 levels only leaves its section out.
- Empty `footer`: test "links the legal details and the privacy text also when it names nothing, once"; also from two pages, and with a broken legal section placed in front. Ring: `css.test.ts` "has a focus ring that is seen on every ground" (`onMain`, `onAccent`). `data-page` and `data-version`: "names its page and its version".
- Pictures: `pictures.test.ts` (700 gives 480 and 700, 4,000 gives four); "load the first picture of the page at once and every other one late" goes across sections.
- CSS of the three example designs: no colour outside `:root`, no physical direction, no `url(` but the fonts, text only in pairs of `SITE_COLOR_PAIRS`. `red;}body{...` gives the default colour.
- Catalogs: same keys, same placeholders, none unused (`text.test.ts`). No text has a placeholder yet, so filling is tested with one put in for the test. The unused test looks for a quoted key in `src`; for the 35 `language.*` keys, which are built from the language code, it only checks that the code is valid.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. After them only one redundant call in `page.tsx` was removed; the full run above came after that and holds all three.

Also looked at in Chromium, with a throwaway script that is not committed: pages made of the test parts in the three example designs, one in Arabic, at 320, 390 and 1,280 px. No sideways scrolling, the header, menu, footer and action links at least 44 px, one menu shown, opening it moved `main` by 0 px, axe-core reported no violations.

Existing code (rule 14): no search. The step is specific to this product; it uses `react-dom/server`, the Markdown parser of `@erp/blocks`, `dirOf` of `@erp/i18n` and, in tests, `htmlparser2`.

Files other tracks also edit: `docs/DECISIONS.md` (eight lines at the end).

Deviations:
- Files beside those under "Owns": `src/render/clean.ts` and the test helper `test/render/read.ts`. `isBlank` moved unchanged from `src/check/rules.ts` to `src/limits.ts`, because the renderer needs the same answer.
- `test/support/test-parts.tsx`: the parts now use the kit. `hero` and `pictures` are in a second list, `PAGE_PARTS`, because `test/check/codes.test.ts` needs `hero` to be unknown.
- The wide menu and the `<details>` stand in one `nav`, so there is one landmark.
- `siteText` returns `{ text, lang }`, so that English can be marked. In an `aria-label` it cannot be marked.
- When one bad colour makes the set unreadable, all colours become the defaults.
- `renderPage` does not catch an exception of a part whose own schema accepted the content: that is a mistake of the part, and the tests of the parts must see it.
- The other choices are in `docs/DECISIONS.md`.

For the parts (TWS7S05a):
- `Picture` is eager only with `first` on the section's first picture. The frame counts a picture in the content, so a variant that hides it leaves the page without an eager one.
- `Markdown` in a section without a title takes `under={1}`.
- Not tested: a telephone number with spaces may be shown in the wrong order in a right-to-left page unless it has `dir="ltr"`; the kit does not set it.

Skipped: none.
