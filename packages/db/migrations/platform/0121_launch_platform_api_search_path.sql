-- Harden pass of the client role's function surface (T01AS23, docs/THREAT_MODEL.md rows CF-*):
-- every function of schemas `platform_api` and `platform` gets `pg_temp` as the LAST entry of its
-- search_path, as 0120 did for the keyed sign-in functions.
--
-- Why. A search_path that does not name `pg_temp` has the session's temporary schema searched
-- FIRST for table and type names, before pg_catalog. Every database grants TEMPORARY to PUBLIC, so
-- SQL run as erp_client can create `pg_temp.jsonb` (or `text`, `uuid`, `timestamptz`): a domain
-- whose CHECK calls a temporary function of its own. The functions of 0003, 0005 and 0007 name
-- only `pg_catalog, platform`, so a cast such as `'[]'::jsonb` inside `tenant_runtime` resolved
-- to that domain and its CHECK ran with the rights of the owner, erp_migrator: arbitrary SQL as
-- the role that owns every schema, table and policy. Named last, `pg_temp` shadows nothing of
-- pg_catalog or platform. packages/server/test/isolation/client-functions.test.ts calls every
-- function erp_client may execute with such domains in place and fails when a CHECK runs.
--
-- The rule for every function of `platform_api` and `platform` from here on:
--   set search_path = pg_catalog, <its schema>, pg_temp
-- `signup_create_staff` and `branding_set` (erp_admin only), the helper `platform.signup_insert`
-- (reached through `signup_create`, whose search_path it replaces with its own) and the trigger
-- function `platform.template_versions_guard` follow it too.

alter function platform_api.resolve_host(text) set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.tenant_runtime(uuid) set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.template_version(uuid, integer)
  set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.latest_template(text) set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.signup_create(uuid, text, uuid, text, text, text, integer)
  set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.signup_create_staff(uuid, text, uuid, text, text, text, integer)
  set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.signup_get(uuid) set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.signup_mark_paid(uuid) set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.provision_tenant(uuid, uuid, uuid, text)
  set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.billing_set_past_due(uuid, timestamptz)
  set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.handoff_create(uuid, uuid)
  set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.handoff_redeem(text) set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.branding_set(uuid, jsonb)
  set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.usage_add(jsonb) set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.funnel_track(uuid, uuid, text)
  set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.sweep_tenants(uuid, integer)
  set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.job_cursor_get(text) set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.job_cursor_set(text, text)
  set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.billing_event_once(text)
  set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.domain_request(uuid, text)
  set search_path = pg_catalog, platform, pg_temp;
alter function platform_api.domain_activate(uuid, text, boolean)
  set search_path = pg_catalog, platform, pg_temp;

alter function platform.signup_insert(uuid, text, uuid, text, text, text, integer, text)
  set search_path = pg_catalog, platform, pg_temp;
alter function platform.template_versions_guard()
  set search_path = pg_catalog, platform, pg_temp;
