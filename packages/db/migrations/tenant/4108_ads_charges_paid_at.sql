-- Advertising money of a tenant (track TADY, autobuild/SPEC.md Q41.529): a charge keeps the moment
-- its money was there, by the clock of the code that books it and never by the database's. Null:
-- no money came. Rows from before this column keep null and count as not paid; none is filled in
-- by guess. The policies and grants of the table hold for the column.
alter table tenant.ads_charges add column paid_at timestamptz;
