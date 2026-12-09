-- Staff access is visible (docs/design/part-01.md 2.10 and 3.2, item 1.13, docs/REQUIREMENTS.md
-- section 9, B5): one row each time a staff member signed in as one of the tenant's users. The
-- tenant host writes it through `commitChange` when it redeems a `support` hand-off, before the
-- session exists (no row, no session); `staffAccess.list` reads it. It holds the staff member's
-- display name only: never an email address, never the reason.
create table tenant.staff_access (
  tenant_id uuid not null,
  id uuid not null,
  handoff_id uuid not null,
  staff_id uuid not null,
  staff_name text not null,
  user_id uuid not null,
  started_at timestamptz not null,
  expires_at timestamptz not null,
  primary key (tenant_id, id),
  unique (tenant_id, handoff_id)
);
-- `staffAccess.list`: newest first, paged by (started_at, id).
create index staff_access_started_idx on tenant.staff_access (tenant_id, started_at, id);
select tenant_fn.protect('tenant.staff_access');

-- Append-only for both app roles. The default privileges of 0001 grant all four verbs; the frozen
-- tenancy contract (§1.7) has erp_admin hold on tenant tables what erp_client holds, so both keep
-- SELECT and INSERT and lose UPDATE and DELETE (docs/DECISIONS.md, T01AS07).
revoke update, delete on tenant.staff_access from erp_client, erp_admin;
grant select, insert on tenant.staff_access to erp_client, erp_admin;
