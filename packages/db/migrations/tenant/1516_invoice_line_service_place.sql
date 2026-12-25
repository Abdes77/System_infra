-- Where the service of an invoice line is performed (part 15; asked by track T15I for the tax
-- engine): `supplier`, where the seller works, or `customer`, where the buyer is. A person chooses it
-- on the draft; a line made before this migration has the default, and so has every line of a type
-- that does not map the column.
--
-- The guard of 1512 and 1514 stays as it is: the column is no system column, and a line of a posted
-- invoice is compared as a whole row, so this column is fixed with it. A constant default is written
-- into no row, so no trigger runs and no row version changes.
alter table tenant.rt_invoice_line
  add column service_place text not null default 'supplier',
  add constraint rt_invoice_line_service_place_check
    check (service_place in ('supplier', 'customer'));
