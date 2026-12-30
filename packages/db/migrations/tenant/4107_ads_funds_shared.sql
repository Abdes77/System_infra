-- Advertising money of a tenant (track TADY, autobuild/SPEC.md Q41.529): the ledger gains the kind
-- `shared`, what lead finding (part 39) used of the budget. This is the full list of kinds; the
-- same list stands in packages/db/src/schema/tenant.ts. Existing rows are checked by `validate`
-- without blocking writes.
alter table tenant.ads_funds drop constraint ads_funds_kind_check;
alter table tenant.ads_funds add constraint ads_funds_kind_check
  check (kind in ('received', 'refunded', 'disputed', 'spent', 'corrected', 'absorbed', 'adjusted', 'shared'))
  not valid;
alter table tenant.ads_funds validate constraint ads_funds_kind_check;
