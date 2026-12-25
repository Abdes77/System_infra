# TIMPL1: hand-over

Track TIMPL1 (chain D): the shelf of learned import profiles. Branch `claude/final-build-timpl1`, pull request 189. Written 25 December 2026, 02:00 UTC.

## Where it stands

- All 7 steps and the repairs step TIMPL1R1 are built, reviewed and archived: `autobuild/archive/TIMPL1/`. No agent is issued and no plan is open.
- Main b069e2035, 3ba862cac, fccd63fb6 and f4948a84c are merged. Main had moved `deleteTenant` to the lifecycle runner and then made the row of the workspace the first lock of every staff transaction, so the shelf's part of a deletion moved with it and the locks were turned round (row, then shelf) in `packages/server-admin/src/lifecycle/delete.ts` and in migration `4033`. Why: the TIMPL1 lines "merge of main" in `docs/DECISIONS.md`.
- A merge of a later main can break this order without a conflict. After each one read `deleteTenant` once more: `lockTenant` at the start, `leaveShelf` right before `delete from platform.tenants`.
- A local database that ran an older text of `4033` is refused by the migrator: drop the local `erp_*` test databases and run `pnpm db:setup` and `pnpm db:migrate`.

## Checked

- On 580c0568b (main b069e2035, the old order of the locks): `pnpm verify` exit 0 in 3,290 s, 97,069 passed, 63 skipped, 0 failed.
- The lock cases on a plain merge of 3ba862cac: red (8 of 18), with "deadlock detected". On the turned order: green.
- Planted faults on the turned order, each red: in the deletion the shelf's part removed, moved after the row, the shelf before the row, no shelf lock, no row lock, no limit, the limit not put back; in the withdrawal the shelf before the row, and no shelf lock.
- On 748f300e4 (main fccd63fb6): `pnpm verify` exit 0 in 3,064 s, 110,788 passed, 63 skipped; K1 `--gate` 0 leaks in 3,884 cases. The independent review ended with "may go"; its 20 runs of the lock cases were green and its 4 faults red. Its small repairs are in 0e0c77ed4 (one test case, comments, documents).
- On 6dcf0ee1e (the merge of main f4948a84c): typecheck, lint, check and both `--reviewed` checks ok; K1 `--gate` 0 leaks in 3,884 cases; 4,343 focused tests passed and 2 failed (TIMPL1-F3: no parallel worker free, alone 3 of 3 green); all of `packages/records/test` once more: 3,966 passed. No full verify of this merge here: GitHub's `verify` job is that run.

## What comes next

1. Pull request 208 lands first (board order 704). Then merge that main, quick checks, own tests, K1, push; GitHub's jobs on the head. The chain session merges; this track never does.
2. Deploy: platform migrations `4030` to `4034`.
3. After the merge: delete the check-in `trig_01UxtDYdZMwonEoi8v414jDE` (switched off).

## Owed to other tracks

- TIMPL: the caller of the shelf; what it must obey stands in `autobuild/specs/TIMPL/SPEC.md`. Open findings: TIMPL1-F1, TIMPL1-F2 and TIMPL1-F3 (a test of main) in `autobuild/FINDINGS.md`. A review owed: `autobuild/FABLE_OWED.md`.
