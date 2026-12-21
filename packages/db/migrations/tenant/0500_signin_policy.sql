-- F11, the tenant's sign-in policy (docs/design/part-05.md sections 2.6 and 3.4, step T05S02):
-- one row per tenant. No row means the default of design 2.5. Written by `signin.policySet`
-- through `commitChange`; read by `effectivePolicy`. `methods` is checked in code, not by a
-- constraint, so a later method needs no migration. `remember_idle_days` null: "Stay signed in"
-- is not offered.
create table tenant.signin_policy (
  tenant_id uuid not null,
  methods text[] not null,
  second_factor text not null default 'optional',
  idle_minutes integer not null,
  remember_idle_days integer,
  absolute_hours integer not null,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id),
  constraint signin_policy_second_factor_check check (second_factor in ('optional', 'required')),
  constraint signin_policy_idle_minutes_check check (idle_minutes between 15 and 43200),
  constraint signin_policy_remember_idle_days_check check (remember_idle_days between 1 and 90),
  constraint signin_policy_absolute_hours_check check (absolute_hours between 1 and 2160)
);
select tenant_fn.protect('tenant.signin_policy');

-- The default privileges of 0001 give both app roles all four verbs. The client app reads,
-- inserts and updates the one row and never deletes it; staff only read it.
revoke delete on tenant.signin_policy from erp_client;
revoke insert, update, delete on tenant.signin_policy from erp_admin;
