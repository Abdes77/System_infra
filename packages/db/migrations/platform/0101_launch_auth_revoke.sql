-- F-01 (docs/HUMAN_TODO.md item 1.1, docs/design/part-01.md section 3.1): erp_client loses every
-- privilege on schema auth. It reaches the sign-in tables only through the keyed
-- platform_api.auth_* functions of 0100, 0107 and 0108 (docs/contracts/tenancy.md §1.3), which
-- run as their owner. erp_admin keeps its grants (the staff instance and the default privileges
-- of 0001). No default privilege grants a table of auth to erp_client (0001 names erp_admin
-- only; 0004 and 0005 granted by name), so nothing re-grants a new auth table to it.
revoke all on all tables in schema auth from erp_client;
revoke usage on schema auth from erp_client;
