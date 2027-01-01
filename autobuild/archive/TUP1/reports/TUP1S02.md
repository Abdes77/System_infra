STATUS: DONE

`applyPersonalNav` and `applyPersonalPage` stand in `packages/config/src/personal/apply.ts` and are exported from `@erp/config`, with the types of `layout.ts`. `places.ts` reads the containers of a menu and a page.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/config/test/personal-apply.test.ts 'nav=8' 'page=8' 'own=9' 'sections=8' 'hostile=6'`: `tup1 cases: 41 cases of packages/config/test/personal-apply.test.ts passed; nav=8, page=8, own=9, sections=8, hostile=6` (the other two are `places 1` and `places 2`)
- `node tools/verify.mjs --only typecheck`: `verify: pnpm typecheck ok in 78.0 s`
- `node tools/verify.mjs --only lint`: `verify: pnpm lint ok in 23.9 s`
- `node tools/verify.mjs --only check`: `verify: pnpm check ok in 134.5 s`
- `node autobuild/steps/tup1-checks.mjs surface TUP1S02`: `tup1 surface: 8 path(s) changed by TUP1S02, none it must not touch; no test loosened, no new environment read` (run before this report was written)
- `Rule 14:` and `Interfaces kept:` are below.
- `pnpm verify` was not run, as the brief says.

Rule 14: nothing generic is implemented, so no package was searched for. Reused from the repository: `PERSONAL_LISTS` (`read`, `put`, the limits), `nodesOf` (walked backwards, so inner blocks come before outer ones), the types of `contract.ts`, and `deepFreeze` of `packages/config/test/gen.ts`.

Interfaces kept: `PersonalOrder`, `PersonalLayout`, `PersonalBase`, `PersonalOp`, `applyPersonalNav` and `applyPersonalPage` as the brief has them, names and types. Nothing differs.

## For TUP1S03

- `placesOf(base, own)` in `places.ts` gives a map from container key to `Place` (`kind`, `groups`, `groupOf`, `own`, the limits, `unsure` for tabs with a feature). `src` does not call it yet. `apply.ts` uses the per-block readers it is made of (`itemsPlace`, `blocksIn`, `listIn`), so there is one reading.
- `laidOut(place, entry)` in `apply.ts` gives the whole order with the hidden ids at their places. `shownOf` gives what is drawn, including which one stays.

## What the brief left open

Each has its `- TUP1S02:` line in `docs/DECISIONS.md`.

- An own field with no app field before it is the very first of the last section, also before a new field of the admin. Rule 2 and the sentence on own fields both claim that place.
- `max` and `groupMax` are judged by what is drawn, so a hidden column makes room for an own one.
- Moving the app field in front of an own field can carry the own field into the last section. This follows from Q47.111 and matters for `place` in TUP1S03.
- The form of an own id is not checked here. An own id that is no valid field name would make a block fail its schema; `own` is trusted to come from the server's loader. A layout alone cannot bring in an id.
- An own page is an item without a `pageId`, which the menu does not draw until TUP3.

Work: one pass over the tree, and each entry of the layout is read for its own container only. Unplaced own fields are gone through once for each `detail` of their record type, which `PERSONAL_LIMITS.fieldsPerType` (30) bounds.

## Faults planted by the builder

Each was planted alone, the test file was run, and the code was restored (checksums compared).

| Fault | Cases that went red |
| --- | --- |
| a new id put at the end | nav 4 to 7, page 7, own 6, sections 2, 5, hostile 1, 3, 5 |
| rule 2 laid over all sections at once | sections 2 |
| an unplaced own field added to `columns` | own 4, 9 |
| the record type of an own field not compared | own 5, places 2 |
| the last tab, column or field left out | sections 4, hostile 4, 5 |
| a copy for an empty layout: menu, page | nav 1; page 1 |
| the layout read without `Object.hasOwn` | hostile 3 |
| `PERSONAL_LISTS` read without `Object.hasOwn` | hostile 3 |
| a tab's feature ignored | hostile 5, places 2 |
| an emptied group kept | nav 7, hostile 6 |
| an emptied group with a page left out | nav 8 |
| no limit for the block (`max`) | own 8 |
| no limit for a section (`groupMax`) | own 8 |
| the limit cuts the role's own list too | page 6, own 8 |
| a leading own field in the first section | sections 6 |
| a leading own field behind the new ones | sections 6 |
| an id twice | own 3, hostile 1 |
| slots rebuilt by assignment | hostile 3 |
| always a new array of members | nav 1, page 1, page 8 and ten others |
| settings always written | page 1, own 5, 7, 9, hostile 2 |

Three stayed green at first. For the missing `Object.hasOwn` on the layout and the missing `max`, cases were added to hostile 3 and own 8. The first form of "rule 2 over all sections" gave the same result as the right code; planted with the user's raw order it goes red.

Not run here: the results were not put through the real block schemas, because `packages/blocks` is outside this step. TUP1S01's `registry 3` does that for `put`, and KUP1 (TUP1S04) for whole results.

Deviations: none.

Skipped: none.
