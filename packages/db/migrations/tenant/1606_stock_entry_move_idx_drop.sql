-- The index of `1602` over the entries of one move had no condition. A list looks up each record of
-- its page by its id, and a planner that does not know the tenant may take any index over all rows
-- for that and read every record of the tenant (`packages/records/test/list-one-read.test.ts`).
-- `1607` builds it again over the live rows only (track T16C). Nothing reads by `move_id` yet.
drop index if exists tenant.rt_stock_entry_move_idx;
