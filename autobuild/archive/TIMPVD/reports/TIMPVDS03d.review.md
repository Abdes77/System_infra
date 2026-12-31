# TIMPVDS03d: review

Five problems found and fixed, two of them serious. No frozen contract file and no path under "Do not change" was touched.

## Found

1. **Serious, fixed.** A board of about 500 items was refused with `board_too_long` when one item near its start had many subitems and the vendor
   cuts its lists. The pages of ids were added to the calls of the parents' cursor, and `callsOf` multiplied that average by all parents still to
   come: one item with 1,200 subitems cut at 25 looked like about 4,800 calls. They are now counted beside (`beside` in the cursor and in `Answer`): as calls
   made, not as a measure of the calls to come. A repair of `monday-long.ts` (03c); board reads give no `beside` and behave as before.
   Tests: `does not take a board for too long because one item near its start has many`; new lines in the `on a later page too` test of `monday-long.test.ts`.
2. **Serious, fixed.** An object whose parent board has over 250,000 items was refused at once. The brief and report of 03c say that this limit
   is of rows and does not apply to a count of parents; the step used the default limits. Test: `takes the number of parents for no number of rows`.
3. **Medium, fixed.** The page of parents did not look at `hierarchy_type`, which 03b's guard does, so a parent that became a multi-level board was
   read to a plain `done`. It is `not_found` now, not `cursor_expired` as in 03b, since beginning anew would never end (docs/DECISIONS.md).
   Test: `finds no subitems under a board that has become a multi-level one`.
4. **Medium, fixed.** The sentence of `rows_moved` was untrue for subitems: it counts parents, and in a trial "at most 1 items may be missing"
   stood for 7 lost subitems. Changed in en and ar-XB, and NOTICES.md says it for `rows_moved` and `rows_not_compared`.
5. **Minor, fixed.** The limit "over 3,000 subitems" is over 2,000 where the vendor left them out of its list. The head of `monday-subitems.ts` and
   NOTICES.md say so.

**Missing tests, added** (the code was right, but a planted fault stayed green): the cap by the budget and the wait after a page of parents; the wait after a page of
ids; a cursor with waiting ids under another subitem object; the vendor's cursor given twice; a cursor whose hour is over; another vendor type of a column on a page of ids.

## Run

- Before any change, the seven `monday*` test files: 572 of 572.
- After the last change, every check of the step in `autobuild/plan.json`, each exit 0: `sources` and `connectors` 1970 of 1970, both `tsc` lines, the
  figures of the kit at target (missing 0, repeated 0, found 0), notices and catalogs, files outside the track, typecheck with lint, `check`.
- No full `pnpm verify`: the brief leaves it to the run of TIMPVDS04.

## Planted

18 faults in `monday-subitems.ts`, one at a time, the file restored after each. 11 were red at once: the ids the vendor cut off dropped (the one
the brief names, 12 tests red); `ids: null` taken for none; the default limits; pages of ids counted as pages of parents; an item moved to another board
kept; an item nobody asked for taken; the group not compared; a dropped first page handed on; over 1,000 with several parents; the parent of a row unchecked; the
end while ids wait. 7 stayed green and are red with the tests above: types on pages of ids, cap, both waits, another object's cursor, a dead cursor, the same cursor again.

## Tried with a throwaway test, deleted

- 150 random reads: up to 250 more parents, lists cut at 1 to 30, items with up to 900 subitems, field limits, `too_large` on both kinds of
  pages, four prices of a row, half with cursors that follow rows, some with a stop after each page. Each that ended was `done` without a notice, with
  every id once. Three were not judged: the kit allows 80 runs, and at one id a page they need more.
- 10,512 parents in two groups with cut lists, the cursor of each group dying once: every id came.

## Read

The brief, the diff, `monday-subitems.ts`, `monday-long.ts` and the connector's operations whole, `monday.ts` but for its head, parts of the runner, the kit
and the fake, and the vendor facts on subitems. `readSubitems` is called by `monday.ts` alone. Nothing of the vendor's is
written to a log; what goes back to the vendor is checked by the connector once more.

## Left as they are

- The runner never raises a size it halved. One item with over 1,000 subitems makes the rest of its object one parent a page, so a board read as one
  with over about 1,500 items is then refused with `board_too_long`. The brief asks for it, and NOTICES.md names the smaller size.
- `too_large` at one id is asked for again by the runner, once for each size it halves; the brief wants that code there.
- After a group begins anew, `subitems_not_compared` and `subitems_not_given` can count the same parents or ids twice.
