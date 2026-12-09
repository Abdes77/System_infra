-- F-02 (docs/HUMAN_TODO.md item 1.2): only staff code (erp_admin) sets a tenant's branding.
-- erp_admin keeps its grant.
revoke execute on function platform_api.branding_set(uuid, jsonb) from erp_client;
