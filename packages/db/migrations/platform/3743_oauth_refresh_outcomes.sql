-- What refreshes of OAuth tokens came to, per connector type and of no tenant (review R7 of chain
-- F): when one last worked (`refreshed`), and when a vendor last refused with a code nobody listed,
-- for the staff alert `oauth_refusal_unlisted`. erp_client holds no privilege on the table and
-- reaches it only through the two functions below; erp_admin reads it through the default
-- privileges of 0001.
create table platform.oauth_refresh_outcomes (
  connector text not null,
  outcome text not null,
  seen_at timestamptz not null default now(),
  primary key (connector, outcome),
  constraint oauth_refresh_outcomes_connector_check check (connector ~ '^[a-z][a-z0-9_]{0,59}$'),
  constraint oauth_refresh_outcomes_outcome_check check (outcome ~ '^[a-z][a-z0-9_]{0,59}$')
);

-- Notes the outcome as seen now, at most once a minute, and drops the connector's outcomes older
-- than 30 days. A vendor chooses its codes, so no new one is kept beside 50. Answers nothing.
create function platform_api.oauth_refresh_outcome_note(
  p_connector pg_catalog.text,
  p_outcome pg_catalog.text
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  perform 1 from platform.oauth_refresh_outcomes o
    where o.connector = p_connector and o.outcome = p_outcome
      and o.seen_at > pg_catalog.now() - pg_catalog.make_interval(mins => 1);
  if found then
    return;
  end if;
  update platform.oauth_refresh_outcomes o set seen_at = pg_catalog.now()
    where o.connector = p_connector and o.outcome = p_outcome;
  if found then
    return;
  end if;
  delete from platform.oauth_refresh_outcomes o
    where o.connector = p_connector and o.seen_at < pg_catalog.now() - pg_catalog.make_interval(days => 30);
  if p_outcome <> 'refreshed' and
     (select pg_catalog.count(*) from platform.oauth_refresh_outcomes o
       where o.connector = p_connector) >= 50 then
    return;
  end if;
  insert into platform.oauth_refresh_outcomes (connector, outcome)
  values (p_connector, p_outcome)
  on conflict (connector, outcome) do update set seen_at = excluded.seen_at;
end
$fn$;

-- When a refresh of the connector last worked, for any customer; null for never. Only the time.
create function platform_api.oauth_refreshed_at(p_connector pg_catalog.text)
returns pg_catalog.timestamptz
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select o.seen_at from platform.oauth_refresh_outcomes o
   where o.connector = p_connector and o.outcome = 'refreshed'
$fn$;

revoke all on function platform_api.oauth_refresh_outcome_note(
  pg_catalog.text, pg_catalog.text
) from public;
revoke all on function platform_api.oauth_refreshed_at(pg_catalog.text) from public;
grant execute on function platform_api.oauth_refresh_outcome_note(
  pg_catalog.text, pg_catalog.text
) to erp_client, erp_admin;
grant execute on function platform_api.oauth_refreshed_at(pg_catalog.text)
  to erp_client, erp_admin;
