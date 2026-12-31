APPROVED AFTER REPAIR. Independent reading of `claude/chain-f-archive-keep` (origin/main...ffe93fc02e). A month could be lost in the folder store (outside production only), and by a worker of the code of main during a release; both are repaired as far as this code can do it. No order of workers of the new code alone lost a month in S3, before or after the repairs. The repairs are in the working tree, not committed.

## Found and repaired (each with a test that was red first)

1. **Loss, folder store.** Two workers of one copy share `<key>.pending`. One that woke late started or cut it again: the other's file got a hole of zeros, with its registered size, passed both looks and the month was dropped. Or a late finish moved the start of a file over the finished one, also after the drop. `promotePending` now puts a copy in place that was unpacked and has every byte, else `resume_failed`. S3 was right already (hash of the pending object, tags of the parts). Tests: "does not leave a hole ...", "does not put the start of a file over the finished one".
2. **Loss, release.** A run begun by the code of main, whose first holder stood still before its removal and whose second holder had done that removal, was finished under the old name; the first then removed the only copy. Such a run (its cursor has no number) is now begun again as a new copy under names no copy had. A run under way always keeps its number, the first copy too.
3. **No way on.** With another start of the file under `.pending` the run stayed `running` with `resume_failed` for ever, and `--retry-archive` takes only `failed`; the same when S3 refuses the finish each time. The file is now written again from its first row.
4. **Wrong list.** A worker that woke right before it registered its file brought back the row of a file a later copy had removed: the staff list and its link named a file that is gone, and before the drop the run was refused for nothing. The row is now written only while the writer's lease holds the run, in the same statement.
5. **Number lost.** Code of main keeps no number, so a later retry could give one a second time. The number is now also over every one registered for the month and the tenants of the run.
6. **Years.** A file removed because its years were over counted as "nothing to look for", also when staff had given the workspace more years since; the month was dropped with no file. It is now refused and copied again.

## Tried, and held

- A random scheduler (thrown away) stopped up to nine workers and more before every call to the store and the databases, for longer than their lease, at a first copy, a retry and a retry of a retry, then dropped the month after the real look and woke everybody. Before the repairs, new code alone: S3 1,300 orders, no loss, wrong rows (4) and stuck runs (3); folder 1,300 orders, months lost (1). After: S3 2,100 and folder 2,100 orders, nothing at all, not one double row. The code of main mixed in, after: 1,650 orders, no month lost.
- A late worker of an older copy never names a file of a later one; the removals reach only lower numbers.
- Between the look and the drop: a second `db:parts` or a retry (lease, state), the deletion of a workspace (counts differ, the run waits), the expiry (only files whose years are over).
- A tenant with rows that `expected` lacks, or the other way: the drop counts per tenant and refuses. No row in the registry, one with another count, one whose file is gone: refused.
- Store: missing bucket, missing folder and 403 are errors, not "missing" (read, and the branch's tests); a wrong but reachable store gives "missing", so `failed`, and a retry copies again. The look loads under `tsx`, as `pnpm db:parts` runs it, and answers for a folder.
- `db:parts` makes its other parts in every refusal. Nothing new runs when an app or a job starts; `@erp/db` exports types only.

## The two changed assertions

- `archive.test.ts`: right, and stricter: the earlier file must stand whole, where it had to be gone.
- `archive.slow.test.ts`: right: same rows under the second name, the first gone, one row. Its case stops today before these lines (`too_recent` of another month, as on main); with that one line loosened in a copy, since removed, all five cases passed.

Changed by this reading: the branch's own case "is finished under the old name when its removal was done" asked for what finding 2 shows to be unsafe; it now asks for the new name and wakes the first holder. `store.test.ts` passes two more arguments. `docs/DECISIONS.md` has the reasons.

## Commands

- `pnpm vitest run packages/server-admin/test/lifecycle packages/db/test/lifecycle`: 33 files, 495 passed.
- `pnpm vitest run packages/server-admin/test/export-delete` with the three files of this change: 9 files, 90 passed.
- `ERP_SLOW_TESTS=1 ... archive.slow.test.ts`: 4 passed, 1 failed (`too_recent`, red on main too).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.

## Not verified

A real S3 bucket; files over 5 MiB with several workers (read only); `pnpm rehearse:archive`; `stack.slow.test.ts`; full `pnpm verify`.
