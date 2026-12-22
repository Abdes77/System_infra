-- The outbox split into parts by id (docs/design/part-11.md 2.1, 2.2 and section 3.1, track
-- T11A): the columns of `tenant.outbox` (0002) in the same order, with the same types, defaults
-- and key, partitioned by range of `id`. Day parts are made in `tenant_time` by T11AS02; a row
-- whose id falls in no part lands in the default part. The old table stays.
create table tenant.outbox_v2 (
  tenant_id uuid not null,
  id uuid not null,
  topic text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  attempts int not null default 0,
  processed_at timestamptz,
  primary key (tenant_id, id)
) partition by range (id);

-- The rows still to deliver, by when they are due.
create index outbox_v2_pending_idx on tenant.outbox_v2 (tenant_id, available_at)
  where processed_at is null;

create table tenant_time.outbox_v2_default partition of tenant.outbox_v2 default;

-- The parent keeps the default grants of schema `tenant` (0001: the four verbs for both app
-- roles); the default part, in `tenant_time`, gets none.
select tenant_fn.protect('tenant.outbox_v2');
select tenant_fn.protect('tenant_time.outbox_v2_default');
