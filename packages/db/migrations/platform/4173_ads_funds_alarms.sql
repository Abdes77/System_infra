-- The alarms of prepaid advertising money reach staff through `platform.ads_alarms` too (track TADY,
-- autobuild/archive/TADY/reports/MERGE29.review.md, finding 3): a daily count for each tenant and code under the
-- platform `stripe`, behind the fleet alerts `ads_funds_alarm` and `ads_funds_stranger`. Never an
-- amount, a name or an id of Stripe. Every row there is stays valid.
alter table platform.ads_alarms drop constraint ads_alarms_platform_check;
alter table platform.ads_alarms add constraint ads_alarms_platform_check
  check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon', 'stripe'))
  not valid;
alter table platform.ads_alarms validate constraint ads_alarms_platform_check;
alter table platform.ads_alarms drop constraint ads_alarms_code_check;
alter table platform.ads_alarms add constraint ads_alarms_code_check
  check (case when platform = 'stripe'
    then code in ('invoice_mismatch', 'paid_without_money', 'refund_failed', 'dispute',
                  'fee_missing', 'share_open')
    else code in ('wrong_account') end)
  not valid;
alter table platform.ads_alarms validate constraint ads_alarms_code_check;

-- As in 4100, but for `stripe` the tenant may be null: an invoice whose customer leads to no tenant.
-- It is counted under the nil id, which no tenant has. Every other id that names no tenant still
-- writes nothing. The owner and the grants stay those of 4100.
create or replace function platform_api.ads_alarm_note(
  p_platform pg_catalog.text,
  p_tenant_id pg_catalog.uuid,
  p_code pg_catalog.text
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_today pg_catalog.date;
  v_tenant pg_catalog.uuid;
  v_seqscan pg_catalog.text := pg_catalog.current_setting('enable_seqscan');
  v_sort pg_catalog.text := pg_catalog.current_setting('enable_sort');
  c_old cursor for
    select a.day
      from platform.ads_alarms a
     where a.tenant_id = v_tenant and a.day < v_today - 30
     order by a.day
       for update;
begin
  -- By an index only, as in ads_pace_take (4100): the tenant's row is locked, and neither the other tenants
  -- nor their alarms are read.
  perform pg_catalog.set_config('enable_seqscan', 'off', true);
  perform pg_catalog.set_config('enable_sort', 'off', true);
  if p_tenant_id is null and p_platform = 'stripe' then
    v_tenant := '00000000-0000-0000-0000-000000000000';
  else
    select t.id into v_tenant from platform.tenants t where t.id = p_tenant_id for no key update;
  end if;
  if v_tenant is null then
    perform pg_catalog.set_config('enable_seqscan', v_seqscan, true);
    perform pg_catalog.set_config('enable_sort', v_sort, true);
    return;
  end if;
  v_today := (pg_catalog.clock_timestamp() at time zone 'UTC')::pg_catalog.date;
  insert into platform.ads_alarms as a (platform, tenant_id, day, code)
  values (p_platform, v_tenant, v_today, p_code)
  on conflict (platform, tenant_id, day, code)
    do update set count = a.count + 1, updated_at = pg_catalog.now();
  for r in c_old loop
    delete from platform.ads_alarms a where current of c_old;
  end loop;
  perform pg_catalog.set_config('enable_seqscan', v_seqscan, true);
  perform pg_catalog.set_config('enable_sort', v_sort, true);
end
$fn$;
