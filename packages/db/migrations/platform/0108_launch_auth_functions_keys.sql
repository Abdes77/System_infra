-- F-01, a key that turned out to be missing (docs/design/part-01.md section 2.1, step T01AS03):
-- the sessions of one user. The sign-in library ends every session of a user whose address it has
-- just proven for the first time (a user provisioned before their first sign-in: a signup owner,
-- a member added by server code). It first lists the sessions of the user, then deletes them
-- (`deleteUserSessions`, on the allowed route `POST /sign-in/email-otp`). Without these two
-- functions that sign-in fails (packages/server/test/auth/unverified.test.ts).
--
-- Design 3.1 keeps "no lookup of sessions by user": a session token is reached only by itself.
-- So the list returns the rows WITHOUT their token, and the delete takes the user and the session
-- ids, never a token. SQL run as erp_client that knows a user id can see that user's session ids,
-- times and addresses, and end those sessions; it cannot read a token, so it cannot take a session
-- over.
--
-- The rules of 0100, 0107 and 0120, kept by both functions:
-- - `security definer set search_path = pg_catalog, auth, pg_temp`, owned by erp_migrator (the
--   role that runs this file), executable by erp_client and erp_admin only, never overloaded.
-- - Rows come back as `setof jsonb`. A null key, or an empty array of ids, matches no row; an
--   array of more than 200 ids raises `AUTH_TOO_MANY_KEYS`.
-- - A list takes `p_limit, p_offset`, is ordered by `(created_at, id)` and returns at most 200
--   rows per call (a larger or null `p_limit` reads as 200).
-- An error is `raise exception '<CODE>'`: SQLSTATE P0001, the code as the whole message.

-- The sessions of one user, every column but `token`.
create function platform_api.auth_session_by_user(p_user_id uuid, p_limit int, p_offset int)
returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select to_jsonb(s) - 'token' from auth.session s
   where s.user_id = p_user_id
   order by s.created_at, s.id
   limit least(greatest(coalesce(p_limit, 200), 0), 200)
  offset greatest(coalesce(p_offset, 0), 0)
$fn$;

-- Deletes the sessions of one user named by their ids (a session of another user is left alone),
-- and returns the number of sessions deleted.
create function platform_api.auth_session_delete_by_user(p_user_id uuid, p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_count integer;
begin
  if cardinality(p_ids) > 200 then
    raise exception 'AUTH_TOO_MANY_KEYS';
  end if;
  delete from auth.session s
   where s.user_id = p_user_id
     and s.id = any (p_ids);
  get diagnostics v_count = row_count;
  return v_count;
end
$fn$;

-- Executable by erp_client and erp_admin only (erp_admin also holds it through the default
-- privileges of 0001; PUBLIC never, as 0001 already arranges).
revoke execute on function
  platform_api.auth_session_by_user(uuid, int, int),
  platform_api.auth_session_delete_by_user(uuid, uuid[])
from public;

grant execute on function
  platform_api.auth_session_by_user(uuid, int, int),
  platform_api.auth_session_delete_by_user(uuid, uuid[])
to erp_client, erp_admin;
