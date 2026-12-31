# Review of TIMPVNS06b

One problem found and fixed. The rest of the module matches the brief.

## Found and changed

1. **Low, a list that is short without a word.** In the search for tables, a result that is no object was skipped with no notice; the search for pages and the list of people count such a result. The connector refuses the whole page today, so this cannot happen yet, but the builder's report asks TIMPVNS07 to change exactly that (`rowsOf`). It now counts `table_not_readable`, in the first pass only, like an odd id. Test: `objects`, "counts a result that is no object, should the connector hand one on".

Files changed: `packages/server/src/intake/sources/notion-lists.ts`, `packages/server/test/intake/sources/notion-lists.test.ts`. No frozen contract file and no protected path was changed, by the step or by this review.

## Checked, no fault found

- The module read line by line against the brief: phases, passes, page counts, sizes, `tries`, the four calls, ids kept together, labels after the cut, the cursors, codes 400 and 409, the empty 204, `fields` by property id, rollups, people, account.
- Column names split over pages of `fields`: `joinFields` makes them unique over all pages.
- The longest cursor: 2,800 ids are 61,600 characters, under 65,536.
- The changes to the fake: off or unused by default, none kinder than before. That a table in the trash still answers at its own address is an assumption, and the builder says so.
- Generated workspaces beyond those of the step, in a temporary copy, since removed: 3 mixes of 1,500 seeds each, half of the tables not named by search (changes inside a question, lost answers, positions, short pages, the vendor out for 20 % and 50 % of the calls). All passed.
- 13 single breaks made in the module, one at a time: the tests noticed each. The module was put back afterwards.

## Known limits, left as they are

- A person can come twice when the vendor's list of people moves while it is paged: the cursor keeps no ids of people, and the brief gives no rule for it. TIMPVW should match people by id.
- A search the vendor marks as cut (`request_status` `incomplete`) ends the list with `bad_answer`, as the brief of TIMPVNS03 decided for the connector.

## Commands, after the last change

- The six check commands of the step in `autobuild/plan.json`, as written: each exit 0 (383 of 383 tests; type check; files outside the track; typecheck and lint; check). The slowest `it` of notion-lists.test.ts took 328 ms.
- `biome check` on the two files: no fixes needed.
- No full `pnpm verify`: the brief leaves it to TIMPVNS07.
- Rule 14: nothing copied, no new dependency.
