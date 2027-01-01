STATUS: DONE

# TLFCS04: the rule for one place, and the invented catalogue

Verify: exit 0
1730 s (`pnpm verify`, `.tmp/tlfc/verify-TLFCS04.log`, ends `VERIFY-END exit 0 in 1730 s`; `verify: ok in 1729.5 s`). This was the second run.

## Red run before it

The first full run failed (1676 s) in one file outside this step, `packages/server-admin/test/fleet/alert-rules.test.ts`:

- `credits_pending > raises a computed month not applied 6 days after its end, within the window only` (expected `credits_pending:2637-04`, got `[]`)
- `rulesPart > evaluates the rules through its deps and emails through alert.env` (the same key missing)

Run alone it passes (12 of 12). The test was not touched. The second full run, with no change to any file, was green. The other 62,454 tests of the first run passed.

## Built

- `tools/finder/place.mjs`: `toPlace(row, { countries, datasets })`.
- `tools/finder/invented/rows.mjs` (`inventedRows`), `catalogue.mjs` (`writeInventedCatalogue`), `README.md` (15 lines).
- `tools/finder/test/place.test.ts`, `invented.test.ts`.
- Five lines at the end of `## Final build, track TLFC` in `docs/DECISIONS.md`.

It started from another agent's draft. I read it against the brief and ran everything myself. Changes to the draft: two invented taxonomy values that the release does not have (`dentist`, `plumbing_service`, so those places fell into `other`) became `general_dentistry` and `plumbing`, with a test and a new row hash; the test now asserts the three bad-position rows; the README's import path was corrected.

## Done when

- One test per reason of dropping, with the edges: `pnpm test tools/finder` gives `Test Files 7 passed (7)`, `Tests 133 passed (133)`. `place.test.ts` covers country, closed (status missing is kept), confidence (0.6 kept, 0.5999 dropped), dataset (one bad among two), name, position, id, and the order of the reasons.
- No `@` in any string of any packed file, with rows whose name, website and street hold an e-mail address: `invented.test.ts`, "holds no @ in any string ...", passed in the same run.
- Same rows for the same seed (hash in the test), exactly 20,000 kept places, counts per reason equal to `expected` (country 200, closed 200, confidence 200, dataset 200, name 100, position 100): passed. The position rows include a latitude beyond 90, a longitude beyond 180 and a null coordinate.
- `writeInventedCatalogue` twice with 2,000 places gives identical files; with 20,000 the dense city is cut: passed. GB has 9 squares of zoom 8 and 4 of zoom 11.
- Time for 20,000 places, measured alone (`tsx` script calling `writeInventedCatalogue`, three times): 0.76 s, 0.78 s, 0.87 s. Limit 1.5 s.
- Three phases: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` each exit 0. `pnpm exec biome check --write` on the step's files: no fix needed.
- Full verify: above.

## Reused

`categoryOf`, `roundCoordinate`, `packCountry`, `datasets.json`. The random generator (mulberry32, a few lines) is repeated from `tools/finder/fixtures/sample.mjs`, which does not export it and loads DuckDB. No package added, no file copied. No outside search: this is product code (rule 14).

## Notes for later steps and the reviewer

- `tools/**/*.ts` and the packages' test folders are outside every `tsc` run, so the two new test files are checked by vitest only. The same holds for tests that import the `.mjs` files from `packages/<name>/test/`.
- The fiction telephone ranges (PTS, ARCEP, Ofcom, NANP) come from the builders' own knowledge and were not checked online (no access). Norway has no range used: the numbers are `+47 00 ...`.
- `inventedRows(...)` returns the generator with a property `expected` (Map of id to the answer of `toPlace`), filled as rows are read.
- `writeInventedCatalogue` is synchronous and first removes `<dir>/p/finder/places/2000-01-01.0`.
- Places without a region make a second city entry of the same name in the index.

Deviations:
- `toPlace` also drops as `position` a latitude beyond 90, a longitude beyond 180 and a null coordinate (asked by the orchestrator; decision line).
- A row with no `sources` (empty or null) is dropped as `dataset`, `(none)`. The brief's "any dataset named" would keep it; SPEC Q39.202 drops every row whose dataset is not on the list. `measure.mjs` keeps such a row.
- One further reason, `id`, asked last: a row without an id could not be packed.
- id, street, city, region and postal code are cut at 200 characters, a site at 500 (then host only), a phone over 30 digits is skipped.
- A website path that holds an e-mail address is reduced to `/`; a lone `@` in a text becomes a space.

Skipped: none. `docs/HUMAN_TODO.md` unchanged; no screen, so nothing for `UI_DEFERRED.md`.
