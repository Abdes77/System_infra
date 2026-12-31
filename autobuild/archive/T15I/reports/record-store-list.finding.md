# Two faults of the record store: 1. a page of `store.list` repeats its inner query for every row

Found 24 December 2026 while T15IS08 and T15IS09 were tested. `packages/records` is not changed; this is for the chain's repair batch.

## What happens

`packages/records/src/store/list.ts`, `list`, builds

    select <columns> from <table> r
     where r.type_id = $1 and r.id in (
       select r.id from <table> r
        where r.type_id = $1 and r.deleted_at is null and ((r."invoice_id" = $2) is true)
        order by r.id asc limit $3)
     order by r.id asc

When the planner expects one row on both sides, it makes a nested loop semi join of it: every row of the tenant on the outside, and for each of them the whole inner query again. The work grows with the square of the rows the tenant has in the table, not with the size of the page.

**Corrected at 22:36 UTC on 24 December.** An earlier text of this file said "never analyzed". That was wrong: the experiment had left old statistics in place. A table that was never analyzed gets a good plan.

The planner expects one row when the table has statistics that were taken before the tenant's rows came. The tenant is then in no list of common values. So it meets every workspace that is new since the last `ANALYZE` of the table, also on a large database, until autovacuum analyzes it again (by default after changes to 10 % of the table, looked at once a minute; on a large table that can take long).

## Measured

PostgreSQL 16, a temporary copy of `tenant.rt_invoice_line` with its indexes, the statement above with the tenant's condition, page of 201, one `explain (analyze)` each. In brackets the rows the scans read.

| Lines of the tenant | Invoice read | Never analyzed | Analyzed with 200 lines of another tenant | Analyzed with 5,000 of another tenant | Analyzed after |
|---|---|---|---|---|---|
| 1,000 | 1 line | 0.9 ms | 0.8 ms | 150 ms (1.0 million) | 0.3 ms |
| 1,000 | 999 lines | 30 ms | 30 ms | 56 ms | 2.2 ms |
| 3,000 | 1 line | 1.3 ms | 1,244 ms (9.0 million) | 1,427 ms (9.0 million) | 0.6 ms |
| 3,000 | 999 lines | 2.1 ms | 368 ms | 354 ms | 3.2 ms |
| 6,000 | 1 line | 2.2 ms | 5,248 ms (36 million) | 5,665 ms (36 million) | 0.7 ms |
| 6,000 | 999 lines | 2.4 ms | 1,273 ms | 1,237 ms | 4.4 ms |

A small document is worse than a large one: the inner limit is never reached, so each repetition reads all lines.

Bad plan (3,000 lines, invoice of one line), as logged on the test database:

    Nested Loop Semi Join (rows=1) (actual 1917 ms, rows=1)
      Rows Removed by Join Filter: 3000
      -> Index Scan using rt_invoice_line_pkey on rt_invoice_line r (rows=1) (actual rows=3001 loops=1)
      -> Limit (rows=1) (actual rows=1 loops=3001)
           -> Index Scan using rt_invoice_line_type_idx on rt_invoice_line r_1 (loops=3001)
                Rows Removed by Filter: 3000

Good plan: the inner query runs once, is made unique, and each id is looked up by the primary key.

In a run of 1,000-line invoices on a database rebuilt minutes before, the recalculation and the posting of a credit note ran past the 5 s limit of a transaction for two invoices of four. They were rolled back, nothing was written.

## How to repeat it

The script at the end of this file shows both findings. The table above was made in the same way: copy the table (`create temporary table probe (like … including indexes)`), insert 200 lines of another tenant, `analyze probe`, insert 3,000 lines of the tenant, explain. T15IS04 brings a test that does the same and counts the rows read (`calculate.test.ts`, "reads the lines of a small invoice once, in a workspace the statistics do not know yet").

## Who meets it

Every list with a filter and no sort, on any record type, not only invoices: above all a new customer after an import. Not measured for other types.

## Can the caller avoid it?

Yes, without a change in `packages/records`, by a sort `[{ field: 'id', dir: 'desc' }]`. The store writes `r.id desc nulls last`, which no index gives, so a sort node goes into the inner query; PostgreSQL keeps its result and the inner query runs once. In the states of the table above it reads each scan's rows once: 2.7 ms at most for 3,000 lines and 5.5 ms for 6,000 (invoice of one line), 3.7 and 6.8 ms (invoice of 999 lines). T15IS04, 08 and 09 do this for the lines of an invoice and turn the answer round.

It is a way around, not the repair: the outside still reads all rows of the tenant for each page.

## Possible repair in the store (not tried)

- `with page as materialized (<inner query>) select … from page join <table>`: the inner query runs once whatever the planner expects.
- The filter is compiled to `((r."invoice_id" = $2) is true)` (`sql/compile.ts`), so the index on `(tenant_id, invoice_id)` serves only its first column. A form that lets the equality reach the index would help every such list, with statistics too.

# Second finding: a list sorted by `createdAt` or `updatedAt` loses or repeats rows between pages

This one gives wrong answers, not slow ones. It came up because a sort by `createdAt` was the first way around that was tried.

A row is written with `now()`, which holds microseconds (`store/write.ts`, `insertRows`). The row's `createdAt` is read as text in milliseconds (`store/get.ts`, `utcText`), and that text is the key in the cursor. The next page compares the whole column with it (`store/list.ts`, `afterSql`), so `r.created_at = <cursor>` is almost never true and the tie on `id` is not reached. For rows written in one transaction, which share one time:

- ascending: every row of the last page comes again;
- descending ("newest first"): every row that is not on the page yet is left out.

Checked with SQL that has the form of `afterSql`, on 1,000 lines of one time and pages of 200: ascending, page 2 is the 200 rows of page 1; descending, no row follows page 1. An import, a credit note and every other write of many rows in one transaction makes such rows. A field of type `dateTime` whose values hold more than milliseconds would do the same; not checked.

Possible repair (not tried): compare and sort by the time cut to milliseconds, or keep the microseconds in the cursor.

Also without a batch write: in the seeded local tenant 289 of 290 rows of `tenant.records_v2` have microseconds in `created_at`, and all 290 times differ. So "oldest first" repeats the last row of a page at nearly every page end; "newest first" loses rows that share the last row's millisecond.

# What track T15I does meanwhile

Its reads of an invoice's lines (from T15IS04 on: `packages/server/src/invoicing/load.ts`; T15IS08: `recalc.ts`; T15IS09: the credit draft) sort by `id` descending and turn the answer round. That avoids both findings. Once the store is repaired the sort and the turning can go. No other read of the track sorts by a time.

# The script

Run on PostgreSQL 16, it writes nothing (`psql -d erp_test -f list-faults.sql`). Its output on 24 December 2026: 1,267 ms with statistics older than the tenant's rows and 0.3 ms after ANALYZE; 200 rows of page 1 again on page 2; 0 of 800 rows after page 1.

```sql
-- Shows both faults of packages/records/src/store/list.ts on a temporary table; writes nothing. Any PostgreSQL 16:
--   psql -d erp_test -f list-faults.sql
set default_transaction_read_only = off;
begin;
create temp table line (tenant_id uuid not null, id uuid not null default gen_random_uuid(), type_id uuid not null,
  invoice_id uuid not null, deleted_at timestamptz, created_at timestamptz not null default now(), pad text not null default repeat('x', 400),
  primary key (tenant_id, id));
create index on line (tenant_id, type_id, id) where deleted_at is null;
create index on line (tenant_id, invoice_id);
\set t '''00000000-0000-7000-8000-000000000001'''
\set y '''00000000-0000-7000-8000-000000000002'''
-- 200 rows of another tenant, then ANALYZE: what a database knows when a new workspace arrives.
insert into line (tenant_id, type_id, invoice_id) select '00000000-0000-7000-8000-000000000009', :y, '00000000-0000-7000-8000-00000000000c' from generate_series(1, 200);
analyze line;
insert into line (tenant_id, type_id, invoice_id) select :t, :y, '00000000-0000-7000-8000-00000000000a' from generate_series(1, 3000);
insert into line (tenant_id, type_id, invoice_id) values (:t, :y, '00000000-0000-7000-8000-00000000000b');
\echo '1. SPEED: the form of list() for an invoice of ONE line, statistics older than its rows'
\set q 'select r.* from line r where r.tenant_id = :t and r.type_id = :y and r.id in (select r.id from line r where r.tenant_id = :t and r.type_id = :y and r.deleted_at is null and ((r.invoice_id = ''00000000-0000-7000-8000-00000000000b'') is true) order by r.id asc limit 201) order by r.id asc'
explain (analyze, costs off, timing off) :q;
analyze line;
\echo '   the same after ANALYZE'
explain (analyze, costs off, timing off) :q;
\echo '2. ANSWERS: 1,000 rows of one transaction, pages of 200, the cursor holds milliseconds as utcText gives them'
delete from line where invoice_id = '00000000-0000-7000-8000-00000000000a' and id in (select id from line where invoice_id = '00000000-0000-7000-8000-00000000000a' limit 2000);
update line set created_at = '2026-12-24 12:00:00.123456+00';
create temp table old_first as select id, created_at from line where invoice_id = '00000000-0000-7000-8000-00000000000a' order by created_at asc, id asc limit 200;
create temp table new_first as select id, created_at from line where invoice_id = '00000000-0000-7000-8000-00000000000a' order by created_at desc, id asc limit 200;
with c as (select date_trunc('milliseconds', created_at) as at, id from old_first order by id desc limit 1)
select 'oldest first: rows of page 2 that page 1 had' as what, count(*) from (select l.id from line l, c where l.invoice_id = '00000000-0000-7000-8000-00000000000a'
  and (l.created_at > c.at or (l.created_at = c.at and l.id > c.id)) order by l.created_at, l.id limit 200) p join old_first using (id);
with c as (select date_trunc('milliseconds', created_at) as at, id from new_first order by id desc limit 1)
select 'newest first: rows after page 1 (800 are left)' as what, count(*) from line l, c where l.invoice_id = '00000000-0000-7000-8000-00000000000a'
  and (l.created_at < c.at or (l.created_at = c.at and l.id > c.id));
rollback;
```
