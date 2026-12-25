STATUS: DONE

Verify: exit 0
1487 seconds (`.tmp/tlfc/verify-TLFCS02.log`: `VERIFY-END exit 0 in 1487 s`), one run, every file final before it.
In it: `Test Files 1579 passed | 26 skipped`, `Tests 62287 passed | 48 skipped`.

## What was built

- `packages/server/src/finder/catalogue/categories.json`: 333 categories (limit 400), names in en, sv, fi, nb, fr.
- `packages/server/src/finder/catalogue/categories.ts`: `CATALOGUE_CATEGORIES` (frozen), `isCatalogueCategory`, `withChildren`, `categoryNames`.
- `tools/finder/categories.json` (768 taxonomy values to keys) and `tools/finder/categories.mjs` (`categoryOf`).
- Mapped: 95.1% of all places (32,398,394 of 34,053,021), 98.8% of the places that have a value (release 2026-12-16.0).

## Done when

`pnpm test tools/finder packages/server/test/finder`: `Test Files 4 passed (4)`, `Tests 37 passed (37)`.

1. **Shape of the list.** `categories.test.ts` (server): 1 to 400 entries, the agreed members, key pattern, five names present and trimmed and not empty, unique per language
   (without regard to case), parents exist, no circle, at most two levels above; the list is frozen.
2. **Targets of the mapping.** `tools/finder/test/categories.test.ts`: every target is a key, every mapped value is a member of a hierarchy of `measured/taxonomy.json`,
   and the only key that is neither a target nor a parent is `other`.
3. **`categoryOf`.** Tested for: value mapped, only an ancestor mapped, only `basic` mapped, nothing mapped, everything null or missing.
4. **`withChildren`.** Tested for a leaf, a parent over two levels, unknown keys, an empty list.
5. **Share.** The test prints `release 2026-12-16.0: 95.1% of all places (32,398,394 of 34,053,021) are mapped; 98.8% of the places that have a value`
   and checks that `docs/research/finder-places.md` under `## Mapped` holds both figures and `- Kind: release`.
6. **Phases and verify.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Full verify: exit 0 (above).

## Notes

- The names in Swedish, Finnish, Norwegian and French are my own; no native speaker and no second source has read them. The reviewer's reading of 40 entries is the first check.
- Where no narrow category is mapped, a place takes the one of the nearest mapped member of its hierarchy, down to the wide groups (`construction`, `business_services`, ...).
  A search for a group therefore finds these places and a search for one trade does not.
- `other` is the only key for places under `geographic_entities` and places without a value (docs/DECISIONS.md, TLFCS02).
- Rules 14 and 15: the values come from the repository's `measured/taxonomy.json` (TLFCS01); the JSON import follows `activity/text.ts`; `repoRoot` of `tools/checks/lib.mjs`.
  No package was searched or added and no file was copied: the list is this product's own.
- The check `no-eval` reads comments too: the words "import (" in a first header comment failed it; the comment is worded differently.

Deviations: none. `packages/server` exports no new entry point; the consumers named in the brief inside that package import the file directly, and
a consumer outside it (TLFS) adds its export when it needs one.

Skipped: none. No entry in `docs/HUMAN_TODO.md` is needed.
