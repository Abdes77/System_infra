# Review of TUI26S01a

Two review runs. The first changed the working tree and left no report; its three findings are taken from its diff and its lines in `docs/DECISIONS.md`, and I read each against the spec and the SQL. The second repaired the check that failed after it (finding 4).

Frozen file changed by the step and by this review: `docs/contracts/tenancy.md` (hash in `tools/contract-frozen.json`, record lines at the end of `docs/DECISIONS.md`).

## Found and changed

1. **Serious: cancelling what was left behind shut a customer.** A workspace with one subscription cancelled and another left `unpaid` or `paused` was open until told, or for the 14 days after a payment. When that leftover was cancelled, its end moved the last paid day past `end_hold_for`, the hold no longer counted, and the workspace was shut at once. Now a hold is measured by `hold_day`: the last paid day without the rows given up while `unpaid` or `paused`, unless there is no other. Changed: `subscription_end`, `billing_end_hold_write` and `billing_end_hold` in 5990, the model in `ended-workspace.test.ts`, the row `billing_end_hold` of `tenancy.md`. Tests: one case each in `ended-workspace.test.ts` and `ended-before-release.test.ts`.
2. **Medium: the release's 14 days were lost when our own clock wrote the end.** For a workspace cancelled to a day, `end_hold_for` was that day; an end written later than it (Stripe no longer has the subscription) fell outside the hold. Now `end_hold_for` equals `end_hold_until`, and one whose day is not known gets the 14 days too. This differs from the words of D6, in the customer's favour; the line is in `docs/DECISIONS.md`. Test: a case in `ended-before-release.test.ts`.
3. **Small:** a comment in `packages/server/test/isolation-inputs/platform-api.ts` stood above the wrong function.
4. **Medium: the sweep spent 0.6 s of each run on compiling its statement.** This is what made `billing-races.slow.test.ts:101` fail ("expected 3 to be greater than 3"). See below. Changed: `rows 1` on `billing_state`, `workspace_end` and `subscription_end` in 5990. Test: a case in `ended-cost.test.ts`.

## The failed check: measured cause

**Not the first review's change.** The 5990 of 21c97b8b97 and the one in the working tree take the same time, and the test fails with both. Same machine, nothing else running; times on copies of the `erp_test` of the failed run (2,312 billing rows), one copy for each version:

| | `billing_advance` | `billing_notices_claim` |
|---|---|---|
| 5990 of 21c97b8b97, table grown | 0.13 to 0.17 s | 0.55 to 0.66 s |
| 5990 after the first review, table grown | 0.11 to 0.15 s | 0.51 to 0.64 s |
| either, with `rows 1` | 0.10 to 0.13 s | 0.03 to 0.04 s |

- `billing_state` did not say that it answers one row, so PostgreSQL reckoned with 1,000 for each workspace. Each run of the test rolls back an update of some 2,000 rows; the dead rows raise the estimate further. Above a cost of 500,000 it compiles the whole statement (JIT): 567 to 622 ms of 740 to 815 ms in `auto_explain`.
- The test deletes its 120 tenants in about 1.2 s, so only two runs fell into that time and `runs` stayed at its minimum of 3.
- It passed at the gate of the build because the database was smaller then, not because of fsync: that log already says `fsync=off`.
- The test itself, with the table brought to the same state each time: 21c97b8b97 failed 4 of 4, the first review's version failed 4 of 4, each with `rows 1` passed 4 of 4. Seven to eight sweeps now meet the deletes.

The assertion, the number of tenants and everything else in `billing-races.slow.test.ts` are unchanged.

**What remains.** The test still depends on how much the shared test database holds. With 2,500 more overdue workspaces put in by hand (about five times the candidates of the failed run) it passed 2 of 3 with `rows 1`; one run without it failed. There the sweep is slow because it has more to do. A freshly made database is far from that.

`ended-cost.test.ts` now gives the body of 0641 the same `rows 1`, so that it is not slowed by the old estimate and the comparison made easier. Figures, microseconds a call, 0641 then 5990: all 5,000 workspaces 42 to 51 (1.22 times, limit 1.5); 2,000 that pay 36 to 37 (1.02); 1,000 that ended 43 to 83 (1.93; printed, not asserted, as the build report says).

## For later steps

S01b replaces functions of this kind: a `create or replace` of `billing_state`, `workspace_end` or `subscription_end` has to say `rows 1` again, or it is lost. `ended-cost.test.ts` notices it.

## Checks

5990 was edited, so `erp_test`, `erp_multi_*` and `erp_moved_*` were dropped and made anew with `pnpm db:setup` and the migrations. Then every check of the step in `autobuild/plan.json`, one at a time, each with exit 0:

- the three new files 64 passed; the ten billing files 170; the slow files 7, and 7 again at the end
- contract, security, regions, auth functions 1165; server and server-admin files 1122
- `kpi:k1 --gate`: 0 leaks, 4739 cases, 0 failed
- typecheck, lint, check

Not run: `pnpm verify`; the brief forbids it here, and the whole run of the group is owed. The new cases of findings 1 and 2 were not run against the SQL of before; that they would fail there is my reading of it.
