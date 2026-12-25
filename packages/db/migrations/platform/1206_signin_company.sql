-- Sign-in by company (track T12E, docs/design/part-12.md 2.20 and 3.1, step T12ES03). Definer
-- functions of `platform_api` for the sessions of one tenant, written as in docs/HOWTO.md "How to
-- add a definer function": `search_path` fixed with `pg_temp` last, every type qualified, no
-- backslash, `revoke all ... from public`, granted by name to `erp_client` and `erp_admin`. A
-- support session (`support_staff_id` set) is never touched. A null `methods` is read as
-- `{email-code}`, as in 0501.
--
-- No `auth_user_insert_verified`: design 3.1 adds it only when the sign-in adapter has no way to
-- insert a user with `email_verified = true`, and `platform_api.auth_user_insert` (0126, 0503)
-- takes `email_verified` already.

-- Deletes that tenant's sessions, support sessions excepted, whose methods hold `p_method` (the
-- end of every `sso` session when a connection is switched off); returns the number. A null
-- tenant, or a null or empty method: 0, nothing deleted.
create function platform_api.signin_sessions_end_method(
  p_tenant_id pg_catalog.uuid,
  p_method pg_catalog.text
) returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_count pg_catalog.int4;
begin
  if p_tenant_id is null or p_method is null or p_method = '' then
    return 0;
  end if;
  delete from auth.session s
   where s.tenant_id = p_tenant_id
     and s.support_staff_id is null
     and p_method = any (coalesce(s.methods, '{email-code}'::pg_catalog.text[]));
  get diagnostics v_count = row_count;
  return v_count;
end
$fn$;

-- The sessions of that tenant a company sign-in requirement ends: not a support session, token not
-- `p_keep_token`, user not `p_exempt_user_id`, methods (a null read as `{email-code}`) without
-- `sso`, the user's email domain (the part after the last `@`, lower case; an address without `@`
-- has none) one of `p_domains` (compared lower case, an empty entry matches nothing), and that
-- `signin_sessions_apply_policy` with the same policy arguments would KEEP: its delete condition
-- below is copied word for word and negated (`is not true`, so a null counts as kept, as there).
-- The dry runs of the two functions therefore count disjoint sets, and the real run (apply_policy
-- first, then this one) ends exactly their sum. With `p_dry_run` true or null it counts; false
-- deletes. Null tenant or no domain: 0. `SIGNIN_POLICY_INVALID` as in apply_policy.
create function platform_api.signin_sessions_sso_required(
  p_tenant_id pg_catalog.uuid,
  p_domains pg_catalog.text[],
  p_exempt_user_id pg_catalog.uuid,
  p_methods pg_catalog.text[],
  p_second_factor pg_catalog.bool,
  p_idle_seconds pg_catalog.int4,
  p_remember_idle_seconds pg_catalog.int4,
  p_absolute_seconds pg_catalog.int4,
  p_keep_token pg_catalog.text,
  p_dry_run pg_catalog.bool
) returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_count pg_catalog.int4;
  v_second pg_catalog.bool := coalesce(p_second_factor, false);
begin
  if p_methods is null
     or p_idle_seconds is null or p_idle_seconds < 1
     or p_absolute_seconds is null or p_absolute_seconds < 1
     or p_remember_idle_seconds < 1 then
    raise exception 'SIGNIN_POLICY_INVALID';
  end if;
  if p_tenant_id is null or p_domains is null or cardinality(p_domains) = 0 then
    return 0;
  end if;
  select count(*)::pg_catalog.int4 into v_count
    from auth.session s
   where s.tenant_id = p_tenant_id
     and s.support_staff_id is null
     and s.token is distinct from p_keep_token
     and s.user_id is distinct from p_exempt_user_id
     and not (coalesce(s.methods, '{email-code}'::pg_catalog.text[])
              && '{sso}'::pg_catalog.text[])
     and exists (select 1
                   from auth."user" u
                  where u.id = s.user_id
                    and strpos(u.email, '@') > 0
                    and exists (select 1 from unnest(p_domains) d
                                 where d <> '' and lower(d) = lower(regexp_replace(u.email, '^.*@', ''))))
     and ((s.expires_at <= now()
          or not exists (select 1 from unnest(coalesce(s.methods,
                                                       '{email-code}'::pg_catalog.text[])) m
                          where m = any (p_methods) and m <> all ('{totp,backup-code}'::pg_catalog.text[]))
          or (v_second and not (coalesce(s.methods, '{email-code}'::pg_catalog.text[])
                                && '{passkey,totp,backup-code,sso}'::pg_catalog.text[]))
          or coalesce(s.authenticated_at, s.created_at)
             + make_interval(secs => p_absolute_seconds) <= now())) is not true;
  if p_dry_run is not false then
    return v_count;
  end if;
  delete from auth.session s
   where s.tenant_id = p_tenant_id
     and s.support_staff_id is null
     and s.token is distinct from p_keep_token
     and s.user_id is distinct from p_exempt_user_id
     and not (coalesce(s.methods, '{email-code}'::pg_catalog.text[])
              && '{sso}'::pg_catalog.text[])
     and exists (select 1
                   from auth."user" u
                  where u.id = s.user_id
                    and strpos(u.email, '@') > 0
                    and exists (select 1 from unnest(p_domains) d
                                 where d <> '' and lower(d) = lower(regexp_replace(u.email, '^.*@', ''))))
     and ((s.expires_at <= now()
          or not exists (select 1 from unnest(coalesce(s.methods,
                                                       '{email-code}'::pg_catalog.text[])) m
                          where m = any (p_methods) and m <> all ('{totp,backup-code}'::pg_catalog.text[]))
          or (v_second and not (coalesce(s.methods, '{email-code}'::pg_catalog.text[])
                                && '{passkey,totp,backup-code,sso}'::pg_catalog.text[]))
          or coalesce(s.authenticated_at, s.created_at)
             + make_interval(secs => p_absolute_seconds) <= now())) is not true;
  get diagnostics v_count = row_count;
  return v_count;
end
$fn$;

-- The sessions the sign-in policy keeps hold `sso` as a second factor: the company's own identity
-- provider owns that step (design 2.20). The bodies are those of 0501 word for word, except the
-- factor list `{passkey,totp,backup-code}` that now reads `{passkey,totp,backup-code,sso}` (a test
-- compares them).
create or replace function platform_api.signin_sessions_end_weak(
  p_user_id pg_catalog.uuid,
  p_keep_token pg_catalog.text
) returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_count pg_catalog.int4;
begin
  delete from auth.session s
   where s.user_id = p_user_id
     and s.support_staff_id is null
     and s.token is distinct from p_keep_token
     and not (coalesce(s.methods, '{email-code}'::pg_catalog.text[])
              && '{passkey,totp,backup-code,sso}'::pg_catalog.text[]);
  get diagnostics v_count = row_count;
  return v_count;
end
$fn$;

create or replace function platform_api.signin_sessions_apply_policy(
  p_tenant_id pg_catalog.uuid,
  p_methods pg_catalog.text[],
  p_second_factor pg_catalog.bool,
  p_idle_seconds pg_catalog.int4,
  p_remember_idle_seconds pg_catalog.int4,
  p_absolute_seconds pg_catalog.int4,
  p_keep_token pg_catalog.text,
  p_dry_run pg_catalog.bool
) returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_count pg_catalog.int4;
  v_second pg_catalog.bool := coalesce(p_second_factor, false);
begin
  if p_methods is null
     or p_idle_seconds is null or p_idle_seconds < 1
     or p_absolute_seconds is null or p_absolute_seconds < 1
     or p_remember_idle_seconds < 1 then
    raise exception 'SIGNIN_POLICY_INVALID';
  end if;
  if p_tenant_id is null then
    return 0;
  end if;
  select count(*)::pg_catalog.int4 into v_count
    from auth.session s
   where s.tenant_id = p_tenant_id
     and s.support_staff_id is null
     and s.token is distinct from p_keep_token
     and (s.expires_at <= now()
          or not exists (select 1 from unnest(coalesce(s.methods,
                                                       '{email-code}'::pg_catalog.text[])) m
                          where m = any (p_methods) and m <> all ('{totp,backup-code}'::pg_catalog.text[]))
          or (v_second and not (coalesce(s.methods, '{email-code}'::pg_catalog.text[])
                                && '{passkey,totp,backup-code,sso}'::pg_catalog.text[]))
          or coalesce(s.authenticated_at, s.created_at)
             + make_interval(secs => p_absolute_seconds) <= now());
  if p_dry_run is not false then
    return v_count;
  end if;
  delete from auth.session s
   where s.tenant_id = p_tenant_id
     and s.support_staff_id is null
     and s.token is distinct from p_keep_token
     and (s.expires_at <= now()
          or not exists (select 1 from unnest(coalesce(s.methods,
                                                       '{email-code}'::pg_catalog.text[])) m
                          where m = any (p_methods) and m <> all ('{totp,backup-code}'::pg_catalog.text[]))
          or (v_second and not (coalesce(s.methods, '{email-code}'::pg_catalog.text[])
                                && '{passkey,totp,backup-code,sso}'::pg_catalog.text[]))
          or coalesce(s.authenticated_at, s.created_at)
             + make_interval(secs => p_absolute_seconds) <= now());
  get diagnostics v_count = row_count;
  update auth.session s set
    idle_seconds = least(coalesce(s.idle_seconds, 2592000), x.idle),
    absolute_expires_at = least(coalesce(s.absolute_expires_at,
                                         'infinity'::pg_catalog.timestamptz), x.absolute),
    expires_at = least(s.expires_at, now() + make_interval(secs => x.idle), x.absolute),
    remember = case when p_remember_idle_seconds is null then false else s.remember end
    from (select s2.id,
                 case when p_remember_idle_seconds is not null and coalesce(s2.remember, true)
                      then p_remember_idle_seconds else p_idle_seconds end as idle,
                 coalesce(s2.authenticated_at, s2.created_at)
                   + make_interval(secs => p_absolute_seconds) as absolute
            from auth.session s2
           where s2.tenant_id = p_tenant_id and s2.support_staff_id is null) x
   where s.id = x.id;
  return v_count;
end
$fn$;

-- Grants: erp_client and erp_admin by name; PUBLIC never. `create or replace` kept the owner and
-- the grants of the two replaced functions; they are repeated by name all the same.
revoke all on function
  platform_api.signin_sessions_end_method(pg_catalog.uuid, pg_catalog.text),
  platform_api.signin_sessions_sso_required(pg_catalog.uuid, pg_catalog.text[], pg_catalog.uuid,
                                            pg_catalog.text[], pg_catalog.bool, pg_catalog.int4,
                                            pg_catalog.int4, pg_catalog.int4, pg_catalog.text,
                                            pg_catalog.bool),
  platform_api.signin_sessions_end_weak(pg_catalog.uuid, pg_catalog.text),
  platform_api.signin_sessions_apply_policy(pg_catalog.uuid, pg_catalog.text[], pg_catalog.bool,
                                            pg_catalog.int4, pg_catalog.int4, pg_catalog.int4,
                                            pg_catalog.text, pg_catalog.bool)
from public;

grant execute on function
  platform_api.signin_sessions_end_method(pg_catalog.uuid, pg_catalog.text),
  platform_api.signin_sessions_sso_required(pg_catalog.uuid, pg_catalog.text[], pg_catalog.uuid,
                                            pg_catalog.text[], pg_catalog.bool, pg_catalog.int4,
                                            pg_catalog.int4, pg_catalog.int4, pg_catalog.text,
                                            pg_catalog.bool),
  platform_api.signin_sessions_end_weak(pg_catalog.uuid, pg_catalog.text),
  platform_api.signin_sessions_apply_policy(pg_catalog.uuid, pg_catalog.text[], pg_catalog.bool,
                                            pg_catalog.int4, pg_catalog.int4, pg_catalog.int4,
                                            pg_catalog.text, pg_catalog.bool)
to erp_client, erp_admin;
