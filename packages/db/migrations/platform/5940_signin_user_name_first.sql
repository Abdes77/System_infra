-- TUI04, a person's own name asked once (docs/DECISIONS.md, "KEEPER own name"): the write that gives
-- a user their first name. `auth_user_update` writes a name whatever stands there; this one writes
-- only over the name its caller read and judged to be empty, so that of two calls at once one sets
-- the name and the other changes nothing. True when the name was set.
--
-- What counts as empty is judged by the server alone (`packages/server/src/auth/own-name.ts`): a
-- second list of the characters nobody sees would differ from the first one day. Null, an empty or
-- blank new name and one of more than 80 characters set nothing.
create function platform_api.signin_user_name_first(
  p_user_id pg_catalog.uuid,
  p_was pg_catalog.text,
  p_name pg_catalog.text
) returns pg_catalog.bool
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  with named as (
    update auth."user" u set name = p_name, updated_at = now()
     where u.id = p_user_id
       and coalesce(u.name, '') = p_was
       and btrim(p_name) <> ''
       and char_length(p_name) <= 80
    returning 1
  )
  select exists (select 1 from named)
$fn$;

revoke all on function
  platform_api.signin_user_name_first(pg_catalog.uuid, pg_catalog.text, pg_catalog.text)
from public;
grant execute on function
  platform_api.signin_user_name_first(pg_catalog.uuid, pg_catalog.text, pg_catalog.text)
to erp_client, erp_admin;
