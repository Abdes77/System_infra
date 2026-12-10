-- F-01, part 1a, correction of 0100 (review of T01AS02): the 16 keyed functions of the sign-in
-- tables get `pg_temp` as the last entry of their search_path.
--
-- A search_path that does not name `pg_temp` has it searched FIRST for relation and type names,
-- before pg_catalog. The client role may create temporary objects, so SQL run as erp_client
-- could create `pg_temp.text` (a domain whose CHECK calls a function of its own) and then call
-- one of these functions: the function's `v_column text` or `::uuid` resolved to that domain, and
-- the CHECK ran with the rights of the function's owner, erp_migrator. Named last, `pg_temp` can
-- shadow nothing of pg_catalog or auth.
--
-- The rule for every `platform_api.auth_*` function (T01AS19 follows it):
--   security definer set search_path = pg_catalog, auth, pg_temp
-- packages/db/test/auth-functions.test.ts fails for a function of that family without it.

alter function platform_api.auth_user_get(uuid[]) set search_path = pg_catalog, auth, pg_temp;
alter function platform_api.auth_user_by_email(text) set search_path = pg_catalog, auth, pg_temp;
alter function platform_api.auth_user_insert(jsonb) set search_path = pg_catalog, auth, pg_temp;
alter function platform_api.auth_user_update(uuid, jsonb)
  set search_path = pg_catalog, auth, pg_temp;
alter function platform_api.auth_session_by_token(text)
  set search_path = pg_catalog, auth, pg_temp;
alter function platform_api.auth_session_insert(jsonb) set search_path = pg_catalog, auth, pg_temp;
alter function platform_api.auth_session_update(text, jsonb)
  set search_path = pg_catalog, auth, pg_temp;
alter function platform_api.auth_session_delete(text) set search_path = pg_catalog, auth, pg_temp;
alter function platform_api.auth_account_by_user(uuid, int, int)
  set search_path = pg_catalog, auth, pg_temp;
alter function platform_api.auth_verification_by_identifier(text, int, int)
  set search_path = pg_catalog, auth, pg_temp;
alter function platform_api.auth_verification_get(uuid)
  set search_path = pg_catalog, auth, pg_temp;
alter function platform_api.auth_verification_insert(jsonb)
  set search_path = pg_catalog, auth, pg_temp;
alter function platform_api.auth_verification_update(uuid, jsonb)
  set search_path = pg_catalog, auth, pg_temp;
alter function platform_api.auth_verification_delete(uuid[])
  set search_path = pg_catalog, auth, pg_temp;
alter function platform_api.auth_verification_delete_expired(text)
  set search_path = pg_catalog, auth, pg_temp;
alter function platform_api.auth_counter_hit(text, int)
  set search_path = pg_catalog, auth, pg_temp;
