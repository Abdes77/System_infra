-- No payment page for a closed workspace (track TUI26, step TUI26S01b; autobuild/SPEC.md, decision D8.4).
-- 5980's body, but for its first statement: a session is not stored, so its address is handed to nobody, while
-- the workspace is closed. The row of `tenants` is read `for share`: whoever closes the workspace or begins its
-- deletion (packages/server-admin/src/tenant-lock.ts, 1 before 2) is waited for, and waits for this one, then
-- sees the session it stored. Two purchases of one workspace do not wait for each other there. To forget a
-- session (null and null) asks for nothing and works for a closed workspace too.
create or replace function platform_api.billing_checkout_store(
  p_tenant_id pg_catalog.uuid,
  p_version pg_catalog.int4,
  p_session_id pg_catalog.text,
  p_terms pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_status pg_catalog.text;
begin
  if p_session_id is not null then
    select t.status into v_status from platform.tenants t where t.id = p_tenant_id for share;
    if v_status = 'closed' then
      return false;
    end if;
  end if;
  if p_session_id is not null and exists (
    select 1 from auth.subscription s
     where s.reference_id = p_tenant_id
       and s.status in ('active', 'trialing', 'past_due')
  ) then
    return false;
  end if;
  update platform.tenant_billing b
     set checkout_session_id = p_session_id,
         checkout_terms = p_terms,
         checkout_version = b.checkout_version + 1
   where b.tenant_id = p_tenant_id and b.checkout_version = p_version;
  if found then
    return true;
  end if;
  if p_version <> 0 then
    return false;
  end if;
  -- A tenant without a billing row yet; when it has one, its version moved on.
  insert into platform.tenant_billing
    (tenant_id, checkout_session_id, checkout_terms, checkout_version)
  values (p_tenant_id, p_session_id, p_terms, 1)
  on conflict (tenant_id) do nothing;
  return found;
end;
$fn$;

revoke all on function platform_api.billing_checkout_store(
  pg_catalog.uuid, pg_catalog.int4, pg_catalog.text, pg_catalog.text
) from public;
grant execute on function platform_api.billing_checkout_store(
  pg_catalog.uuid, pg_catalog.int4, pg_catalog.text, pg_catalog.text
) to erp_client, erp_admin;
