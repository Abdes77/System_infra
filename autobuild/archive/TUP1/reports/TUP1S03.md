STATUS: DONE

`applyPersonalOps`, `reconcileLayout` and `placesBehindLater` stand in `packages/config/src/personal/ops.ts`, `mustStay` in `stay.ts`; all are exported from `@erp/config`. Nothing calls them yet (TUP1S04 to TUP1S06 do).

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/config/test/personal-ops.test.ts 'ops=12' 'repeat=5' 'issues=8' 'stay=14' 'cut=6'`: `tup1 cases: 48 cases of packages/config/test/personal-ops.test.ts passed; ops=12, repeat=5, issues=8, stay=14, cut=6` (the other three are `ops 13`, `stay 15`, `cut 7`)
- `pnpm test packages/config/test/personal-apply.test.ts`, run in one command with the ids, limits and lists tests of the personal layer (config and blocks): `Test Files 5 passed (5)`, `Tests 62 passed (62)`
- `node tools/verify.mjs --only typecheck`: `verify: pnpm typecheck ok in 87.4 s`
- `node tools/verify.mjs --only lint`: `verify: pnpm lint ok in 23.6 s`
- `node tools/verify.mjs --only check`: `verify: pnpm check ok in 138.2 s`
- `node autobuild/steps/tup1-checks.mjs surface TUP1S03`: `tup1 surface: 9 path(s) changed by TUP1S03, none it must not touch; no test loosened, no new environment read` (run before this report was written)
- `Rule 14:` and `Interfaces kept:` are below.
- `pnpm verify` was not run, as the brief says.

Rule 14: nothing generic is implemented, so no package was searched for. Reused: `placesOf`, `blocksIn`, `listIn`, `itemsOf` (places.ts), `laidOut` and `around` (apply.ts), `nodesOf`, `PERSONAL_LIMITS`, and `normalizeValue` of `@erp/records/model` to judge a literal. The rule on the least number was taken out of `shownOf` into `hiddenOf` and `lastingOf`, so drawing, changing and cutting share it.

Interfaces kept: `applyPersonalOps`, `reconcileLayout`, `placesBehindLater` and `mustStay` have the names and types of the brief. Added to the exports: `PERSONAL_ORDER_IDS` (500), which the input schema of TUP1S06 can use.

## Worth a look in the review

Each has its `- TUP1S03:` line in `docs/DECISIONS.md`.

- **A kept menu group** without a page vanishes with the last thing drawn in it, so it could be hidden in several steps. `keptGroups` (stay.ts) refuses the last step at any depth, and the cut opens such a group again. The brief does not name this case. It is not part of the set `mustStay` gives, so the `keep` of the answer (TUP1S05) does not show it, as with the last column.
- **Own fields in a section that is not the last**: moving the field in front of one could push it into the last section. `anchored` (ops.ts) keeps it in its section. When every field of the section was placed behind its own ones, the answer is `not_here`.
- `hidden` is written sorted. In the order of the operations, a request that shows and hides several ids gave two different layouts when sent twice.
- An open point, left as the spec reads: ids that are gone count towards the 500 of an `order`.
- `place.max` is checked as the brief says, but no test can tell it is there: for columns it equals `groupMax`, and a detail with 1,200 fields already passes the 500 ids.

## Generated runs

A generator written for this step and removed again (TUP1S04 owns the lasting one) ran requests over sections, columns, tabs, forms, menus, kept ids and ids that are gone. It checked: the same request twice is equal or an issue; the last `place` stands directly behind its `after`; cutting twice is once; a layout and its cut draw the same when nothing is kept; everything kept in a menu is drawn after the cut; a menu `must_stay` is never needless. The final code passed all of it. The largest runs were two of 900,000 generated lists of `place`; an earlier run of that size with another rule had about 230,000 that were allowed and went through. Three simpler rules for own fields failed there and were replaced.

## Faults planted by the builder

Each alone, with the test file run and the code restored (checksums compared).

| Fault | Cases that went red |
| --- | --- |
| the tab above a kept block not kept | stay 4 |
| the blocks above; the groups above not kept | stay 3, 4; stay 2 |
| `unknown_id` answered as `not_here`: id; container | issues 1, 8; issues 1, ops 13 |
| the check of the last column left out | stay 13, 14, issues 8, repeat 5 |
| a variable counts as a default; an edit fills in defaults | stay 11; stay 7 |
| a company with a literal can go | stay 6 |
| amounts and lists as literals; dates and ids not to the letter; spaces; years before 100 | stay 8, 9; stay 10; stay 10; stay 10 |
| `placesBehindLater` blind to the container | repeat 2 |
| a cut at every change; never a cut | cut 1, 2, ops 1, 2; cut 2 |
| `place` forgets hidden ids; ids that are gone | ops 6, cut 1, 7; cut 1 |
| own fields in front written behind the section before | ops 9 |
| own fields not held in their section; held without what was placed behind; by a placed one | ops 8, repeat 4; ops 8, repeat 4; ops 8 |
| behind one of another section; behind itself | issues 4; issues 5 |
| `groupMax`; a hidden own one not counted; 501 ids in `order`; in `hidden`; characters for bytes | issues 7 (each) |
| `hide` of a kept thing; a kept mark not ignored | stay 1 to 11; stay 13 |
| a kept group emptied; `show` not counted; an opened mark not freed | stay 15 (each) |
| an entry that says nothing stays; `hidden` not sorted | ops 2, repeat 5; repeat 5 |
| the cut leaves a kept mark; the last one's; a group's; ids of others | cut 4; cut 4, 5; cut 7, stay 15; cut 3, 5 |
| a field kept by its id alone | cut 4, stay 4 and others |
| a closed list unknown; own ids unknown; the root unknown | issues 3; issues 3 to 7; issues 2 |
| `place.max` left out | none, see above |

Not planted: an issue in the second operation after the first was kept (the inputs are frozen, and `issues 8` compares the layout).

Deviations: none from the interfaces. Beyond the brief: the kept menu group (`stay 15`), and three more cases in the test file.

Skipped: none.
