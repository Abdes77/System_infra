STATUS: DONE

# TLFCS09: pages of places

Verify: exit 0
1434 s, one full verify shared by TLFCS07 to TLFCS16 (board order 159) on git tree 577158519ce55ea74f7d519ea7aa32663a6814be, which holds the code of all ten; this step's files are unchanged since.

## Built

- `packages/server/src/finder/catalogue/page.ts` (new): the squares of a search in the order of salt and square, pages of at most 500 places and 8 files, the cursor.
- `reader.ts`: `page`; `createCatalogueReader` and `catalogueReader()` are full `CatalogueReader`s; `CatalogueCounter` is gone and its doc comment moved, now also saying that a caller must not stop at an empty page. `index.ts` exports the type `CatalogueReader`.
- `packages/server/test/finder/catalogue/page.test.ts` and `packages/server/test/isolation/finder-catalogue.test.ts` (both new).
- One comment each in `area.ts` and `count.test.ts`, which named `CatalogueCounter`.
- Three lines for `docs/DECISIONS.md` are in `.tmp/decisions/TLFCS09.md`.

## Done when

`pnpm test packages/server/test/finder packages/server/test/isolation/finder-catalogue.test.ts`: `Test Files 8 passed (8)`, `Tests 226 passed (226)`. `pnpm exec biome check --write` on `page.ts` and the two test files: `No fixes applied`. `tsc --noEmit` of `packages/server`: no line naming `finder`.

- **200 searches.** "gives what a plain loop finds ... 200 searches (seed 39090)": on 2,000 places all pages together are the plain loop's places, each once, at most 500 a page, never more than `count`. All nine kinds of area of `support.ts`, some searches with two areas, some with a category or a parent.
- **Same pages, other salts.** "is the same for one release, search and salt" (another cache, and the modules loaded anew); "at least 40 of 50 first places", on a made-up city of 300 squares.
- **Rare category.** "with at most 8 files a page": the second page asks for squares only, empty pages with a `next` on the way; "counts the parts of the index among the 8 files".
- **Cursor.** "is refused when torn, changed, too long, or of another search or salt" (every single character changed, 5,000 characters); "a square of another search: refused, no square read"; "of an old release starts ... from the front".
- **Missing square.** "catalogue_missing, never a gap": the pages before it are those of the intact walk.
- **Long ids.** "keeps the cursor short with the longest ids an import lets through": the id `toPlace` makes of 300 characters of 4 bytes has 200; 1,200 such places in one square come once each in 3 pages, every cursor within 1,000 characters.
- **Places without a region.** "found by the city, not far from it, each once": 400 of them beside the city, across a square's border, come with the city's 300 (also with the region given and with two areas that share them), 50 far away do not; the country gives all.
- **Isolation (K1).** `finder-catalogue.test.ts`: the same answers alone, after each other, in turns in either order and at once; no answer, error, cursor or key read holds a salt.
- **Phases and full verify:** not run by me, as instructed; they run once for all steps.

## Reused

No search under rule 14: pages over the platform's own format. Used: `areaOf`, `squareFile`, `withChildren`, `compareText`, `node:crypto`; in tests `packCountry`, `toPlace`, `writeInventedCatalogue` and the helpers of `support.ts`.

Deviations:

1. The cursor's `after` holds a hash of the last id, not the id (the brief: "after the last id given"), so that the limit of 1,000 characters holds for every id.
2. The cursor's `square` is `<country>/<name>`.
3. "A `square` of another search ... no file read": which squares a search has is known from its index and parts, so those are read (or come from memory). No square file is read and no key is built from the cursor's text.
4. `next` can be non-null when the squares that are left turn out to hold nothing; they are not read to find out.
5. A place is returned as a copy, so that a caller cannot change what memory answers to the next tenant.

Skipped: none. No real bucket and no real release was read. Speed of a walk over the whole US (every page orders all squares of the search again) was not measured (TLFCS17).

## Shared files with TLFCS08

- `page.ts` and the `page` parts of `reader.ts` and `index.ts` were committed with TLFCS08, because the two steps share those files and one full verify saw them together. This step's commit adds the tests; its review covers `page.ts` too.
