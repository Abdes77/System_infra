-- erp:no-transaction
-- F11 (docs/design/part-05.md section 3.3, step T05S02): the sessions of one user in one tenant,
-- for `signin_sessions_apply_policy` and `signin_sessions_end_in_tenant` (0501). `auth.session`
-- exists and holds rows, so the index is built concurrently, outside a transaction.
create index concurrently if not exists session_tenant_user_idx on auth.session (tenant_id, user_id);
