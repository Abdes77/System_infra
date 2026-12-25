No changes needed.

# Review of TAS10S02b

I changed no code, test or document. The full `pnpm verify` was not run again, as the brief allows when nothing changed:
the builder's run stands (`Verify: exit 0 in 1902 s`, in `autobuild/reports/TAS10S02b.md`).

## What I ran

- `pnpm test packages/server/test/assistant/screens.test.ts`: 1 file, 162 tests passed.
- `pnpm test packages/server/test/ai`: 14 files, 359 tests passed.
- A throw-away random test (removed again): 40,000 random changes of the screens of `every-block.json` (ids of types,
  fields and views, system fields, wrong kinds, removed, doubled and unknown members), each for all six roles, 240,000
  comparisons. Every id the role may not see was replaced by `newId()`. Results:
  - the issues were deep-equal each time, never more than 20, and nothing threw;
  - an accepted screen never held a hidden id where a setting refers to something, and was accepted again when checked
    again. A hidden id can stand in a label or as the literal of a filter: that is the writer's own text.
  - A shorter run of 4,000 changes counted 1,323 accepted and 22,677 refused answers, so both sides were tried.
- Time of large filters (1,400 nested `not`, 100 conditions, 15,000 wrong arguments): each under 2 ms.

## What I read

- **Hidden equals unknown**: types, fields and views are looked up in one way whether hidden or invented. A filter's
  fields are judged before `filterIssue`, so a misused visible field cannot change the answer for a hidden one. Paths
  hold only catalogue names and positions.
- **Untrusted input**: the check works on its own JSON copy; `__proto__` and `constructor` as members, cycles, `BigInt`
  and very deep documents are refused.
- **The brief**: the eight rules, the five cross-checks (compared with the refinements in the block settings of
  `packages/blocks`), the made ids and the second size check. The deviations in the report are sound and recorded in
  `docs/DECISIONS.md`.
- **Tests**: expectations are written by hand, not computed by the code under test; none was weakened.
- No frozen contract file changed; no copied file, so no `THIRD_PARTY.md` row; no duplicate of an existing function.

## Known limits, not faults of this step

- Calendar source with a `date` start and a `dateTime` end (or the reverse): accepted, and the block then draws no end.
  The builder reports it too; it is not in the brief's list and shows nothing hidden.
- A visible computed field that is calculated on read is accepted in a sort, a grouping or a sum, though the record store
  refuses it there as `unknown_field`. The brief asks only for the flags of `FIELD_TYPES` in those places. The dry run of
  TAS10S04 asks the real store, so its `query_refused` should cover it; a case for it in that step's tests would be useful.
  I read this from `withReadiness` in `packages/records/src/store/computed.ts` and did not run it.
