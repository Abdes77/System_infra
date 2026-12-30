-- Advertising money of a tenant (track TADY, autobuild/SPEC.md Q41.501, contract section 0 item 8):
-- the ledger, the charges, the funding state and the refunds. Amounts are whole minor units of
-- the row's currency, times are UTC, ids come from newId(). No foreign keys: the ledger, charges
-- and refunds are kept as evidence, and only the server writes them, under a lock on
-- `ads_funding`. All four tables are `keep` in the restore manifest
-- (packages/db/src/tenant-tables.ts): money that moved outside is never rewound.

-- The ledger. `left` is the sum of `media_minor`; all three amounts are signed. `source_key` says
-- what a row stands for, so the same event books once.
create table tenant.ads_funds (
  tenant_id uuid not null,
  id uuid not null,
  source_key text not null,
  kind text not null,
  media_minor bigint not null,
  fee_minor bigint not null,
  tax_minor bigint not null,
  currency char(3) not null,
  account_id text,
  day date,
  charge_id uuid,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint ads_funds_source_key_key unique (tenant_id, source_key),
  constraint ads_funds_source_key_len check (char_length(source_key) between 1 and 500),
  constraint ads_funds_kind_check check (
    kind in ('received', 'refunded', 'disputed', 'spent', 'corrected', 'absorbed', 'adjusted')
  ),
  constraint ads_funds_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint ads_funds_account_id_len check (char_length(account_id) between 1 and 200),
  constraint ads_funds_note_len check (char_length(note) <= 500)
);
select tenant_fn.protect('tenant.ads_funds');

-- Insert only for both app roles, as `tenant.staff_access` (0110): the default privileges of 0001
-- grant all four verbs, so UPDATE and DELETE are taken away. `tenant_fn.purge_tenant` runs as the
-- owner and still removes the rows of a deleted tenant.
revoke update, delete on tenant.ads_funds from erp_client, erp_admin;
grant select, insert on tenant.ads_funds to erp_client, erp_admin;

-- One charge: the money for a month or for a raise. `period` is `YYYY-MM`, or `YYYY-MM#<n>` for a
-- raise and for a second `first` or `renewal` of a month after a void. `next_at` plans the next
-- try, `lease_until` alone says that a try runs, `synced_at` is the last reading of the invoice.
create table tenant.ads_charges (
  tenant_id uuid not null,
  id uuid not null,
  purpose text not null,
  period text not null,
  through_month char(7) not null,
  budget_minor bigint not null,
  media_minor bigint not null,
  fee_minor bigint not null,
  fee_bp int not null,
  tax_minor bigint,
  currency char(3) not null,
  stripe_invoice_id text,
  payment_url text,
  state text not null default 'draft',
  tries smallint not null default 0,
  next_at timestamptz,
  lease_until timestamptz,
  synced_at timestamptz,
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint ads_charges_period_key unique (tenant_id, purpose, period),
  constraint ads_charges_purpose_check check (purpose in ('first', 'renewal', 'raise')),
  constraint ads_charges_period_check check (period ~ '^\d{4}-\d{2}(#[1-9]\d*)?$'),
  constraint ads_charges_through_month_check check (
    through_month ~ '^\d{4}-(0[1-9]|1[0-2])$'
  ),
  constraint ads_charges_amounts_check check (
    budget_minor >= 0 and media_minor >= 0 and fee_minor >= 0 and tax_minor >= 0
  ),
  constraint ads_charges_fee_bp_check check (fee_bp between 0 and 10000),
  constraint ads_charges_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint ads_charges_stripe_invoice_id_len check (char_length(stripe_invoice_id) <= 255),
  constraint ads_charges_payment_url_len check (char_length(payment_url) <= 5000),
  constraint ads_charges_state_check check (state in ('draft', 'open', 'paid', 'failed', 'void')),
  constraint ads_charges_tries_check check (tries >= 0),
  constraint ads_charges_error_code_check check (
    error_code in ('card_declined', 'action_needed', 'no_card', 'tax_location', 'stripe')
  )
);
create index ads_charges_due_idx on tenant.ads_charges (tenant_id, state, next_at);
-- At most one renewal of a month that is not void, and at most one `first` that is not finished.
create unique index ads_charges_renewal_idx on tenant.ads_charges (tenant_id, through_month)
  where purpose = 'renewal' and state <> 'void';
create unique index ads_charges_first_idx on tenant.ads_charges (tenant_id)
  where purpose = 'first' and state in ('draft', 'open', 'failed');
select tenant_fn.protect('tenant.ads_charges');

-- The funding state, one row per tenant, made by the first lock on it. `budget_minor` is in
-- force, `wanted_minor` is what the tenant asked for; `next_budget_minor` takes over when the
-- month `next_from` begins, so the two are set together. The `agreed_*` columns hold what a
-- person agreed to pay.
create table tenant.ads_funding (
  tenant_id uuid not null,
  budget_minor bigint,
  wanted_minor bigint,
  currency char(3),
  next_budget_minor bigint,
  next_from char(7),
  renew boolean not null default false,
  refund_after timestamptz,
  stopped_at timestamptz,
  fee_bp_override int,
  agreed_at timestamptz,
  agreed_by uuid,
  agreed_fee_bp int,
  agreed_budget_minor bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id),
  constraint ads_funding_amounts_check check (
    budget_minor >= 0 and wanted_minor >= 0 and next_budget_minor >= 0
    and agreed_budget_minor >= 0
  ),
  constraint ads_funding_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint ads_funding_next_from_check check (next_from ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  constraint ads_funding_next_check check ((next_budget_minor is null) = (next_from is null)),
  constraint ads_funding_fee_bp_override_check check (fee_bp_override between 0 and 10000),
  constraint ads_funding_agreed_fee_bp_check check (agreed_fee_bp between 0 and 10000)
);
select tenant_fn.protect('tenant.ads_funding');

-- One refund of ours for one charge, written before Stripe is called. `refund_minor` goes to the
-- card and `credit_minor` to the customer's credit balance.
create table tenant.ads_refunds (
  tenant_id uuid not null,
  id uuid not null,
  charge_id uuid not null,
  media_minor bigint not null,
  fee_minor bigint not null,
  tax_minor bigint not null,
  currency char(3) not null,
  cause text not null,
  via text not null,
  refund_minor bigint not null,
  credit_minor bigint not null,
  state text not null default 'sending',
  stripe_credit_note_id text,
  stripe_refund_id text,
  error_code text,
  next_at timestamptz,
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint ads_refunds_amounts_check check (
    media_minor >= 0 and fee_minor >= 0 and tax_minor >= 0
    and refund_minor >= 0 and credit_minor >= 0
  ),
  constraint ads_refunds_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint ads_refunds_cause_check check (cause in ('stopped', 'asked', 'staff', 'deleted')),
  constraint ads_refunds_via_check check (via in ('credit_note', 'refund')),
  constraint ads_refunds_state_check check (state in ('sending', 'waiting', 'done', 'failed')),
  constraint ads_refunds_stripe_credit_note_id_len check (
    char_length(stripe_credit_note_id) <= 255
  ),
  constraint ads_refunds_stripe_refund_id_len check (char_length(stripe_refund_id) <= 255),
  constraint ads_refunds_error_code_len check (char_length(error_code) <= 100)
);
create index ads_refunds_due_idx on tenant.ads_refunds (tenant_id, state, next_at);
select tenant_fn.protect('tenant.ads_refunds');
