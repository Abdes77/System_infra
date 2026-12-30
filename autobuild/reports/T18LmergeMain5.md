# T18L: merge of main at 2f26226093 (bundle 15: TUP5, TSHO18, the keeper's repairs 21 to 23)

Parents: 6b88b7f83b (track) and 2f26226093; base 37dc321c4c.

| File | How it was settled |
| --- | --- |
| packages/api-contract/src/index.ts, packages/db/src/tenant-tables.ts | both sides |
| packages/api-contract/test/contract.test.ts | the track's title with main's four keys `personal.*` added |
| packages/db/test/tenant-tables.test.ts | 69 restore (65, 3 of the track, 1 of main), nine guard; main's case for `personal_users` |
| packages/server/src/testing.ts | main's `export`, the track's comment |
| packages/server/test/billing/support.ts | main's shared list `PLAN_FEATURES`, with `ledger.core` left out |
| tools/contract-frozen.json, docs/DECISIONS.md | configuration.md is main's; permissions.md joins both texts: a merge line, and the track's earlier merge line is now a change line, because TUP5 names the same parent |

Ran: typecheck of db, server and api-contract; biome on the files; the frozen check. Everything else is left to the review and to the whole run.
