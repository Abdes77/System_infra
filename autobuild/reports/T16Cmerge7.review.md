approved: neither side lost anything, main's news asks for no entry of the stock work, and no code has to change; two low findings

# T16C · Review of merge 7 (ee51ab953f: 072a2bfe93 and main c504fa1d67, base 5656e4d24a), 30 December 2026

Reviewed by a reader who did not see the merge being made. Nothing in the repository was changed but this file.

## Findings

1. **Low, open, main's own: the count baseline does not know main's six new test files.** `tools/test/count-baseline.json` names none of `packages/db/test/hold-lock.test.ts`,
   `packages/runtime/test/data/owner-gap.test.tsx`, `packages/server-admin/test/restore/portal-links.test.ts`, `packages/server/test/billing/webhook-limits.test.ts`,
   `packages/server/test/request-path/signed-route-limits.test.ts`, `tools/portal/test/end-links.test.ts`. Main did not touch the baseline. The same gap as finding 1 of the review of merge 6; nothing for this track.
2. **Low, open, not from the merge: the shortest wait for a blocked session is ours.** `waitForBlocked` in `packages/server/test/inventory/warehouses.test.ts`, line 147, gives up after 300 looks 10 ms apart, a little over 3 s.
   Main's repaired `packages/server-admin/test/trials/lock-order.test.ts` waits 4 s, `packages/server/test/invoicing/support.ts` 10 s. It passed here. If it ever fails with "nothing ever waited for the transaction" on a loaded machine, the correction is a deadline of 10 s as in `untilBlocked`.

## The points asked

- **Nothing lost.** The merge's tree equals the one git makes by itself from the two parents, in every file but `docs/DECISIONS.md`. No conflict marker is left.
- **`docs/DECISIONS.md`.** Both sides begin with the whole text of the base. The merge is main's text, line for line, followed by all the track added: 18,267 + 128 = 18,395 lines. For every line, its number in the merge is ours plus main's minus the base's, so nothing is lost or doubled.
- **The four files both sides changed** (`docs/ARCHITECTURE.md`, `package.json`, `packages/server/src/testing.ts`, `pnpm-lock.yaml`): the same count, line by line, holds for each. `perf:stock` and `portal:end-links` are both in `package.json`;
  `testing.ts` has the track's two feature filters and main's `waitForLock`.
- **Run files.** `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` are the track's.
- **Main's new lists and rules, and the stock work:**
  - The restore's new built-in step `portal.links.revoke` concerns `tenant.portal_links` alone. The track registers no replay hook, and the only tests that list the steps in order (`swap.test.ts`, `imports.test.ts`) are main's and right.
    The track's `inventory_warehouses`, `rt_stock_balance` and `rt_stock_reorder` in `swap-support.ts` hold with it.
  - `portal:end-links` writes `portal_links`, the audit log and the outbox, no other table.
  - The route limits (`except`, `SIGNED_ROUTE_LIMITS`, the sign-in rule for Stripe's webhook) list open HTTP routes. The track added none: its procedures are all under `/api/rpc`.
  - `own-tenants.ts` is for files that call `templates.versions` or `upgrades.candidates`, `holdSweep` for files that run the billing sweep: a search of the track's test files finds neither.
- **Locks in the track's tests.** None takes a session advisory lock, so none can wait inside `pg_advisory_lock` as main has just repaired. They hold row locks of their own tenant in a transaction, and find the waiting session by the holder's process.
  `assistant/run.test.ts` and `restore/record-version.test.ts` take the tenant's records lock, for a transaction and a tenant of their own.
  The calls of `pg_advisory_lock` still in the tree are all in files the track did not change.

## What I ran

On the working tree, whose code is the merge's (the commit after it has notes and briefs only), database on 5432, `--maxWorkers=1`, one command at a time.

| Command | Result |
| --- | --- |
| `vitest run`: `packages/server/test/inventory` (2 files), isolation `part-16`, `schedule`, `advertising-transport`, billing `webhook-limits`, `advance-notices`, `advance-support`, `ended-debt`, request path `route-limiter`, `signed-route-limits`, `packages/db/test/hold-lock` | 12 files, 264 passed, exit 0 |
| `vitest run`: `server-admin` restore `swap`, `imports`, `portal-links`, `record-version`, lifecycle `stock-ledger`, `upgrades`, trials `lock-order`, design `platform`; `server` design `settings`, `resolve`, isolation `theme-public`, portal `rate`; `tools/portal/test/end-links`; `runtime` `owner-gap` | 14 files, 173 passed, exit 0 |
| scripts over both parents, the base and the merge | as above |

No test failed, so none was run a second time.

## What I read

Main's changes to the restore (`links.ts`, `swap.ts`, `count.ts`, `engine.ts`, `replay.ts`), `end-links.mjs`, `route-limiter.ts`, `app.ts`, `packages/db/src/testing.ts`, the changed test helpers, `lock-order.test.ts`, `swap.test.ts`, and the texts in the decisions, architecture, how-to, runbook (long lines cut) and threat model;
the track's changes to the files both sides touched, and the places in its tests that take or wait for a lock.

## Not run, and claims not repeated

- Typecheck, lint, check and frozen: taken from the task, not run again. No `pnpm verify`, no browser test.
- Not run of what main changed: `advance-notices.slow.test.ts`, the other `advertising` tests, `ads-managers`, `asleep`, `no-record-data`, `revenue`, `prune-test-tenants`, `ads-manager-sign-in`, and the client's two tests. The track changed none of them.
- Main's own work (public links, Stripe) was reviewed by main; here only where it meets the track.
