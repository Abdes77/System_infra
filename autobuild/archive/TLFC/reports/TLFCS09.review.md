# TLFCS09: review

No wrong behaviour was found in `page.ts`, `reader.ts` or `index.ts`; none of the three was changed. Five gaps in the tests were closed.

## Found and changed

1. **Minor: the exact border of a page was not tested.** A page that told a caller to go on behind the very last place (500 places and nothing left) would have passed all tests. `page.test.ts`, "at the very border of a page", now has squares and searches of 499, 500, 501 and 1,000 places, with two areas that share all of them, and checks the size of each page.
2. **Minor: an error of the store in the middle of a page was not tested**, only a missing file. New case: the error passes through as it is, and the same cursor then goes on without a gap.
3. **Minor: two countries with a square of one name were not tested** (a tile on a border). Leaving the country out of the cursor's `square` passed all tests. New case, with NO and SE in one tile.
4. **Minor: the isolation test never had two tenants search for the same**, which is where an order remembered without the salt would show. `finder-catalogue.test.ts` now has that case: the same answers alone and together, an order of its own for each salt, and the cursor of one is `cursor_invalid` for the other.
5. **Minor: the isolation test took any `Error` as a refusal**, so a crash would have counted. It now asks for the codes `cursor_invalid` and `search_invalid`.

## Judged, not changed

- **The 16-character hash of the last id.** Two ids of one square (at most 5,000 places) with the same 64 bits: about 1 in 10^12 for a full square. If it happened, a page could begin too early and places could come again; the walk could even repeat itself. No tenant can choose ids, and the import refuses the same id twice in a square. Acceptable.
- **`next` may be set when the squares that are left hold nothing** (the builder's deviation 4). The brief wants bounded work per page, so this cannot be avoided; the doc comment says it ("nothing is left to look at").
- **Searches whose index files and parts alone are 8 or more** (many countries, or many US cities) get one square a page, and read those files again for each page, because 8 files stay in memory. The work of a page is still bounded, as the brief defines it. Worth a look in the timing of TLFCS17.
- **Excluded ids:** `page` has no such input, nor a limit of its own; the contract of design 9.2 has neither. Leaving out known businesses is the caller's work (TLFS).

## Checked

- **End of a page.** Besides the step's tests, a throwaway program walked 720 searches over 60 made-up catalogues of two countries on the same tiles: squares of 1 to 5,200 places, many of exactly 499, 500, 501, 1,000 or 1,001, 1 to 4 areas each. Every walk gave exactly the places of a plain loop, each once; no page had over 500 places or asked for over 8 files.
- **The tests themselves.** In a copy of the code, 21 single changes were made to `page.ts`. After the new cases, 19 are caught. The other two change no answer: the number in the cursor's `v`, and a sort of places that the file already has in order.
- **The cursor.** Only the exact text the reader would write for this search and salt is taken. A forged one with a right sum can name a release, a square and a hash: another release starts from the front, a square is only compared with those of the search, an unknown hash is refused. No file key is built from it. The salt is in it only through a 64-bit hash.
- **Errors.** The release is read once a call. Nothing in `page.ts` catches an error of the store, so none ends as a last page.
- **What is shared between tenants.** Only files of the catalogue; places are given as copies.
- No copied file, so no row in `THIRD_PARTY.md`. No frozen contract file changed.

## Commands

- `pnpm test packages/server/test/finder packages/server/test/isolation/finder-catalogue.test.ts`: 8 files, 237 tests passed. After that one more assertion went into the isolation test; that file was then run alone three times: 3 tests passed each time.
- `pnpm exec biome check --write` on the five files: no fixes applied.
- `node tools/verify.mjs --only typecheck`: ok, after the last edit. `--only check`: ok, before that last assertion.
- `node tools/verify.mjs --only lint`: **failed**, on the formatting of `tools/finder/test/release.test.ts` (line 345) alone. It is not a file of this step, so I left it. It must be formatted before the next full verify.
- The full `pnpm verify` was not run, as instructed. The two test files changed after the shared run.
