-- F11, every sign-in method (docs/design/part-05.md section 3.2; review of step T05S02): the user
-- insert takes the column 0500 added to `auth."user"`.
--
-- Before. `platform_api.auth_user_insert` (0100, 0126) refused every key outside the columns the
-- table had then. Once the two-factor plugin is on (T05S03b), the library writes its field
-- `twoFactorEnabled` with its default `false` on every new user (the adapter factory fills
-- defaults on a create), so every new person, by emailed code or by Google or Microsoft, would
-- fail with AUTH_COLUMN_NOT_WRITABLE.
--
-- Now. The insert also takes `two_factor_enabled` and stores false whatever the row says: a new
-- user has no authenticator yet (`auth.two_factor` references the user), and only
-- `auth_user_update` turns the flag on. Everything else is as in 0126: same signature, security
-- definer, `search_path = pg_catalog, auth, pg_temp`, every type qualified, no dynamic SQL. `create
-- or replace` keeps the owner (erp_migrator) and the grants to erp_client and erp_admin; they are
-- repeated by name all the same.

create or replace function platform_api.auth_user_insert(p_row pg_catalog.jsonb)
returns setof pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column pg_catalog.text;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'name', 'email', 'email_verified', 'image', 'created_at',
                         'updated_at', 'stripe_customer_id', 'two_factor_enabled'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    insert into auth."user" as u
      (id, name, email, email_verified, image, created_at, updated_at, stripe_customer_id,
       two_factor_enabled)
    select r.id, r.name, r.email, coalesce(r.email_verified, false), r.image,
           coalesce(r.created_at, now()), coalesce(r.updated_at, now()), r.stripe_customer_id,
           false
      from jsonb_populate_record(null::auth."user", p_row) r
    returning to_jsonb(u);
end
$fn$;

revoke all on function platform_api.auth_user_insert(pg_catalog.jsonb) from public;
grant execute on function platform_api.auth_user_insert(pg_catalog.jsonb) to erp_client, erp_admin;
