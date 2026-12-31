# Review of TWS7S04

No behavioural fault found. Two comments were wrong and are corrected; no code or test was changed.

## Changed

- Minor, `packages/site/src/part.ts`: the comment on `PartRenderInput.heading` said 1 for the first section of the page. The frame gives 1 only to a `hero` in first place, and the writers of the parts read this comment.
- Minor, `packages/site/src/text.ts`: the comment named a component `Words` that does not exist; it is `CatalogText`.

## Checked by reading

- All of `src/render/`, `src/css.ts`, `src/text.ts`, `src/pictures.ts`, the move of `isBlank`, the tests, and the code they rest on (`readAddress`, `fieldsOf`, `parseMarkdown`, `dirOf`).
- Values of the document: looked up only through `Object.hasOwn`, a `Map` or a closed list. Addresses go through `readAddress` and a page that exists. Section ids are matched and prefixed. Colours are matched against the pattern.
- The forced links of the footer: a broken legal section, a second page with the same key, an id used twice and an invisible title do not remove them.
- The tests assert what "Done when" names. The search for intrusions is itself tested with planted ones.
- No frozen contract file changed, nothing was copied from elsewhere, and no work of a later step is in the diff.

## Checked by running

- `pnpm test packages/site`: 17 files, 703 tests passed.
- `pnpm --filter @erp/site typecheck` and `biome check packages/site`: no errors.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0, after the changes above.
- A throwaway script in Chromium, now removed: a page of the test parts with a 69-character site name, 12 menu entries, five languages and a hero; both headers; Swedish and Arabic; 320, 760, 780 and 1,280 px. No sideways scrolling, no header, footer or action link under 44 px, and axe-core reported no violations, with the narrow menu open where it is shown.
- Markdown fields filled with 5,000 characters of one repeated mark (backtick, `*a`, `**a`, headings, list items, spaces, U+2028), and one of 150 `[`: each page took under 20 ms.

Not run: the full `pnpm verify`. The brief leaves it out for a reviewer who changed nothing outside `packages/site`. The builder's report has `exit 0 in 1287 s`; I did not repeat it.

## Left as it is, for later steps

- `siteCss` replaces colours that break the pattern. A set of valid colours that cannot be read (text in the colour of the page) is used as given; only `checkSite` refuses it. That follows the words of the brief, but it means that hiding the legal links by colour is stopped by the check alone. TWS7S11 (the attack review, point 3) should decide whether `weakPairs` should count here too. The cost of that: a later, stricter limit would turn old sites to the default colours.
- A focus ring stands 3 px outside its element. In a band `on-main` or `on-accent` the part must keep a padding of at least 6 px around links, or a white ring falls on a white page (TWS7S05a and later). The `hero` of the test parts has no such padding.
