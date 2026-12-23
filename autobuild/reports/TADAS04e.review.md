# Review of TADAS04e

Changed after the full run: `packages/server/src/advertising/planner/words/place-names.json`, `packages/server/test/advertising/planner/place-names.test.ts`

`docs/DECISIONS.md` got two lines at its end.

## Found and fixed

1. **Medium: four forms gave a larger place than the one named**, against "it never makes a place another one". Taken out of `place-names.json`; such a region now gives none:
   - ES region "Valencia": also one of three provinces of the Valencian Community. The builder's report says a province as the region gives none; this one did not. The city Valencia stays.
   - CA region "Newfoundland" and "Terranova": the island, without Labrador.
   - ES region "Rioja": a wine area across three communities.
   A test covers all four.
2. **Small: two US cities whose Spanish name differs were missing**, so the Spanish name would have gone into the plan as an English one: "Cabo Cañaveral" (Cape Canaveral) and "Cayo Largo" (Key Largo). Added, with a test.
3. **Small: large cities were missing from the lists of Mexico and Spain.** Added, each with no other form: Ciudad Benito Juárez, García, Ojo de Agua, Villa Nicolás Romero and Xico (MX), Roquetas de Mar (ES). This is from my own knowledge, as the brief asks, not from a published ranking.
4. **Small: a line of `docs/DECISIONS.md` was wrong.** It says "San Luis", "San Pablo" and "San Agustín" in the US give none. By rule 3 they give the name as it stands. The code is right; a new line corrects the text, and a test covers "San Luis" and "San Pablo".

## Checked, no change

- `place-names.ts` against the five rules and every row of the table: a form of two names gives none, one unknown member drops the whole place, a null stays null, the postal code is not touched, `comparable` is reused.
- Every pair of the table, read one by one. No Spanish form left in the US list is, to my knowledge, the English name of another US place. "Valencia", "Guadalupe" and "Córdoba" stand unchanged as US cities, now with a test.
- ES regions "Madrid" and "Murcia" stay: each community has one province, so both names mean the same area.
- No copied file, no secret, nothing outside the step.

## Left as it is, for the planner

- Rule 3 lets a Spanish city name of the US through when it holds none of the listed words and is not in the table ("San Agustín" for St. Augustine). The plan then holds the Spanish name. The rule is settled, so it was not changed.

## Commands, after the changes

- `node autobuild/steps/tada-checks.mjs free`: ok. `scope`: ok. `report TADAS04e 'Rule 14:' 'Provides:' 'Size:'`: ok.
- `node autobuild/steps/tada-checks.mjs tests packages/server/test/advertising/planner/place-names.test.ts packages/server/test/advertising/planner/imports.test.ts`: 2 files, 83 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- Not run: the full `pnpm verify`, which `autobuild/steps/TADA-contract.md` section 1 forbids a reviewer; the next step's full run covers the two files. `tada-checks.mjs verified TADAS04e` reads this report, so it could not run before it.
