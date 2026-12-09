-- Service credits (track T11C, docs/design/part-11.md sections 2.25 and 3.3): a month whose
-- availability falls below a band of the credit schedule earns each paying tenant a credit, a
-- share of that month's fee applied as a negative Stripe customer balance.
--   uptime_months    one row per month: its availability, where it came from, and whether staff
--                    hold it; the dates of computing and applying.
--   credit_schedule  the bands, as data: below `below_pct` the credit is `credit_pct` of the fee.
--   service_credits  one row per tenant and month: the owner's financial record. It has no
--                    foreign key, so it outlives a deleted tenant.
-- erp_admin gets its verbs from the default privileges of 0001, except delete on
-- service_credits (the record is never deleted by the app). erp_client has no usage on platform.

create table platform.uptime_months (
  month date primary key check (extract(day from month) = 1),
  availability_pct numeric(7,4) not null check (availability_pct between 0 and 100),
  downtime_seconds int,
  source text not null check (source in ('betterstack', 'file', 'manual')),
  note text,
  held boolean not null default false,
  fetched_at timestamptz not null default now(),
  computed_at timestamptz,
  applied_at timestamptz
);

create table platform.credit_schedule (
  below_pct numeric(7,4) primary key check (below_pct > 0 and below_pct <= 100),
  credit_pct int not null check (credit_pct between 1 and 100)
);

insert into platform.credit_schedule (below_pct, credit_pct)
values (99.9, 10), (99.0, 25), (95.0, 50);

create table platform.service_credits (
  tenant_id uuid not null,
  month date not null,
  availability_pct numeric(7,4) not null,
  fee_minor bigint not null check (fee_minor >= 0),
  currency text not null,
  credit_pct int not null,
  credit_minor bigint not null check (credit_minor between 0 and fee_minor),
  state text not null check (state in ('none', 'computed', 'applied', 'waived')),
  stripe_customer_id text,
  stripe_txn_id text,
  reason text,
  computed_at timestamptz not null default now(),
  applied_at timestamptz,
  applied_by uuid,
  primary key (tenant_id, month)
);
revoke delete on platform.service_credits from erp_admin;
