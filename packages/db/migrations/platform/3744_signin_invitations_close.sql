-- Whoever joins gives their open invitations back (review R7-13 of chain F): cancels the open
-- invitations of the tenant's organization to one address, case ignored, and answers their ids and
-- addresses. One statement: it runs under the lock of the seats, where the list of every invitation
-- of the tenant was read page by page. Trusts the caller with the tenant id
-- (docs/contracts/tenancy.md section 3).
create function platform_api.signin_invitations_close(
  p_tenant_id pg_catalog.uuid,
  p_email pg_catalog.text
)
returns table (id pg_catalog.uuid, email pg_catalog.text)
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  update auth.invitation as i set status = 'canceled'
   where i.organization_id = p_tenant_id
     and p_email not in ('', '%')
     and lower(i.email) = lower(p_email)
     and i.status = 'pending'
     and i.expires_at > now()
  returning i.id, i.email
$fn$;

revoke all on function platform_api.signin_invitations_close(
  pg_catalog.uuid, pg_catalog.text
) from public;
grant execute on function platform_api.signin_invitations_close(
  pg_catalog.uuid, pg_catalog.text
) to erp_client, erp_admin;
