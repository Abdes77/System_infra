-- Invoice lines and the daily look over a platform's whole list of accounts (track TADM,
-- autobuild/SPEC.md Q41.1202, Q41.1244, Q41.1261, Q41.1262; docs/design/part-41.md). The spec puts
-- both into 4122; they have a file of their own (docs/DECISIONS.md). erp_client holds no privilege on
-- the table (the staff app writes it through the default privileges of 0001) and reaches slots, tasks
-- and settings only through the six functions below (docs/HOWTO.md, "How to add a definer function").
-- No function answers a tenant, or an account id that the caller did not give. `ads_need_put` trusts
-- the caller with the tenant id (docs/contracts/tenancy.md §3).
--
-- Clocks: every instant is given by the code from its decision clock (`p_run_at` is the start of the
-- look, the same for all its pages and its end; `p_now`), never by the database.

-- What a platform charged us for one account in one month, put in by staff, and how it compares with
-- what the platform's own figures say and with what we booked. Media, fee and tax are three parts that
-- nobody adds up. The rules of the comparison are code; the checks only refuse a line that
-- contradicts itself. Every instant is of the decision clock.
create table platform.ads_invoice_lines (
  platform text not null,
  month text not null,
  external_id text not null,
  -- The tenant that had the account, and its row there; null when the slot names no tenant.
  tenant_id uuid references platform.tenants (id),
  account_id uuid,
  -- As the invoice has them: before tax and with the fee; the country fee it names, null when it
  -- names none; the tax. Set by staff with the line.
  invoiced_minor bigint not null,
  surcharge_minor bigint,
  tax_minor bigint not null,
  currency text not null,
  -- What the platform's figures say was spent in that month, without fee and tax. Null when there is
  -- nothing to compare with. A sum of the platform's, so its sign is not ours to refuse. Set by the
  -- comparison, as everything down to `compared_at`.
  counted_minor bigint,
  -- Our booked spending of that month: a sum that corrections may bring below 0. Null when there is
  -- nothing to compare with.
  ledger_minor bigint,
  -- The largest difference that no expected fee explains, with its sign; null while it cannot be told.
  unexplained_minor bigint,
  -- Every difference that was found, as codes. The list of codes is code; here only their form is
  -- checked.
  why text[] not null default '{}',
  -- Null, both, until the line was compared.
  ok boolean,
  compared_at timestamptz,
  -- The staff user who put the line in.
  set_by uuid not null,
  -- The staff user who accepted the tax rate of this line as it stands, and when; null, both: nobody.
  -- Set by the procedure of staff, decision clock.
  accepted_by uuid,
  accepted_at timestamptz,
  -- What that staff user wrote with it; null: nothing. Set and cleared with the two above, by the same
  -- procedure. Free text of staff: it never leaves the staff side, nor goes into an audit row.
  accepted_note text,
  -- Raised by one with each writing of the line, so that of two staff one is told. Set by the writer.
  version int not null default 1,
  primary key (platform, month, external_id),
  constraint ads_invoice_lines_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin')),
  constraint ads_invoice_lines_month_check check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  constraint ads_invoice_lines_external_id_check check (external_id ~ '^[!-~]{1,100}$'),
  constraint ads_invoice_lines_account_check check (account_id is null or tenant_id is not null),
  constraint ads_invoice_lines_invoiced_minor_check check (invoiced_minor >= 0),
  -- The fee is a part of what was invoiced.
  constraint ads_invoice_lines_surcharge_check
    check (surcharge_minor between 0 and invoiced_minor),
  constraint ads_invoice_lines_tax_minor_check check (tax_minor >= 0),
  constraint ads_invoice_lines_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint ads_invoice_lines_compared_check check ((ok is null) = (compared_at is null)
    and (compared_at is not null
      or (num_nonnulls(counted_minor, ledger_minor, unexplained_minor) = 0 and why = '{}'))),
  -- Strict: lax would look into an array of arrays.
  constraint ads_invoice_lines_why_check check (cardinality(why) <= 20
    and not jsonb_path_exists(to_jsonb(why),
      'strict $[*] ? (!(@.type() == "string" && @ like_regex "^[a-z][a-z0-9_]{0,39}$"))')),
  constraint ads_invoice_lines_accepted_check check ((accepted_by is null) = (accepted_at is null)
    and isfinite(accepted_at) and (accepted_note is null or accepted_by is not null)),
  constraint ads_invoice_lines_accepted_note_length
    check (char_length(accepted_note) between 1 and 500),
  constraint ads_invoice_lines_version_check check (version >= 1)
);
create index ads_invoice_lines_tenant_idx on platform.ads_invoice_lines (tenant_id);

-- Those of at most 500 ids that no slot of the platform has, each once; a null among them is passed
-- over. That an id is known to us is all it tells. An unknown platform is refused: there every id
-- would look unknown.
create function platform_api.ads_unknown_accounts(
  p_platform pg_catalog.text,
  p_external_ids pg_catalog.text[]
)
returns table (external_id pg_catalog.text)
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_platform is null or p_external_ids is null then
    raise exception using errcode = 'null_value_not_allowed',
      message = 'ads_unknown_accounts: platform and external_ids are required';
  end if;
  if p_platform not in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin') then
    raise exception using errcode = 'check_violation',
      message = 'ads_unknown_accounts: unknown platform';
  end if;
  if cardinality(p_external_ids) > 500 then
    raise exception using errcode = 'check_violation',
      message = 'ads_unknown_accounts: at most 500 ids';
  end if;
  return query
    select distinct g.id
      from unnest(p_external_ids) as g(id)
     where g.id is not null
       and not exists (
         select 1 from platform.ads_slots s
          where s.platform = p_platform and s.external_id = g.id
       );
end
$fn$;

-- One page of the look: the slots of this platform with these ids (at most 500) were listed. An
-- account thought gone is there again; when the look at it had ended, it goes on at once. A page of
-- an older look than the one that missed the account says nothing new about that.
create function platform_api.ads_look_note(
  p_platform pg_catalog.text,
  p_run_at pg_catalog.timestamptz,
  p_external_ids pg_catalog.text[]
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_slots pg_catalog.uuid[];
begin
  if p_platform is null or p_run_at is null or p_external_ids is null then
    raise exception using errcode = 'null_value_not_allowed',
      message = 'ads_look_note: platform, run_at and external_ids are required';
  end if;
  if cardinality(p_external_ids) > 500 then
    raise exception using errcode = 'check_violation',
      message = 'ads_look_note: at most 500 ids';
  end if;
  -- In the order of ads_look_end and deleteTenant, so that none of them deadlocks with another. It
  -- needs no tenant's row: the update leaves `tenant_id` as it is. Only what is locked here is
  -- written: a slot that gets one of the ids meanwhile would be locked out of order.
  v_slots := array(
    select s.id from platform.ads_slots s
     where s.platform = p_platform and s.external_id = any(p_external_ids)
     order by s.id
       for no key update
  );
  update platform.ads_slots s
     set listed_at = greatest(s.listed_at, p_run_at),
         missing_since = case when s.missing_since > p_run_at then s.missing_since end,
         watch_due_at = case when s.ended_at is null or s.missing_since > p_run_at
                             then s.watch_due_at end,
         ended_at = case when s.missing_since > p_run_at then s.ended_at end
   where s.id = any(v_slots);
end
$fn$;

-- The end of a complete look, never of one that broke off: every account that it did not list is
-- missing from now on (or since an earlier look). One that should be open and whose place was taken
-- more than 48 hours before the look is gone: the staff task `account_gone` of its tenant, with the
-- account id as subject. An open one that this look did not ask for again ends by itself: the account
-- was listed, or it is closed by now. A slot without an account id (in doubt) is never gone.
-- Two numbers: slots gone, and slots `used` at this platform.
--
-- A task needs its tenant's row, which `deleteTenant` holds before it waits for the tenant's slots.
-- So the order is the same here: the tenants by id, those of the tasks that may end among them,
-- then the slots by id, then the tasks, those that end by id. Between the first two, a slot can lose
-- its tenant (a deletion that was ahead, or an account given up): it is read again, is closed then,
-- and gets no task. And a tenant that is not locked can get an account: that one is not of this
-- look, whose list was read before the account was recorded.
create function platform_api.ads_look_end(
  p_platform pg_catalog.text,
  p_run_at pg_catalog.timestamptz
)
returns table (gone pg_catalog.int4, used pg_catalog.int4)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_tenants pg_catalog.uuid[];
  v_slot platform.ads_slots;
begin
  if p_platform is null or p_run_at is null then
    raise exception using errcode = 'null_value_not_allowed',
      message = 'ads_look_end: platform and run_at are required';
  end if;
  v_tenants := array(
    select t.id from platform.tenants t
     where t.id in (
       select s.tenant_id from platform.ads_slots s
        where s.platform = p_platform and s.state in ('used', 'freed')
          and s.external_id is not null
          and (s.listed_at is null or s.listed_at < p_run_at)
          and (s.missing_since is null or (s.closed_at is null and s.ended_at is null))
     ) or t.id in (
       select k.tenant_id from platform.ads_tasks k
        where k.state = 'open' and k.platform = p_platform and k.code = 'account_gone'
     )
     order by t.id
       for key share of t
  );
  gone := 0;
  for v_slot in
    select s.* from platform.ads_slots s
     where s.platform = p_platform and s.state in ('used', 'freed') and s.external_id is not null
       and (s.listed_at is null or s.listed_at < p_run_at)
       and (s.missing_since is null or (s.closed_at is null and s.ended_at is null))
       and (s.tenant_id is null or s.tenant_id = any(v_tenants))
     order by s.id
       for no key update
  loop
    update platform.ads_slots s
       set missing_since = p_run_at
     where s.id = v_slot.id and s.missing_since is null;
    if v_slot.closed_at is null and v_slot.ended_at is null
      and v_slot.taken_at < p_run_at - '48 hours'::pg_catalog.interval
    then
      gone := gone + 1;
      perform platform_api.ads_task_put(p_platform, v_slot.tenant_id, 'staff', 'account_gone', null,
        v_slot.external_id, p_run_at);
    end if;
  end loop;
  update platform.ads_tasks t
     set state = 'done', done_at = p_run_at
   where t.id = any(array(
     select k.id from platform.ads_tasks k
      where k.state = 'open' and k.platform = p_platform and k.code = 'account_gone'
        and k.last_at < p_run_at
      order by k.id
        for no key update
   ));
  select count(*)::pg_catalog.int4 into used
    from platform.ads_slots s
   where s.platform = p_platform and s.state = 'used';
  return next;
end
$fn$;

-- What the tenant's account needs in the platform's wallet for the next day, in place of what was
-- said before. A tenant without an account there: nothing. An amount that is refused is refused before
-- the slot is looked for: the table's own check would answer with the slot's whole row, and only for
-- a tenant that has one.
create function platform_api.ads_need_put(
  p_platform pg_catalog.text,
  p_tenant_id pg_catalog.uuid,
  p_minor pg_catalog.int8,
  p_now pg_catalog.timestamptz
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_minor is null or p_now is null then
    raise exception using errcode = 'null_value_not_allowed',
      message = 'ads_need_put: minor and now are required';
  end if;
  if p_minor not between 0 and 9007199254740991 then
    raise exception using errcode = 'check_violation',
      message = 'ads_need_put: minor is out of range';
  end if;
  update platform.ads_slots s
     set need_minor = p_minor, need_at = p_now
   where s.platform = p_platform and s.tenant_id = p_tenant_id and s.state = 'used';
end
$fn$;

-- What all accounts of the platform need together: one number, 0 when none needs anything. What a
-- closed account, or that of a closed tenant, once needed no longer counts; a tenant is closed by its
-- status or by its billing, as in the look at closed accounts (4126): a stored `closed` counts only
-- while the computed state says so too. Never above the largest safe integer of the code, so that no
-- single account's need can make it fail.
create function platform_api.ads_need_sum(p_platform pg_catalog.text)
returns pg_catalog.int8
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select least(coalesce(sum(s.need_minor), 0), 9007199254740991)::pg_catalog.int8
    from platform.ads_slots s
   where s.platform = p_platform and s.state = 'used' and s.closed_at is null
     and not exists (
       select 1 from platform.tenants t where t.id = s.tenant_id and t.status = 'closed'
     )
     and not exists (
       select 1 from platform.tenant_billing b
        where b.tenant_id = s.tenant_id
          and case when b.state = 'closed'
              then (select x.state = 'closed' from platform_api.billing_state(b.tenant_id) x)
              else false end
     )
$fn$;

-- TikTok's whole list of trades, in place of the one before: an array of `{ id, name, parentId }`,
-- at most 256 KiB, as `ads_managed_settings_value_size` says, whose error would print the row. It
-- writes this one key and no other; staff never write it. `p_now` is stored nowhere.
create function platform_api.ads_trades_put(
  p_list pg_catalog.jsonb,
  p_now pg_catalog.timestamptz
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_list is null or p_now is null then
    raise exception using errcode = 'null_value_not_allowed',
      message = 'ads_trades_put: list and now are required';
  end if;
  if jsonb_typeof(p_list) <> 'array' then
    raise exception using errcode = 'check_violation',
      message = 'ads_trades_put: the list is no array';
  end if;
  if octet_length(p_list::pg_catalog.text) > 262144 then
    raise exception using errcode = 'check_violation',
      message = 'ads_trades_put: the list is longer than 256 KiB';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_list) as e(item)
     where case when jsonb_typeof(e.item) = 'object' then
             jsonb_typeof(e.item -> 'id') is distinct from 'string'
             or jsonb_typeof(e.item -> 'name') is distinct from 'string'
             or coalesce(jsonb_typeof(e.item -> 'parentId'), '') not in ('string', 'null')
             or e.item - '{id,name,parentId}'::pg_catalog.text[] <> '{}'
           else true end
  ) then
    raise exception using errcode = 'check_violation',
      message = 'ads_trades_put: an entry is not { id, name, parentId }';
  end if;
  insert into platform.ads_managed_settings as m (key, value)
  values ('tiktokTradeList', p_list)
  on conflict (key) do update
    set value = excluded.value, version = m.version + 1, set_by = null;
end
$fn$;

revoke all on function platform_api.ads_unknown_accounts(pg_catalog.text, pg_catalog.text[])
  from public;
revoke all on function platform_api.ads_look_note(
  pg_catalog.text, pg_catalog.timestamptz, pg_catalog.text[]
) from public;
revoke all on function platform_api.ads_look_end(pg_catalog.text, pg_catalog.timestamptz)
  from public;
revoke all on function platform_api.ads_need_put(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.int8, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.ads_need_sum(pg_catalog.text) from public;
revoke all on function platform_api.ads_trades_put(pg_catalog.jsonb, pg_catalog.timestamptz)
  from public;
grant execute on function platform_api.ads_unknown_accounts(pg_catalog.text, pg_catalog.text[])
  to erp_client, erp_admin;
grant execute on function platform_api.ads_look_note(
  pg_catalog.text, pg_catalog.timestamptz, pg_catalog.text[]
) to erp_client, erp_admin;
grant execute on function platform_api.ads_look_end(pg_catalog.text, pg_catalog.timestamptz)
  to erp_client, erp_admin;
grant execute on function platform_api.ads_need_put(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.int8, pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.ads_need_sum(pg_catalog.text) to erp_client, erp_admin;
grant execute on function platform_api.ads_trades_put(pg_catalog.jsonb, pg_catalog.timestamptz)
  to erp_client, erp_admin;
