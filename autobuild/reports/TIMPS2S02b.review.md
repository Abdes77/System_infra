# Review of TIMPS2S02b · The mark of an undo's own write, and the index on the ledger

No changes needed.

## Seen, and left as it is

1. **Low: one condition is held by a test in one direction only.** `order by w.of_undo` in `importMarkOf`: turned round (`desc`), a test fails; taken out, all 22 tests stay green, because PostgreSQL answers the first half of the `union all` first. SQL does not promise that order, so the clause is right. No test can hold it without depending on the plan.
2. **Low: the rule is a little wider than one reading of the brief.** The brief says "the first version of the record that holds it, written by the project's owner". The code takes the first among the owner's own versions, which is what `versionOfCommand` answers and the brief names that function. The difference: a colleague used the id first, then the owner's first write with it is quiet. It is in `docs/DECISIONS.md` and a test holds it. The other reading would let a colleague make the undo's own write loud.
3. **Low: the owner can still make one write quiet**, by using the undo's id before the undo does. The builder names it in the report and in `docs/DECISIONS.md`; the history cannot tell the two apart. It silences only the owner's own write. **For S03:** the command log then answers the undo's write as one already made, so `writtenBy` may count a write of the owner as the undo's.
4. **Low: three comments still name `tsImport`** (`packages/db/src/contract.ts:2086`, `tools/search/backfill.ts:117`, `packages/server/test/search/search.test.ts:326`), though `loadSteps` now uses `register`. What they conclude, a copy of `packages/db` apart from the runner's, still holds. The builder says so too.

No frozen contract file was changed, by the step or by this review.

## Ran

- `timps2-gate.mjs beside` with the paths of "Done when", `packages/records/test/owner/callers.test.ts` and `packages/server/test/search/search.test.ts` (it runs a step file that `loadSteps` loaded): 232 passed, `beside: ok`.
- `timps2-gate.mjs green mark`: ok. `red case matrix`: 18 and 54 expected red, ok. `fences`: ok.
- The `run` command as the last command: "this tree passed a whole run already (TIMPS2S02b): not run again".

## Tried

Six changes to `mark.ts`, one at a time, against `mark.test.ts`, the file put back after:

| Change | Tests that failed |
| --- | --- |
| the history not asked for an undo's id | 6 |
| any version by the owner counts, not the first alone | 3 |
| the undo's row before the load's (`desc`) | 1 |
| no order | 0 (point 1) |
| the history asked for a load's id too | 2 |
| an undo's write counts at version 2 at most | 2 |

## Read only

- **The new join to `intake_projects`** cannot lose the mark of a load: there is no foreign key, but the sweep deletes a project only when its ledger is empty, and its runs before it. No statement in `packages/*/src` that I found changes `owner_user_id`.
- **Migration 4007**: the form of 3733, the columns of the brief, and the same index in `schema/tenant.ts` and the table test. `origin/main`, fetched today, has 4000 to 4006 and no 4007.
- **`packages/db/src/online.ts`**, outside "Owns": the installed tsx builds `tsImport` from the same `register` with a namespace of its own, so the change is one namespace for a call in place of one for each file. In the files the ten steps call directly I found no shared connection that one step closes and another needs. I did not run the ten steps in order; the builder reports having done so once.
- **`tools/test/count-baseline.json`**: I compared the old and new files by script. No file is gone and none has fewer tests or more skipped ones. 182 titles are gone, in the 8 files and with the numbers the builder names. I did not compare the bodies of those tests, nor check each renamed title against its new one.
