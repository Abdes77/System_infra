-- Payments of invoices (part 15, design 3.3, Q15.62; track T15I): what was paid or paid back, on
-- which day. A payment is added and may be voided once, with a reason; it is never changed and never
-- deleted, and none is written or voided on a day of a locked period. The database holds that,
-- whatever the server does. Ids of the document and of the legal entity are checked in code, not
-- tied to other tables: a foreign key with `cascade` would pass the guards (1510).
create table tenant.invoicing_payments (
  tenant_id uuid not null,
  id uuid not null,
  document_id uuid not null,
  legal_entity_id uuid not null,
  paid_on date not null,
  amount bigint not null,
  currency text not null,
  method text not null,
  reference text not null default '',
  note text not null default '',
  voided_at timestamptz,
  voided_by uuid,
  void_reason text not null default '',
  created_by uuid,
  created_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint invoicing_payments_amount_check check (amount <> 0),
  constraint invoicing_payments_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint invoicing_payments_method_check check (method in ('bank', 'card', 'cash', 'other')),
  constraint invoicing_payments_reference_length check (char_length(reference) <= 500),
  constraint invoicing_payments_note_length check (char_length(note) <= 500),
  constraint invoicing_payments_void_reason_length check (char_length(void_reason) <= 500),
  -- A void has its time and its reason, and only a void has a person; the system has none.
  constraint invoicing_payments_void_check check (
    (voided_at is null) = (void_reason = '') and (voided_by is null or voided_at is not null)
  )
);
create index invoicing_payments_document_idx on tenant.invoicing_payments (tenant_id, document_id);
select tenant_fn.protect('tenant.invoicing_payments');
revoke delete on tenant.invoicing_payments from erp_client, erp_admin;

-- An update may only void a payment that is not voided: every other column is fixed, one added
-- later and named nowhere included, and a voided payment takes no update at all. The refusal is
-- SQLSTATE P0001 with the code PAYMENT_CHANGE as the whole message. The rules of 1510 apply: the
-- owner (restore, purge, migrations) passes at once, a row moved to another tenant is left to row
-- security, which refuses it with 42501 after the trigger, and the rows are compared through their
-- JSON as text, with floating-point numbers at their exact form.
create function tenant_fn.invoicing_payment_change() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
set extra_float_digits = 1
as $fn$
declare
  v_tenant pg_catalog.uuid;
  v_void constant pg_catalog.text[] := array['voided_at', 'voided_by', 'void_reason'];
begin
  if current_user = 'erp_migrator' then
    return new;
  end if;
  v_tenant := nullif(current_setting('app.tenant_id', true), '')::pg_catalog.uuid;
  if new.tenant_id is distinct from v_tenant then
    return new;
  end if;
  if old.voided_at is not null
     or (to_jsonb(old) - v_void)::pg_catalog.text <> (to_jsonb(new) - v_void)::pg_catalog.text then
    raise exception 'PAYMENT_CHANGE';
  end if;
  return new;
end
$fn$;

-- Triggers of one event run in the order of their names: what an update may change is judged first,
-- then the period, so a refused change waits for no lock and has one code whatever its day. The
-- second also covers a void: the day of the payment must be open.
create trigger invoicing_payments_change before update on tenant.invoicing_payments
  for each row execute function tenant_fn.invoicing_payment_change();
create trigger invoicing_payments_period before insert or update on tenant.invoicing_payments
  for each row execute function tenant_fn.period_guard('sales', 'paid_on', 'legal_entity_id');

comment on table tenant.invoicing_payments is
  'Payments of invoices: added, voided at most once, never changed or deleted.';
comment on column tenant.invoicing_payments.tenant_id is 'The tenant the row belongs to.';
comment on column tenant.invoicing_payments.id is 'The id of the payment.';
comment on column tenant.invoicing_payments.document_id is
  'The invoice or credit note (tenant.rt_invoice) the payment is of; checked in code.';
comment on column tenant.invoicing_payments.legal_entity_id is
  'The legal entity (tenant.legal_entities) of the document; its locked periods hold.';
comment on column tenant.invoicing_payments.paid_on is 'The day of the payment.';
comment on column tenant.invoicing_payments.amount is
  'In minor units of the currency; negative for money paid back, never 0.';
comment on column tenant.invoicing_payments.currency is 'Currency code of the amount (ISO 4217).';
comment on column tenant.invoicing_payments.method is 'bank, card, cash or other.';
comment on column tenant.invoicing_payments.reference is 'The reference of the payment; may be empty.';
comment on column tenant.invoicing_payments.note is 'A note for the readers of the invoice; may be empty.';
comment on column tenant.invoicing_payments.voided_at is
  'The time the payment was voided; null for a payment that counts.';
comment on column tenant.invoicing_payments.voided_by is
  'The user who voided the payment; null for the system.';
comment on column tenant.invoicing_payments.void_reason is
  'Why the payment was voided; empty for a payment that counts.';
comment on column tenant.invoicing_payments.created_by is
  'The user who added the payment; null for the system.';
comment on column tenant.invoicing_payments.created_at is 'The time the payment was added.';
