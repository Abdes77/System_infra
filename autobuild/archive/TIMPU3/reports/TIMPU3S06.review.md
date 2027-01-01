# TIMPU3S06: review

Verdict: two faults in the step's own repairs, both medium, both repaired with tests. The review was cut short by a usage limit; what was not looked at stands below.

## Found and repaired

1. MEDIUM, attack 8, `withDoubt` in packages/server/src/intake/documents/join.ts. Where two bands read one place differently, some differences were still dropped without a mark. Seen with `joinPictures`, the value that stayed first:
   - a sign: `12.50` for `-12.50`, and the other way round; a group of thousands: `234` for `1 234`
   - a value that stays and says less than the dropped one: `vegan` for `not vegan`. The code took either of the two as cut by the edge, but the row that stays is the one farther from the edge
   - a column of the same table that only the dropped reading filled, when its value was equal to, or a part of, any other value of the row: quantity `1` beside price `1`, allergen `nuts` beside `Nuts bar`, or `5` read under another column
   - Repair: only the dropped value may be the shorter one (`covers`); sign, bracket and thousands belong to the number (`NUMBER`); within one table each column that is missing makes the row `unsure`. For rows of two different tables the value is still looked for in all columns.
   - Tests: "attack 8: a sign, a group of thousands or a word that only one reading has is no cut", "attack 8: a column that only the dropped reading filled is told, also when its value stands elsewhere".
   - Cost: more rows are marked `unsure` than before. How many on real documents is not known; no live model was asked.
2. MEDIUM, needs a damaged state, attack 7, `repair` in packages/server/src/intake/documents/picture-loop.ts. With `openPictures` missing, no list, or with an entry without a piece, while `pictures` was intact, the open band was forgotten: the reading ended `done`, `unread` was empty, and 13 of 30 rows were missing. The existing test passed because it damaged both fields together.
   - Repair: each planned page is then cut anew, and only what is neither read nor given up is asked (`cutAnew`). It costs a drawing for each such page, and no turn is paid twice.
   - Test: "attack 7: with a damaged list of open pieces the piece it lost is asked, not taken for read".
   - This replaces the line under "Left open" of the builder's report about an entry that is `null` or has no page.

Two lines were added at the end of docs/DECISIONS.md.

## Attacks that are not in the builder's report

- `withDoubt` with signs, thousands, shorter values and moved columns: finding 1.
- `repair` with a damaged list beside intact pages: finding 2.
- `repair` over 120 made-up states: bands halved at random to several depths, some answered, some left open, then one open piece damaged. After the repairs all 120 ended `done` with the 30 dishes once each and no row id twice.
- `isAsDrawn`: the bytes of all pictures at hand changed while their pages were counted for the day. No turn left in that run; it ended `more`, and the pages were counted once. The run after it does not count as evidence: the made-up model did not know the changed pictures.

The last two were run in a temporary test file, which was removed.

## Left open

- An empty `openPictures` with a piece lost cannot be told from one with nothing left: that reading still ends `done` with the rows missing. A state changed by hand only.
- When a page is cut anew and both halves of a band are still open, the whole band is asked again, though it failed before. That can cost a further turn; rows stay right.
- `isAsDrawn` compares right before the turn, and the adapter is then given the same bytes object, not a copy. A source that writes into it after that moment, for instance a drawing that ran out of time and goes on, is not noticed by this check. By reading only, not tried. TIMPUR's source must keep to "never write into them again".

## Not looked at

- packages/server/src/intake/documents/estimate.ts, bundle.ts, picture-pages.ts and picture-request.ts; the first 380 lines of extract.ts and those from 900 on, but for `filesOf`.
- packages/server/src/adapters/model.ts, and of model-files.ts all but the changed lines. So attacks 1 and 3 were reviewed in the diff only, and model-unchanged.test.ts was not run against the old code again; it passes on the new one.
- The builder's claims about breaking 25 protections, memory after a run, and the time of `cleanMessage`: not repeated.
- Tests of attacks 1 to 6 were not read one by one. Those of 7 and 8 were read in part.

## Checks

All 13 checks of the step were run once after the last change to source and tests: exit 0 each. Tests of the reading and the adapter: 883 passed. Other evaluation tests: 644 passed. KPI gate, types, typecheck, lint and check: exit 0. The full `pnpm verify` was not run, as the brief says; the builder's `Verify: exit 0` is from before these two repairs.

No frozen contract file was changed by the step or by this review, and no path under `protect`. No file was copied from elsewhere.

Tests corrected: none (three tests added, no existing line changed)

## Second reading, 31 December 2026

An agent that did not see the work (Opus, high) read the two repairs and the files listed under "Not looked at". Verdict: `withDoubt` and `repair` were both not sufficient; eleven findings, none high, seven of them medium or low to medium. They are repaired by TIMPU3S06B, whose brief lists them.
