-- OAuth connections (track TOAU, docs/design/part-37.md section 3, autobuild/SPEC.md Q37.61): the
-- metadata of one connection's OAuth tokens. The tokens themselves are never here: they are sealed
-- into the connection's own secret box (`tenant.integration_connections.secret_box`) under the
-- names `oauthAccessToken` and `oauthRefreshToken`. `connected_at` has no default: only the token
-- store sets it, so a row that holds only a refresh lease never reads as connected. The refresh
-- lease (`refresh_lease_id`, `refresh_lease_until`) lets one refresh run at a time per connection.
-- No foreign key (part 37 section 3): the connection is named by id, as `connector_calls` does.
create table tenant.integration_oauth (
  tenant_id uuid not null,
  connection_id uuid not null,
  flow text not null,
  expires_at timestamptz,
  scopes text[] not null default '{}',
  connected_at timestamptz,
  connected_by uuid,
  refreshed_at timestamptz,
  refresh_failed_at timestamptz,
  refresh_failed_code text,
  refresh_lease_id uuid,
  refresh_lease_until timestamptz,
  version int not null default 1,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, connection_id),
  constraint integration_oauth_flow_check check (flow in ('code', 'client_credentials')),
  constraint integration_oauth_scopes_count check (cardinality(scopes) <= 100),
  constraint integration_oauth_failed_code_pattern
    check (refresh_failed_code is null or refresh_failed_code ~ '^[a-z0-9_]{1,60}$'),
  constraint integration_oauth_version_min check (version >= 1)
);
-- The refresh schedule: the tenant's tokens that expire soonest.
create index integration_oauth_expiry_idx on tenant.integration_oauth (tenant_id, expires_at);
select tenant_fn.protect('tenant.integration_oauth');
