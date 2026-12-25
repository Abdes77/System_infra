STATUS: DONE

# TIMPFBclose: the rare failure of `cuts.test.ts`, check (e)

The test compared the rows in the order PostgreSQL returned them, and that order can change while the rows stay the same. The query now has `order by id`. No product fault: no product code is changed.

## Proof of the cause

Done in a scratch copy of the test, test "cut dropKept: ten files, of every status" only, each time with a change between the two reads that check (e) compares. The scratch copy is removed.

| Between the two reads | Query without an order | Query with `order by id` |
|---|---|---|
| nothing | exit 0, 85 comparisons, order the same | not run in the copy (see the full runs) |
| `analyze tenant.file_objects` | exit 1, `(e) dropKept again changed something`; the plan went from `file_objects_sweep_idx` to `file_objects_pkey` | exit 0, 85 comparisons, but the plan did not switch in this run, so it proves little |
| an update that sets `name = name` on one row (new physical place, same content) | exit 1, `thrown after remove #2: (e) dropKept again changed something`, 1 of 85 comparisons | exit 0, 85 comparisons |
| the second read forced to a sequential scan | exit 1, `(e) dropKept again changed something` | exit 0, 85 comparisons, all with the scans different (`file_objects_sweep_idx`, then a sequential scan) |

In every failing comparison the rows were equal when compared by id; only their order differed.

How it can happen by itself: the planner chooses by statistics, and autovacuum renews them while tests run (`pg_stat_user_tables` showed an automatic analyze of `file_objects` during these runs). With nothing forced, the reads of one run used two different plans (64 and 21 of the 85). The original failure itself did not come back by itself, so that an automatic analyze was its trigger is the likely explanation, not an observed one.

`dropKept` called again writes nothing:
- Read in `keep.ts`: its only update asks for `deleted_at is null`. The first call set `deleted_at` on every row it may change, so the second finds none, `change` throws `NothingChanged`, and the transaction rolls back with its audit row and event. What follows is a read and removals of objects that are gone.
- Measured: `ctid` and `xmin` of all ten rows were the same before and after the second call in every comparison logged, "stopped before remove #7" included (the run with nothing in between covers every cut place).

## The change

- `packages/server/test/kept-files/cuts.test.ts`, `rowsOf`: `order by id`, and one comment line. No assertion, limit or retry changed.
- `docs/DECISIONS.md`: one line at the end.
- The same comparison elsewhere in the track: none found. `keep.test.ts`, `attach.test.ts` and `isolation/kept-files.test.ts` read file rows one id at a time; `storage.test.ts` compares no rows; the audit and outbox lists are ordered by time and id; `fingerprint` sorts its rows.

## The test still catches a fault

Two faults planted in `dropKept`, one at a time, each on the repaired test:
- the update without `deleted_at is null` (a second call sets `deleted_at` again): exit 1, `(e) dropKept again changed something`;
- an extra write of `scan_detail` on one dropped row, with an action check (e) does not count, so only the rows can show it: exit 1, `(e) dropKept again changed something`.

`keep.ts` is put back; `git status` does not list it.

## Commands

- `pnpm test packages/server/test/kept-files`, three times, one after another: exit 0 each, `Test Files  5 passed (5)`, `Tests  251 passed (251)`.
- `node tools/verify.mjs --only typecheck`: exit 0, `verify: ok in 61.6 s`.
- `node tools/verify.mjs --only lint`: exit 0, `verify: ok in 6.4 s` (93 warnings and 38 infos in the repository, none an error).
- `pnpm verify` in full was not run, as the task says.

Deviations: none. `packages/server/test/isolation/kept-files.test.ts` was read, not run, as it is unchanged.

Skipped: none.

Rule 14: nothing searched; the step has no generic part.
