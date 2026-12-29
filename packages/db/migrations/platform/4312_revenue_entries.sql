-- What each company paid (docs/design/part-43.md; step TAB2S02a): one row per paid line of a Stripe
-- invoice, and per line of a refund or a dispute, which take money back. Rows are written once and
-- never changed, only through `platform_api.revenue_put`, which finds the company and the person of
-- a row itself. Staff processes read them through `revenue_of` and `revenue_workspaces_of`.
--
-- `tenant_id` has no foreign key on purpose: the rows outlive the company. `deleteTenant`
-- (packages/server-admin/src/procedures/delete.ts) sets it null after it deleted the row of
-- `platform.tenants`, in the same transaction; `revenue_put` locks that row (`for key share`)
-- before it writes the id. So a row written before the deletion is seen and emptied by it, and a
-- call that comes later finds the tenant gone: no row can keep the id of a deleted company.

create table platform.revenue_entries (
  source text not null,
  -- The id of the Stripe invoice, refund or dispute.
  source_id text not null,
  -- The id of the invoice line.
  line text not null,
  -- Null once the company is deleted.
  tenant_id uuid,
  -- The person of the company's oldest signup, and when that signup was made.
  user_id uuid,
  signed_up_at timestamptz,
  -- Signed, in minor units, without tax.
  amount_minor bigint not null,
  currency text not null,
  paid_at timestamptz not null,
  period_from timestamptz not null,
  period_to timestamptz not null,
  primary key (source, source_id, line),
  constraint revenue_entries_source_check
    check (source in ('invoice', 'refund', 'refund_failed', 'dispute', 'dispute_won')),
  constraint revenue_entries_source_id_check check (char_length(source_id) between 1 and 255),
  constraint revenue_entries_line_check check (char_length(line) between 1 and 255),
  constraint revenue_entries_amount_check check (amount_minor <> 0),
  constraint revenue_entries_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint revenue_entries_period_check check (period_to >= period_from)
);
create index revenue_entries_user_idx on platform.revenue_entries (user_id)
  where user_id is not null;
create index revenue_entries_tenant_idx on platform.revenue_entries (tenant_id)
  where tenant_id is not null;
create index revenue_entries_paid_idx on platform.revenue_entries (paid_at)
  where user_id is not null;

-- 0001 gives erp_admin every table verb on a new platform table by default: take it back.
revoke all on platform.revenue_entries from erp_admin;
revoke all on platform.revenue_entries from erp_client;
revoke all on platform.revenue_entries from public;
grant select, update (tenant_id, user_id) on platform.revenue_entries to erp_admin;

-- Stores the rows of `p_rows`: an array of at most 500 objects with exactly the keys source,
-- source_id, line, invoice, subscription, currency, paid_at, period_from, period_to (strings) and
-- amount_minor (a number). Answers how many rows it inserted (`added`) and how many it left out
-- because no company has their subscription (`unknown`). A row that exists stays as it is.
--
-- INVALID_BATCH refuses the whole call before anything is written: a missing, extra or null key,
-- an unknown source, an id that is not 1 to 255 characters long, an `invoice` row whose source_id
-- is not its invoice, an amount that is 0, no whole number or beyond 2^53 - 1 (the largest a
-- JavaScript number holds exactly), a currency that is not three capital letters, a time that is
-- no ISO time with its zone, a paid_at more than a day ahead, a period that ends before it begins.
--
-- No tenant, user or signup id is taken from the caller. A refund or dispute takes all three from
-- any stored row of its invoice; without one, and for an invoice, the tenant is that of the
-- subscription in `auth.subscription`, and the person and time are those of its oldest signup. The
-- tenant's row is locked before its id is written; when it is gone, an invoice is `unknown` and a
-- refund of a stored invoice keeps the person without the company.
--
-- Rows are written in one order for every caller (invoices first, then by key), so two calls that
-- carry the same rows wait for each other and never deadlock.
create function platform_api.revenue_put(p_rows pg_catalog.jsonb)
returns table (added pg_catalog.int4, unknown pg_catalog.int4)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_item pg_catalog.jsonb;
  v_key pg_catalog.text;
  v_source pg_catalog.text;
  v_source_id pg_catalog.text;
  v_line pg_catalog.text;
  v_invoice pg_catalog.text;
  v_subscription pg_catalog.text;
  v_amount pg_catalog.numeric;
  v_currency pg_catalog.text;
  v_paid pg_catalog.timestamptz;
  v_from pg_catalog.timestamptz;
  v_to pg_catalog.timestamptz;
  v_tenant pg_catalog.uuid;
  v_user pg_catalog.uuid;
  v_signed_up pg_catalog.timestamptz;
  v_stored pg_catalog.bool;
  v_count pg_catalog.int4;
  v_added pg_catalog.int4 := 0;
  v_unknown pg_catalog.int4 := 0;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'INVALID_BATCH';
  end if;
  if jsonb_array_length(p_rows) > 500 then
    raise exception 'INVALID_BATCH';
  end if;

  -- Every item is checked before anything is written.
  begin
    for v_item in select e.value from jsonb_array_elements(p_rows) e loop
      if jsonb_typeof(v_item) <> 'object' then
        raise exception 'INVALID_BATCH';
      end if;
      if (select count(*) from jsonb_object_keys(v_item) k) <> 10
         or jsonb_typeof(v_item -> 'amount_minor') is distinct from 'number' then
        raise exception 'INVALID_BATCH';
      end if;
      foreach v_key in array array['source', 'source_id', 'line', 'invoice', 'subscription',
                                   'currency', 'paid_at', 'period_from', 'period_to'] loop
        if jsonb_typeof(v_item -> v_key) is distinct from 'string'
           or char_length(v_item ->> v_key) not between 1 and 255 then
          raise exception 'INVALID_BATCH';
        end if;
      end loop;
      foreach v_key in array array['paid_at', 'period_from', 'period_to'] loop
        if (v_item ->> v_key) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$' then
          raise exception 'INVALID_BATCH';
        end if;
      end loop;
      v_amount := (v_item ->> 'amount_minor')::pg_catalog.numeric;
      v_paid := (v_item ->> 'paid_at')::pg_catalog.timestamptz;
      v_from := (v_item ->> 'period_from')::pg_catalog.timestamptz;
      v_to := (v_item ->> 'period_to')::pg_catalog.timestamptz;
      if (v_item ->> 'source') not in ('invoice', 'refund', 'refund_failed', 'dispute', 'dispute_won')
         or (v_item ->> 'source' = 'invoice' and v_item ->> 'source_id' <> v_item ->> 'invoice')
         or v_amount = 0
         or v_amount <> trunc(v_amount)
         or abs(v_amount) > 9007199254740991
         or (v_item ->> 'currency') !~ '^[A-Z]{3}$'
         or v_paid > now() + '1 day'::pg_catalog.interval
         or v_to < v_from then
        raise exception 'INVALID_BATCH';
      end if;
    end loop;
  exception when data_exception then
    -- A time of the right shape that is no time (30 February, hour 25).
    raise exception 'INVALID_BATCH';
  end;

  for v_source, v_source_id, v_line, v_invoice, v_subscription, v_amount, v_currency,
      v_paid, v_from, v_to in
    select e.value ->> 'source', e.value ->> 'source_id', e.value ->> 'line',
           e.value ->> 'invoice', e.value ->> 'subscription',
           (e.value ->> 'amount_minor')::pg_catalog.numeric, e.value ->> 'currency',
           (e.value ->> 'paid_at')::pg_catalog.timestamptz,
           (e.value ->> 'period_from')::pg_catalog.timestamptz,
           (e.value ->> 'period_to')::pg_catalog.timestamptz
      from jsonb_array_elements(p_rows) with ordinality e(value, place)
     order by e.value ->> 'source' <> 'invoice', 1, 2, 3, e.place
  loop
    v_tenant := null;
    v_user := null;
    v_signed_up := null;
    v_stored := false;
    if v_source <> 'invoice' then
      select x.tenant_id, x.user_id, x.signed_up_at into v_tenant, v_user, v_signed_up
        from platform.revenue_entries x
       where x.source = 'invoice' and x.source_id = v_invoice
       order by x.line
       limit 1;
      v_stored := found;
    end if;
    if not v_stored then
      select s.reference_id into v_tenant
        from auth.subscription s
       where s.stripe_subscription_id = v_subscription;
    end if;
    if v_tenant is not null then
      -- Waits for a deletion of this tenant that is under way; makes a later one wait for us.
      perform 1 from platform.tenants t where t.id = v_tenant for key share;
      if not found then
        v_tenant := null;
      end if;
    end if;
    if not v_stored then
      if v_tenant is null then
        v_unknown := v_unknown + 1;
        continue;
      end if;
      select g.user_id, g.created_at into v_user, v_signed_up
        from platform.signups g
       where g.tenant_id = v_tenant
       order by g.created_at, g.id
       limit 1;
    end if;
    insert into platform.revenue_entries as x
      (source, source_id, line, tenant_id, user_id, signed_up_at, amount_minor, currency,
       paid_at, period_from, period_to)
    values (v_source, v_source_id, v_line, v_tenant, v_user, v_signed_up, v_amount, v_currency,
            v_paid, v_from, v_to)
    on conflict do nothing;
    get diagnostics v_count = row_count;
    v_added := v_added + v_count;
  end loop;
  return query select v_added, v_unknown;
end;
$fn$;

-- The entries of these persons and of these companies, each entry once, oldest payment first.
-- INVALID_BATCH for more than 500 ids of either. Staff processes only.
create function platform_api.revenue_of(
  p_user_ids pg_catalog.uuid[],
  p_tenant_ids pg_catalog.uuid[]
)
returns table (
  source pg_catalog.text,
  tenant_id pg_catalog.uuid,
  user_id pg_catalog.uuid,
  signed_up_at pg_catalog.timestamptz,
  amount_minor pg_catalog.int8,
  currency pg_catalog.text,
  paid_at pg_catalog.timestamptz,
  period_from pg_catalog.timestamptz,
  period_to pg_catalog.timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if cardinality(p_user_ids) > 500 or cardinality(p_tenant_ids) > 500 then
    raise exception 'INVALID_BATCH';
  end if;
  return query
    select x.source, x.tenant_id, x.user_id, x.signed_up_at, x.amount_minor, x.currency,
           x.paid_at, x.period_from, x.period_to
      from platform.revenue_entries x
     where x.user_id = any (p_user_ids) or x.tenant_id = any (p_tenant_ids)
     order by x.paid_at, x.source, x.source_id, x.line;
end;
$fn$;

-- When these persons made a workspace: their signups that have a tenant, and the signups their
-- entries remember (a deleted company has no signup any more); each pair once. INVALID_BATCH for
-- more than 500 ids. Staff processes only.
create function platform_api.revenue_workspaces_of(p_user_ids pg_catalog.uuid[])
returns table (user_id pg_catalog.uuid, signed_up_at pg_catalog.timestamptz)
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if cardinality(p_user_ids) > 500 then
    raise exception 'INVALID_BATCH';
  end if;
  return query
    select g.user_id, g.created_at
      from platform.signups g
     where g.user_id = any (p_user_ids) and g.tenant_id is not null
    union
    select x.user_id, x.signed_up_at
      from platform.revenue_entries x
     where x.user_id = any (p_user_ids) and x.signed_up_at is not null
     order by 1, 2;
end;
$fn$;

revoke all on function platform_api.revenue_put(pg_catalog.jsonb) from public;
revoke all on function platform_api.revenue_of(pg_catalog.uuid[], pg_catalog.uuid[]) from public;
revoke all on function platform_api.revenue_workspaces_of(pg_catalog.uuid[]) from public;
grant execute on function platform_api.revenue_put(pg_catalog.jsonb) to erp_client, erp_admin;
grant execute on function platform_api.revenue_of(pg_catalog.uuid[], pg_catalog.uuid[])
  to erp_admin;
grant execute on function platform_api.revenue_workspaces_of(pg_catalog.uuid[]) to erp_admin;
