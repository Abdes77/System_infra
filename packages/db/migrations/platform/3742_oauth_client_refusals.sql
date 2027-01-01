-- OAuth (repairs 7 of chain F, docs/DECISIONS.md): when a vendor last refused the platform's own
-- OAuth client (a wrong or expired client secret) at the refresh of a customer's token. One row per
-- connector type, of no tenant and naming none: the fault is the platform's and every customer's at
-- once. It is what the staff alert `oauth_client_refused` reads. erp_client holds no privilege on
-- the table and reaches it only through the function below (docs/HOWTO.md, "How to add a definer
-- function"); erp_admin reads it through the default privileges of 0001.
create table platform.oauth_client_refusals (
  connector text primary key,
  code text not null,
  refused_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint oauth_client_refusals_connector_check check (connector ~ '^[a-z][a-z0-9_]{0,59}$'),
  constraint oauth_client_refusals_code_check check (code ~ '^[a-z][a-z0-9_]{0,59}$')
);

-- Notes that the connector's vendor refused our client now. A row younger than a minute with the
-- same code is left alone and not locked, so that many customers' refreshes at once do not wait for
-- each other. Answers nothing.
create function platform_api.oauth_client_refusal_note(
  p_connector pg_catalog.text,
  p_code pg_catalog.text
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  perform 1 from platform.oauth_client_refusals r
    where r.connector = p_connector and r.code = p_code
      and r.refused_at > pg_catalog.now() - pg_catalog.make_interval(mins => 1);
  if found then
    return;
  end if;
  insert into platform.oauth_client_refusals as r (connector, code)
  values (p_connector, p_code)
  on conflict (connector)
    do update set code = excluded.code, refused_at = excluded.refused_at;
end
$fn$;

revoke all on function platform_api.oauth_client_refusal_note(
  pg_catalog.text, pg_catalog.text
) from public;
grant execute on function platform_api.oauth_client_refusal_note(
  pg_catalog.text, pg_catalog.text
) to erp_client, erp_admin;
