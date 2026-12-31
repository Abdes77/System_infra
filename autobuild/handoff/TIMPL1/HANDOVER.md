# TIMPL1: hand-over

Track TIMPL1 (chain D): the shelf of learned import profiles. Branch `claude/final-build-timpl1`, pull request 189. Written 25 December 2026, 02:00 UTC.

## The bundle

Since 25 December 2026, 03:45 UTC (board order 719), this branch and pull request 189 hold a bundle of what chain D has finished. It MUST LAND AFTER pull request 208, on whose head it is built. Each part is a real merge commit.

| Part | At commit | What it is |
|---|---|---|
| Pull request 208 (T15K, chain C) | ad2696a17 | The base of the bundle, not part of it |
| Pull request 189 (TIMPL1) | 88647ec03 | The shelf of learned import profiles, the rest of this file |
| Pull request 233 (chain D repairs 2) | e2c9144ed | `packages/intake`: large plans of columns are cut in time |
| Pull request 215 (TIMPU1) | d6e6a403d | The package `packages/intake-docs`, which nothing imports yet |

- Deploy: platform migrations `4030` to `4034`. Nothing for 233 and 215. Pull request 208 brings its own: tenant migrations `1500` to `1502`.
- Conflicts were in documents, and in one data file with 208: `packages/db/test/client-role.extras.json`, both sides kept.
- The checks in `tools/checks` become wider in one place: `packages/intake-docs/src/process/host.ts` may start a process (`script-sandbox.mjs` and `egress-allow.json`). The owner allowed that file on 22 December 2026; the ruling of 24 December (order 220, `docs/DECISIONS.md`) holds: `intake.documents` stays off for every customer, and nothing uses `host.ts`. The package is also added to the lists of folders, versions and imports.
- Not in the bundle: pull request 232 (TUI08).
- Checked on the merge of the three parts, eeeb1b20f: `pnpm db:setup` and `pnpm db:migrate`, typecheck, lint, check and both `--reviewed` checks ok; 10,484 tests in 305 files, 0 failed (all of `packages/intake`, `packages/intake-docs`, `packages/db/test` and `packages/server/test/intake`, the two process checks, the shelf, the lifecycle, the lock order); K1 `--gate` 0 leaks in 3,935 cases, 133 of 133 tenant tables.
- Not run on the bundle: a full `pnpm verify` and `pnpm test:e2e`. GitHub's jobs on the pushed head are that run.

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

1. Pull request 208 lands first. GitHub's jobs on this head decide; if main then holds more than 208, merge it, quick checks, own tests, K1, push. The chain session or the coordinator merges; this track never does.
2. Deploy: platform migrations `4030` to `4034`.
3. After the merge: delete the check-in `trig_01UxtDYdZMwonEoi8v414jDE` (switched off).

## Owed to other tracks

- TIMPL: the caller of the shelf; what it must obey stands in `autobuild/specs/TIMPL/SPEC.md`. Open findings: TIMPL1-F1, TIMPL1-F2 and TIMPL1-F3 (a test of main) in `autobuild/FINDINGS.md`. A review owed: `autobuild/FABLE_OWED.md`.
