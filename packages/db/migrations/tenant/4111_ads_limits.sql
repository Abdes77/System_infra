-- Advertising (track TADS, docs/design/part-41.md section 7, autobuild/SPEC.md Q41.1111 and
-- Q41.1113): how much a tenant may spend in a month (`ads_limits`) and the exchange rates a month
-- is counted with (`ads_months`). A missing row of `ads_limits` means no limit was given, so
-- nothing may spend. No foreign key: `scope_id` is checked in code under the tenant's lock.
create table tenant.ads_limits (
  tenant_id uuid not null,
  -- An account's id, or the tenant's own id: the budget in force.
  scope_id uuid not null,
  amount_minor bigint not null,
  currency text not null,
  set_by text not null,
  set_at timestamptz not null,
  -- The highest limit of that month (Q41.1137).
  peak_month text,
  peak_minor bigint,
  -- Only on the budget's row, null until a split: the total the accounts' limits were last split
  -- from.
  split_minor bigint,
  -- What was last set by hand or by the planner: on an account's row its limit, on the budget's row
  -- the total it was a part of. Null until then. A new total is always split from these two, so
  -- neither rounding nor a very small total loses an account's share.
  base_minor bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, scope_id),
  constraint ads_limits_amount_min check (amount_minor >= 0),
  constraint ads_limits_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint ads_limits_set_by_check check (set_by in ('tenant', 'planner', 'staff')),
  constraint ads_limits_peak_together check (num_nulls(peak_month, peak_minor) in (0, 2)),
  constraint ads_limits_peak_month_check check (peak_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  constraint ads_limits_peak_min check (peak_minor >= 0),
  constraint ads_limits_split_min check (split_minor >= 0),
  constraint ads_limits_base_min check (base_minor >= 0),
  constraint ads_limits_split_budget_only check (split_minor is null or scope_id = tenant_id)
);
select tenant_fn.protect('tenant.ads_limits');

create table tenant.ads_months (
  tenant_id uuid not null,
  month text not null,
  -- The budget's currency; `rates` has, per currency of an account, the rate to it as decimal
  -- text. A stored rate never changes (Q41.1132).
  currency text not null,
  rates jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, month),
  constraint ads_months_month_check check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  constraint ads_months_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint ads_months_rates_check
    check (jsonb_typeof(rates) = 'object' and octet_length(rates::text) <= 65536)
);
select tenant_fn.protect('tenant.ads_months');

-- Nobody deletes a row: a deleted limit would lose the month's highest one, a deleted month its
-- frozen rates. A deleted tenant's rows go with `tenant_fn.purge_tenant`.
revoke delete on tenant.ads_limits, tenant.ads_months from erp_client, erp_admin;
