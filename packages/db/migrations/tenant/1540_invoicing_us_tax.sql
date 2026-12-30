-- US sales tax on invoices (part 15, design R5 and D16; Q15.130; track T15U): the ship-to of an
-- invoice, the state of its tax, the references of the tax provider, and tax per jurisdiction.
-- Every column but `tax_state` is null for an invoice of the `pack` engine.
--
-- The three guard triggers are made again with the new names in their lists: a posted row takes no
-- change of a column the trigger does not call operational. Their other arguments are those of the
-- newest definition before (1512 for the invoice and its tax rows, 1514 for the lines). Each file is
-- one transaction and `alter table` holds the table for all of it, so no write ever meets a table
-- without its guard. `service_place` (1516) is a person's column and in no list.
--
-- A constant default is written into no row, so no trigger runs and no row version changes. A check
-- on one column is `<table>_<column>_check`: the record store finds the field by it.

-- The ship-to is a person's, copied from the customer at posting like the other buyer fields.
-- `tax_state` and `tax_transaction_ref` are operational: the transaction is recorded with the
-- provider after the posting. `tax_account_ref` is the provider account the tax was calculated with,
-- because the company's account may be another one when a credit note reverses the invoice.
alter table tenant.rt_invoice
  add column buyer_line1 text,
  add column buyer_city text,
  add column buyer_region text,
  add column buyer_postal_code text,
  add column tax_state text not null default 'none',
  add column tax_calculation_ref text,
  add column tax_account_ref text,
  add column tax_transaction_ref text,
  add constraint rt_invoice_tax_state_check check (tax_state in ('none', 'waiting', 'failed'));
drop trigger rt_invoice_guard on tenant.rt_invoice;
create trigger rt_invoice_guard before insert or update or delete on tenant.rt_invoice
  for each row execute function tenant_fn.document_guard('sales', 'issue_date', 'legal_entity_id',
    'kind,status,number,credits_id,seller_name,seller_vat_number,seller_registration_number,seller_country,seller_peppol_id,payment_account,payment_reference,seller_address,exchange_rate,net_total,net_total_currency,tax_total,tax_total_currency,total,total_currency,net_total_base,net_total_base_currency,tax_total_base,tax_total_base_currency,total_base,total_base_currency,paid_amount,paid_amount_currency,credited_amount,credited_amount_currency,open_amount,open_amount_currency,payment_state,render_state,delivery_state,posted_at,posted_by,tax_state,tax_calculation_ref,tax_account_ref,tax_transaction_ref',
    'status,paid_amount,paid_amount_currency,credited_amount,credited_amount_currency,open_amount,open_amount_currency,payment_state,render_state,delivery_state,tax_state,tax_transaction_ref');

-- The line of the credited invoice that a line of a credit note credits.
alter table tenant.rt_invoice_line add column credits_line_id uuid;
drop trigger rt_invoice_line_guard on tenant.rt_invoice_line;
create trigger rt_invoice_line_guard before insert or update or delete on tenant.rt_invoice_line
  for each row execute function tenant_fn.document_line_guard('rt_invoice', 'invoice_id',
    'net_amount,net_amount_currency,net_base,net_base_currency,tax_category,tax_rate,posted_tax_code,credits_line_id');

-- One row per line and jurisdiction for the `provider` engine; `line_id` is that line. Without it and
-- `credits_line_id` the tax of a partial credit cannot be known.
alter table tenant.rt_invoice_tax
  add column line_id uuid,
  add column jurisdiction_level text,
  add column jurisdiction_region text,
  add column jurisdiction_name text,
  add column jurisdiction_code text,
  add column taxability_reason text,
  add constraint rt_invoice_tax_jurisdiction_level_check
    check (jurisdiction_level in ('country', 'state', 'county', 'city', 'district'));
drop trigger rt_invoice_tax_guard on tenant.rt_invoice_tax;
create trigger rt_invoice_tax_guard before insert or update or delete on tenant.rt_invoice_tax
  for each row execute function tenant_fn.document_line_guard('rt_invoice', 'invoice_id',
    'invoice_id,tax_code,category,rate,taxable,taxable_currency,tax,tax_currency,taxable_base,taxable_base_currency,tax_base,tax_base_currency,exemption_code,exemption_text,line_id,jurisdiction_level,jurisdiction_region,jurisdiction_name,jurisdiction_code,taxability_reason');
