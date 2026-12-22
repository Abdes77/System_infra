-- The change feed (docs/design/part-06.md 2.3, 2.4, 3.1; docs/contracts/tenancy.md §1.9, track
-- T06A). `tenant.change_log` holds one row per changed record or subject, split by the day number
-- modulo 16 into 16 parts made here; `feed.ticks` holds one row per write transaction (tenant id,
-- transaction number, time, nothing else), split by the hour number modulo 4; `feed.expire()`
-- empties the parts of the two days (hours) ahead, so no table is created or dropped at run time.
-- The parts live in schema `feed_part`, on which the app roles hold nothing: a query reaches them
-- through the parent, whose grants and policies apply (the pattern of `tenant_part`, 0251).
create schema feed;
revoke all on schema feed from public;
grant usage on schema feed to erp_client, erp_admin;

create schema feed_part;
revoke all on schema feed_part from public;

-- The log: no field value, only which record (or subject) changed, how, and in which transaction.
create table tenant.change_log (
  tenant_id uuid not null,
  slot smallint not null default ((extract(epoch from now())::bigint / 86400) % 16),
  id uuid not null,
  txid bigint not null default (pg_current_xact_id()::text::bigint),
  type_id uuid,
  record_id uuid,
  subject text,
  user_id uuid,
  kind text not null,
  version int,
  at timestamptz not null default now(),
  primary key (tenant_id, slot, id),
  constraint change_log_record_or_subject check (
    (subject is null) = (type_id is not null and record_id is not null)
  ),
  constraint change_log_subject_form check (subject ~ '^[a-z][a-z0-9_.]{0,39}$'),
  constraint change_log_kind check (
    kind in ('created', 'updated', 'deleted', 'restored', 'subject')
  )
) partition by list (slot);

do $parts$
begin
  for n in 0..15 loop
    execute format(
      'create table feed_part.%I partition of tenant.change_log for values in (%s)',
      'change_log_s' || lpad(n::text, 2, '0'), n);
  end loop;
end
$parts$;

create index change_log_txid on tenant.change_log (tenant_id, txid);

-- The parent gets the default grants of schema `tenant` (0001), narrowed to select and insert: a
-- row of the log is never changed or removed by an app role, only expired with its whole part.
-- The parts, in another schema, get none. The parent and every part carry the one tenant policy.
select tenant_fn.protect('tenant.change_log');
select tenant_fn.protect(format('feed_part.%I', 'change_log_s' || lpad(n::text, 2, '0'))::regclass)
  from generate_series(0, 15) as n;
revoke update, delete on tenant.change_log from erp_client, erp_admin;

-- The ticks: a pointer per write transaction that holds no tenant data, read across tenants by
-- the API process to answer "nothing changed" from memory (design 2.3). Guarded like `jobs.due`
-- (0201): every row may be read, but a row is inserted only for the tenant set, with the
-- inserting transaction's own number and the slot of this hour, so SQL run as an app role cannot
-- forge another tenant's tick nor a transaction number. No column grant (tenancy §1.5).
create table feed.ticks (
  slot smallint not null default ((extract(epoch from now())::bigint / 3600) % 4),
  txid bigint not null default (pg_current_xact_id()::text::bigint),
  tenant_id uuid not null,
  at timestamptz not null default now(),
  primary key (slot, txid, tenant_id)
) partition by list (slot);

do $parts$
begin
  for n in 0..3 loop
    execute format(
      'create table feed_part.%I partition of feed.ticks for values in (%s)',
      'ticks_s' || n, n);
  end loop;
end
$parts$;

create index ticks_txid on feed.ticks (txid);

alter table feed.ticks enable row level security;
alter table feed.ticks force row level security;
create policy ticks_read on feed.ticks for select to erp_client, erp_admin, erp_migrator
  using (true);
create policy ticks_insert on feed.ticks for insert to erp_client, erp_admin, erp_migrator
  with check (
    tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
    and txid = pg_current_xact_id()::text::bigint
    and slot = ((extract(epoch from now())::bigint / 3600) % 4)
  );
revoke all on feed.ticks from public;
grant insert, select on feed.ticks to erp_client, erp_admin;

-- The feed's epoch of a tenant: raised when its transaction numbers start again (a database
-- restore or failover), so every cursor of the earlier numbers is refused. App roles read it.
create table tenant.change_feed_epoch (
  tenant_id uuid primary key,
  epoch int not null default 1,
  bumped_at timestamptz not null default now()
);
select tenant_fn.protect('tenant.change_feed_epoch');
revoke insert, update, delete on tenant.change_feed_epoch from erp_client, erp_admin;

-- Expiry (design 2.4): empties the change-log parts of the two days ahead (14 and 15 days back)
-- and the tick parts of the two hours ahead, so the ring keeps today and the 13 days before (and
-- this hour and the one before). A part is truncated only when it has storage: forced row-level
-- security hides other tenants' rows from the owner too, so whether a part holds a row is read
-- from its size, which is 0 after a truncate; a part that is empty but has storage (its rows
-- were purged) is truncated once more, which removes nothing. No other part can be named.
create function feed.expire() returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
set lock_timeout = '1s'
as $fn$
declare
  v_day pg_catalog.int8 := extract(epoch from pg_catalog.now())::pg_catalog.int8 / 86400;
  v_hour pg_catalog.int8 := extract(epoch from pg_catalog.now())::pg_catalog.int8 / 3600;
  v_part pg_catalog.text;
begin
  foreach v_part in array array[
    'change_log_s' || pg_catalog.lpad(((v_day + 1) % 16)::pg_catalog.text, 2, '0'),
    'change_log_s' || pg_catalog.lpad(((v_day + 2) % 16)::pg_catalog.text, 2, '0'),
    'ticks_s' || ((v_hour + 1) % 4)::pg_catalog.text,
    'ticks_s' || ((v_hour + 2) % 4)::pg_catalog.text
  ] loop
    if pg_catalog.pg_relation_size(
         pg_catalog.format('feed_part.%I', v_part)::pg_catalog.regclass) > 0 then
      execute pg_catalog.format('truncate table feed_part.%I', v_part);
    end if;
  end loop;
end
$fn$;

revoke all on function feed.expire() from public;
grant execute on function feed.expire() to erp_client, erp_admin;
