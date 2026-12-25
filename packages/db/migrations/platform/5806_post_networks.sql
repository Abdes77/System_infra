-- Which networks our app is set up for (track TPO1; an addition to docs/design/part-58.md section 4):
-- the staff page says what is configured, and only the client's process knows it, since the admin
-- app has other environment variables. One yes or no per network: no name of a variable, no value.
-- No row: not known yet. erp_client holds no right on the table and writes it only through
-- `post_network_note`; erp_admin gets the table verbs through the default privileges of 0001.
create table platform.post_networks (
  network text primary key,
  configured boolean not null,
  -- When a process last said so.
  at timestamptz not null default now(),
  constraint post_networks_network_check check (
    network in ('facebook', 'instagram', 'linkedin', 'google_business', 'tiktok', 'x', 'youtube')
  )
);

-- Notes whether a network is set up in the calling process; the last call counts. The table refuses
-- a network outside the list and a null. It takes no id, reads no tenant and answers nothing.
create function platform_api.post_network_note(
  p_network pg_catalog.text,
  p_configured pg_catalog.bool
)
returns pg_catalog.void
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  insert into platform.post_networks (network, configured, at)
  values (p_network, p_configured, pg_catalog.now())
  on conflict (network) do update set configured = excluded.configured, at = excluded.at
$fn$;

-- The client role only, as `post_switch` (5800).
revoke all on function platform_api.post_network_note(pg_catalog.text, pg_catalog.bool)
  from public, erp_admin;
grant execute on function platform_api.post_network_note(pg_catalog.text, pg_catalog.bool)
  to erp_client;
