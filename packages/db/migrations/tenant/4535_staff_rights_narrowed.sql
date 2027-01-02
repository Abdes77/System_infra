-- What 1511 to 1513 and 4531 to 4533 took from the staff role by its name is taken from whichever
-- role holds the rights of the staff side in this database (track T12H, T12HS05). Where that role is
-- the one those files name, it lacks these rights already and nothing changes. Where it is the other,
-- it got them from the default privileges of schema `tenant` when the tables were made, so this file
-- takes them. Its number stands behind the last of those files, so that it runs after them.
do $$
begin
  execute format(
    'revoke delete on tenant.period_locks, tenant.rt_invoice, tenant.rt_invoice_line,
       tenant.rt_invoice_tax, tenant.payments, tenant.payment_refunds from %I',
    staff_reach.staff_role());
  execute format(
    'revoke update, delete on tenant.document_renders, tenant.payment_events from %I',
    staff_reach.staff_role());
end
$$;
