-- The tax code an invoice line was posted with (part 15, Q15.74; track T15D). `tax_code` is the code
-- a person chose on the line; the tax rules may decide another one (chosen: the domestic rate, sold
-- to a business in another country: posted as reverse charge), and a posted line keeps the code and
-- the rate that were used. A system column like `tax_category` and `tax_rate`; the applied code of
-- a tax row is `rt_invoice_tax.tax_code`. No template uses the table yet, so it is empty.
alter table tenant.rt_invoice_line add column posted_tax_code text;

-- The trigger of 1512 with `posted_tax_code` added to its system columns; the function is unchanged.
drop trigger rt_invoice_line_guard on tenant.rt_invoice_line;
create trigger rt_invoice_line_guard before insert or update or delete on tenant.rt_invoice_line
  for each row execute function tenant_fn.document_line_guard('rt_invoice', 'invoice_id',
    'net_amount,net_amount_currency,net_base,net_base_currency,tax_category,tax_rate,posted_tax_code');
