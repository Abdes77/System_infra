-- The live record count of each `json` record type of a tenant (docs/design/part-02.md 2.17,
-- section 3): written by the job `records.counts` at most every ten minutes, read by the guard of
-- `list` and `totals`, by the staff procedure `recordStorage.tenant` and later for usage. A type
-- without a row has no live record.
create table tenant.record_counts (
  tenant_id uuid not null,
  type_id uuid not null,
  live_count bigint not null,
  counted_at timestamptz not null,
  primary key (tenant_id, type_id)
);
select tenant_fn.protect('tenant.record_counts');
