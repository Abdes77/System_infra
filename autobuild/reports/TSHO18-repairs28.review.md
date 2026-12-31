# Independent review: two test repairs (orders 1213 and 1224)

Reviewer: an agent that did not see the work. Read: `859a86ed9e` and `b1f7c12b55`, 30 December 2026. Ran: the two test files once together (35 passed), and read-only queries and query plans on `erp_test`. Not run: `pnpm verify`, the split databases, either test under load.

## packages/server: `859a86ed9e`, portal-users.test.ts

Verdict: the queries are sound and nothing less is proven. The comment is wrong, and that the change ends the red of order 1213 is likely at best, not shown.

- FAULT (comment only). The comment "The owner reads every tenant's rows" is not true. The four log tables have forced row-level security, `erp_migrator` has neither superuser nor BYPASSRLS, and `owned` sets `app.tenant_id` to `ws`. The old query therefore already answered with the rows of `ws` only: with two tenants' portal rows stored (44 audit rows each), it returned 44. Other tests' rows never reached the assertions.
- Order 1213 reports a timeout at 5 s, not a wrong row. The change can help there: on the small test tables here (226 rows each) the old queries scanned `audit_log` and `outbox` whole and filtered, both new queries go through the tenant's index. Both take about 1 ms at this size, so neither the 5 s nor their end was reproduced; on a table with many tenants the old query may have used the index too.
- `other` in the list has no effect: the policy hides its rows, and this file causes no portal event there (only `records.create`). `plain` causes none either (all nine calls answer 404). Leaving `plain` out loses nothing.
- Both sources carry `tenant_id`; the condition removes no row of `ws`.
- The `.find` of the invitation's detail does not depend on the row order: no invitation in this file names roles, so every one has `roleIds: []` (19 rows, one value).
- The two "rows were found" assertions are right, though the action and topic assertions after them already failed on an empty answer.

Repair: correct the comment (row-level security already keeps the answer to `ws`; the condition lets the database find its rows by index), name `ws.tenantId` alone, and do not call order 1213 proven: look at the time again if it comes back.

## packages/server-admin: `b1f7c12b55`, archive.test.ts

Verdict: the line is sound; the same weakness is left in two ticks of the same case.

- `clock` is an option of `LifecycleTickOptions`, and `tick` hands it on. It serves the budget and the tick's time (`now` plus what the clock moved since the start). `ctx.now`, which is written as `removed_at`, is read just after the start, so a pause of 1 ms there gives the red of order 1224.
- Held at 0, the time is exactly `over(9, HOUR)` and the budget never runs out. The loop still ends, on a page that is not full. This case does not test the budget, and the race (years lengthened between the page and B's turn) is still made by the store. Nothing less is proven.
- LEFT OPEN. The tick at `past` is compared to the millisecond in the same way (`removedAt(a)` is `past`). The tick at `over(7, 0)` expects nothing removed at the exact end of the years; 1 ms later A's file is due. Both still run on the real clock.

Repair: give those two ticks `{ clock: () => 0 }` too.
