-- Advertising money of a tenant (track TADY, autobuild/SPEC.md Q41.512): the alarms of invoices that
-- stand, each `<code>:<Stripe's id of the invoice>`, so that staff are told once of one invoice and
-- one cause however often the invoice is read. An entry goes when its cause is gone. Rows from before
-- this column have none. The policies and grants of the table hold for the column.
alter table tenant.ads_funding add column alarms text[] not null default '{}';
