# Keeper's repairs 2: handover (25 December 2026)

Branch `claude/keeper-repairs-2-c`, main f4948a84c merged. No migration, no limit, cap or `minPassed` changed.
Reports: `autobuild/reports/keeper-repairs-2.{k1k2,kinb9,two-users,review}.md`, `keeper-budget-table.md`.

## Proof

- Whole `pnpm verify` on c471fabf1 (main fccd63fb6 merged): exit 0 in 3,182 s, 110,546 passed, 63 skipped.
- After it came the merge of f4948a84c and KINB9's test (ac6c3ae1f, 077916319). The runs on the last head are in the "ready" message.
- K1 before the cuts 353 to 387 s, after 196 to 254 s; K2 111 to 130 s, after 79 to 83 s; selftest 739 to 814 s, after 511 to 529 s.
  Same cases before and after; the limits of 240, 100 and 300 s stay (owner question CACC-1).

## Items

| Item | State | Independent review |
| --- | --- | --- |
| A, K1, K2 and selftest faster | done | A1, A3 run with faults; A2, A4 by reading |
| B, K1 compares four more tables | done | run with faults, holds |
| C, D, H, I, experiments | done | run with faults |
| E, KINB9 | done | run with faults; the last commit by reading |
| F, two people in one browser | closed by keeper's repairs 4 (pull request 216) | by reading |
| G, build report rows | done | rows checked |
| K, waits of the stored totals | done (923ea823c and 9bd16328a together) | run with faults, holds |
| Limits report, parallel totals, network clean-up | done | run with faults |
| 77dcf59d1, two cases near 5 s | done | NOT reviewed |
| `standby` role line, last assertion of `server-admin/test/limits.test.ts` | done, red and green shown by the author | NOT reviewed |
| Widget address counter, `resolve-tenant-domain` | done | by reading |

Item I: the red of order 366 was never reproduced. The change was accepted because a real defect was repaired (the hold hung when the tenant's place was
taken and not released) and the test now names the failing step. The cause the order names does not hold.

A look on Fable is owed for the isolation parts (`autobuild/FABLE_OWED.md`).

## Open, by weight, with the next step

1. **`pnpm test:split`: 11 red of 97,141 in 5 files, causes unknown** (9bd16328a, 3,134 s). Neither `pnpm verify` nor GitHub runs it. Only the end of the output was kept;
   the one known place is `packages/server/test/online/1415_money_default_entity.test.ts`:247. To repeat, with nothing beside it: `pnpm test:split > split.log 2>&1`, then
   `grep -aE "FAIL|×" split.log`, then each red file alone. Start with finding TS6A-F5 of 23 December: nine red then, one in the same file, the others in
   `packages/db/test/contract/sql-isolation` (4), `packages/server/test/health/ready-route` (3) and `tools/money/test/default-entities` (1). Whether the eleven are those nine and two more was not checked.
2. **Order 366 stays open.** Its red was never reproduced and the cause it names does not hold. `procedures/audit-export-limits.test.ts` now names the failing step: when it is red again, begin there.
3. **K1 does not see an `over.*` count written outside a request** for a wrong tenant. To do: plant one (a job that counts for tenant B while it works for A), show K1 green, then compare that count too.
4. **Red on time only** in some full runs, no cause shown, not repaired: `assistant-files/procedures` 5,012 ms, `procedures/access-t12d-flow` 5,021, `sso/connections` 5,022,
   `isolation/inbox` TINB2 attack 12 5,055, `migrate/invalid-index` 5,043, connectors case 10, T11A case 2, signin 11 and 12 (what they test takes the time, not their set-up).
5. **The budget table does not fit**: core 23,230 of 12,600 s, all 25,980 of 16,200 s. Its limits: most suites were measured once, `test:e2e` only taken from records, three live suites not run.
   No limit may change without the owner (CACC-1). To do: a second round.
6. **Only read by the reviewer**: A2, A4, the closing repair of KINB9 (077916319), the widget address counter, `resolve-tenant-domain`, the merges, F's texts.
   **Not reviewed at all**: 77dcf59d1; the `standby` line and the last assertion of `server-admin/test/limits.test.ts`; `keeper-budget-table.md`. Owed on Fable: B and the K1/K2 cuts.
7. **Webhook fan-out in workspaces without webhooks.** By reading: every event that can be subscribed to queues one `webhooks.fanout` job, which reads and ends as `skipped`.
   To do: `ERP_KW=1` on `packages/server/test/workflows/latency.test.ts` with and without it, three times each; jobs per event and time per job. A skip before queueing touches
   the delivery contract: the dispatcher reads no tenant table, a save gains no statement (design part 09, 2.16), and a webhook made right after an event must still get it.
8. **Prune against vacuum** (orders 388, 391): which of the two helped KINB9 there. Needs a grown erp_test. For the outbox, by reading: the product reads `tenant.outbox` per tenant only,
   the dispatcher reads `jobs.due` only; only the tests' tenant filter scans past leftover pointers of other tenants.
9. **K1, K2 and selftest three times each alone** on the last head.
10. **KI1** (`kpi:device`) missed here and on main; **K3** gave no reading once.
11. **`isolation/jobs.test.ts -t "billing.notice"`** is red alone and green in its file.
12. **KINB9 does not see a delayed reply that the queue loses**, before or now. With 200 conversations (`INBOX_KPI=1`) the new reading was not run.

## Lines for the pull request

Deploy: nothing. One product file changes, `packages/builder/src/forms/SettingsForm.tsx`: an emptied optional record id is no setting.
